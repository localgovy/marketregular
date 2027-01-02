"use server";

import {
  AUTH_NEXT_COOKIE,
  AUTH_NEXT_MAX_AGE,
  PASSWORD_RECOVERY_COOKIE,
  authEmailCallbackUrl,
  authOrigin,
  passwordChangeHref,
  passwordRecoveryCookie,
  passwordResetHref,
  safePath,
} from "@/lib/auth-redirect";
import { isBlockedBot, isHumanRequest } from "@/lib/bot-check";
import { takeResetSlot, takeSignInSlot, takeSignupSlot } from "@/lib/mail-limit";
import { emailOtpType } from "@/lib/auth-callback";
import {
  dbPublicError,
  isAuthRateLimited,
  passwordUpdatePublicError,
  SIGNUP_CONFIRM_MESSAGE,
  signInPublicError,
  signUpPublicError,
  signupShouldTryExistingPassword,
} from "@/lib/public-error";
import { filePortalApplication, finishPortalAuth } from "@/lib/file-portal-application";
import {
  markChosenPasswordUnlessOwed,
  saveChosenVendorPassword,
  syncChosenVendorPassword,
} from "@/lib/issue-vendor-password";
import { signPasswordRecovery } from "@/lib/password-recovery";
import {
  PORTAL_ORG_COOKIE,
  PORTAL_SIGNUP_META,
  clipOrganizationName,
  encodePortalOrgCookie,
  portalHomePath,
  portalKind,
  portalOrgCookieOptions,
  portalRequestFromPath,
  portalRequestId,
  portalSignupRecord,
  portalSignupDestination,
  readPortalSignupIntent,
} from "@/lib/portal-application";
import { canChangePassword, hasPasswordIdentity, mustSetPassword, recentlySignedIn, recoveryMatchesUser } from "@/lib/password-gate";
import { requireOnboardedUser } from "@/lib/writable-user";
import { signedInDestination } from "@/lib/signed-in-destination";
import { createServiceClient } from "@/lib/supabase/admin";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import type { ClaimTarget } from "@/types/database";

async function confirmCurrentPassword(user: User, current: string) {
  if (!user.email || !current) return false;
  const url = supabaseUrl();
  const key = supabaseAnonKey();
  if (!url || !key) return false;
  const probe = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await probe.auth.signInWithPassword({
    email: user.email,
    password: current,
  });
  if (error) return false;
  await probe.auth.signOut({ scope: "local" });
  return true;
}

const MAX_EMAIL = 320;
const MAX_PASSWORD = 72;

function credentialSizeOk(email: string, password = "") {
  return email.length <= MAX_EMAIL && password.length <= MAX_PASSWORD;
}

async function purgePrefix(
  bucket: ReturnType<NonNullable<ReturnType<typeof createServiceClient>>["storage"]["from"]>,
  prefix: string,
  depth = 0,
): Promise<boolean> {
  if (depth > 4) return false;
  for (let page = 0; page < 20; page += 1) {
    const { data, error } = await bucket.list(prefix, { limit: 100 });
    if (error) {
      console.error("auth.purgePhotos", error.message);
      return false;
    }
    if (!data?.length) return true;
    const files: string[] = [];
    const folders: string[] = [];
    for (const entry of data) {
      if (!entry.name || entry.name.includes("..") || entry.name.includes("/")) continue;
      const path = `${prefix}/${entry.name}`;
      if (entry.id == null) folders.push(path);
      else files.push(path);
    }
    if (files.length) {
      const removed = await bucket.remove(files);
      if (removed.error) {
        console.error("auth.purgePhotos", removed.error.message);
        return false;
      }
    }
    for (const folder of folders) {
      if (!(await purgePrefix(bucket, folder, depth + 1))) return false;
    }
    if (!files.length) return true;
  }
  return false;
}

async function purgePostPhotos(
  admin: NonNullable<ReturnType<typeof createServiceClient>>,
  userId: string,
) {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  return purgePrefix(admin.storage.from("post-photos"), userId);
}

async function rememberPortalIntent(
  user: User,
  kind: ClaimTarget,
  requestId: string | null,
  organization: string | null,
) {
  const admin = createServiceClient();
  if (!admin) return;
  const marked = await markChosenPasswordUnlessOwed(admin, user);
  if (marked.error) console.error("auth.portalPassword", marked.error);
  const { data: fresh } = await admin.auth.admin.getUserById(user.id);
  const base = (fresh.user?.app_metadata ?? user.app_metadata ?? {}) as Record<string, unknown>;
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: {
      ...base,
      [PORTAL_SIGNUP_META]: portalSignupRecord(kind, requestId, organization),
    },
  });
  if (error) console.error("auth.portalSignup", error.message);
}

/** Account pages only. The public shell reads the session in the browser. */
function revalidateSignedInPages() {
  revalidatePath("/account");
  revalidatePath("/saved");
  revalidatePath("/onboarding");
}

async function rememberAuthNext(next: unknown) {
  const path = safePath(next);
  const jar = await cookies();
  jar.set(AUTH_NEXT_COOKIE, path, {
    path: "/",
    maxAge: AUTH_NEXT_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return path;
}

async function clearAuthNext() {
  const jar = await cookies();
  jar.set(AUTH_NEXT_COOKIE, "", { path: "/", maxAge: 0 });
}

async function clearPortalOrg() {
  const jar = await cookies();
  jar.set(PORTAL_ORG_COOKIE, "", { ...portalOrgCookieOptions(), maxAge: 0 });
}

type AuthClient = NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>;

async function signInExistingAccount(
  supabase: AuthClient,
  email: string,
  password: string,
): Promise<{ user: User } | { error: string } | { confirm: true }> {
  if (!(await takeSignInSlot(email))) return { error: "Wait a bit, then try again." };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { confirm: true };
  return { user: data.user };
}

async function finishConsumerSession(supabase: AuthClient, user: User | null, next: string) {
  const jar = await cookies();
  await clearAuthNext();
  jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  await clearPortalOrg();
  revalidateSignedInPages();
  redirect(user ? await signedInDestination(supabase, user, next) : next);
}

async function finishPortalSession(
  supabase: AuthClient,
  user: User,
  kind: ClaimTarget,
  requestId: string | null,
  organization: string | null,
  next: string,
) {
  const admin = createServiceClient();
  if (admin) {
    const marked = await markChosenPasswordUnlessOwed(admin, user);
    if (marked.error) console.error("auth.portalPassword", marked.error);
  }
  const filed = await filePortalApplication({
    supabase,
    kind,
    requestId,
    organizationName: organization,
  }, "signup");
  const jar = await cookies();
  await clearAuthNext();
  jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  revalidateSignedInPages();
  if (mustSetPassword(user.app_metadata)) redirect(passwordChangeHref(next));
  if (filed.error) redirect(portalSignupDestination({ kind, requestId }, true));
  redirect(next);
}

/** Sets the return path before Google, and the organization only for a portal signup. */
export async function stageGoogleSignIn(input: {
  next: string;
  portal: "signup" | "signin" | null;
  organization: string;
}) {
  const path = await rememberAuthNext(input.next);
  if (!input.portal) return { error: null as string | null };
  const jar = await cookies();
  const listing = portalRequestFromPath(path);
  const organization = input.portal === "signup" && !listing ? clipOrganizationName(input.organization) : null;
  if (organization) {
    jar.set(PORTAL_ORG_COOKIE, encodePortalOrgCookie(organization), portalOrgCookieOptions());
  } else {
    await clearPortalOrg();
  }
  return { error: null as string | null };
}

export async function signInWithPassword(formData: FormData) {
  if (await isBlockedBot()) return { error: "Could not sign in." };
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!credentialSizeOk(email, password)) return { error: "Email or password is not right." };
  if (!(await takeSignInSlot(email))) return { error: "Wait a bit, then try again." };
  const next = safePath(formData.get("next"));
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: signInPublicError(error) };
  const jar = await cookies();
  await clearAuthNext();
  jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  await clearPortalOrg();
  revalidateSignedInPages();
  redirect(data.user ? await signedInDestination(supabase, data.user, next) : next);
}

export async function signUpWithPassword(formData: FormData) {
  if (!(await isHumanRequest())) return { error: "Could not create that account." };
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const displayName = String(formData.get("display_name") ?? "").trim().slice(0, 60);
  const next = safePath(formData.get("next"));
  if (!credentialSizeOk(email, password) || !credentialSizeOk(email, confirm)) {
    return { error: "Could not create that account." };
  }
  if (displayName.length < 2) return { error: "Add your name." };
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== confirm) return { error: "Those passwords do not match." };
  if (!(await takeSignupSlot(email))) return { error: "Wait a bit, then try again." };
  await rememberAuthNext(next);
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: authEmailCallbackUrl(authOrigin(), next),
      data: { display_name: displayName },
    },
  });
  if (data.session) {
    await finishConsumerSession(supabase, data.user, next);
  }
  const identityCount = data.user ? (data.user.identities?.length ?? 0) : null;
  if (signupShouldTryExistingPassword({ error, hasSession: Boolean(data.session), identityCount })) {
    const existing = await signInExistingAccount(supabase, email, password);
    if ("user" in existing) await finishConsumerSession(supabase, existing.user, next);
    if ("error" in existing) return { error: existing.error };
    return { error: null, message: SIGNUP_CONFIRM_MESSAGE };
  }
  if (error) return signUpPublicError(error);
  return { error: null, message: SIGNUP_CONFIRM_MESSAGE };
}

export async function signUpForPortal(formData: FormData) {
  if (!(await isHumanRequest())) return { error: "Could not create that account." };
  const kind = portalKind(formData.get("kind"));
  if (!kind) return { error: "That portal is missing." };
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const displayName = String(formData.get("display_name") ?? "").trim().slice(0, 60);
  if (!credentialSizeOk(email, password) || !credentialSizeOk(email, confirm)) {
    return { error: "Could not create that account." };
  }
  const requestId = portalRequestId(formData.get("request_id"));
  const organization = requestId ? null : clipOrganizationName(formData.get("organization_name"));
  const next = portalHomePath(kind, requestId);
  if (displayName.length < 2) return { error: "Add your name." };
  if (!requestId && !organization) return { error: "Add the organization name." };
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== confirm) return { error: "Those passwords do not match." };
  if (!(await takeSignupSlot(email))) return { error: "Wait a bit, then try again." };
  await rememberAuthNext(next);
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: authEmailCallbackUrl(authOrigin(), next),
      data: { display_name: displayName },
    },
  });
  if (organization) {
    const jar = await cookies();
    jar.set(PORTAL_ORG_COOKIE, encodePortalOrgCookie(organization), portalOrgCookieOptions());
  }
  if (data.session && data.user) {
    await finishPortalSession(supabase, data.user, kind, requestId, organization, next);
  }
  const identityCount = data.user ? (data.user.identities?.length ?? 0) : null;
  if (signupShouldTryExistingPassword({ error, hasSession: Boolean(data.session), identityCount })) {
    const existing = await signInExistingAccount(supabase, email, password);
    if ("user" in existing) {
      await finishPortalSession(supabase, existing.user, kind, requestId, organization, next);
    }
    if ("error" in existing) return { error: existing.error };
    return { error: null, message: SIGNUP_CONFIRM_MESSAGE };
  }
  if (error) return signUpPublicError(error);
  if (data.user && identityCount !== 0) {
    await rememberPortalIntent(data.user, kind, requestId, organization);
  }
  return { error: null, message: SIGNUP_CONFIRM_MESSAGE };
}

export async function requestPasswordReset(formData: FormData) {
  if (!(await isHumanRequest())) return { error: "Wait a bit, then try again." };
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter the email on the account." };
  if (!credentialSizeOk(email)) {
    return { error: null, message: "Check your email for a reset link." };
  }
  if (!(await takeResetSlot(email))) return { error: "Wait a bit, then try again." };
  const next = safePath(formData.get("next"));
  await rememberAuthNext(next);
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: authEmailCallbackUrl(authOrigin(), next, true),
  });
  if (error && isAuthRateLimited(error)) {
    return { error: "Wait a bit, then try again." };
  }
  return { error: null, message: "Check your email for a reset link." };
}

export async function verifyEmailOtp(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "").trim();
  const type = emailOtpType(String(formData.get("type") ?? "") || null);
  const next = safePath(formData.get("next"));
  const fallback = type === "recovery"
    ? `${passwordResetHref(next)}&error=recovery`
    : `/login?error=session&next=${encodeURIComponent(next)}`;
  if (!tokenHash || !type) redirect(fallback);
  const supabase = await createServerSupabaseClient();
  if (!supabase) redirect(fallback);
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    console.error("auth.verifyOtp", error.code ?? "unknown");
    redirect(fallback);
  }
  await clearAuthNext();
  const jar = await cookies();
  revalidateSignedInPages();
  if (type === "recovery") {
    const userId = data.user?.id;
    if (!userId) redirect(fallback);
    const token = signPasswordRecovery(userId, Date.now());
    if (token) jar.set(PASSWORD_RECOVERY_COOKIE, token, passwordRecoveryCookie(600));
    else jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  } else {
    jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  }
  redirect(`/auth/confirm?ready=1&next=${encodeURIComponent(next)}${type === "recovery" ? "&type=recovery" : ""}`);
}

export async function confirmEmailContinue(formData: FormData) {
  const next = safePath(formData.get("next"));
  const recovery = String(formData.get("type") ?? "") === "recovery";
  const supabase = await createServerSupabaseClient();
  if (!supabase) redirect("/login?error=session");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?error=session");
  if (recovery) redirect(passwordChangeHref(next));
  const intent = readPortalSignupIntent(user.app_metadata);
  if (intent) {
    const admin = createServiceClient();
    if (admin) {
      const marked = await markChosenPasswordUnlessOwed(admin, user);
      if (marked.error) console.error("auth.portalPassword", marked.error);
    }
  }
  const destination = await finishPortalAuth(supabase, user, next, true);
  redirect(await signedInDestination(supabase, user, destination));
}

export async function updatePassword(formData: FormData) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const current = String(formData.get("current_password") ?? "");
  const next = safePath(formData.get("next"));
  const returnTo = next.split(/[?#]/, 1)[0] === "/account/password" ? "/account" : next;
  const forced = mustSetPassword(user.app_metadata);
  const jar = await cookies();
  const recovery = recoveryMatchesUser(jar.get(PASSWORD_RECOVERY_COOKIE)?.value, user.id);
  if (password.length < 8 || !credentialSizeOk("", password) || !credentialSizeOk("", confirm)) {
    return { error: "Use 8 to 72 characters." };
  }
  if (password !== confirm) return { error: "Those passwords do not match." };
  const hasPassword = hasPasswordIdentity(user);
  let currentOk = false;
  if (!recovery && hasPassword && user.email && current) {
    if (!(await takeSignInSlot(user.email))) return { error: "Wait a bit, then try again." };
    // Use the newly verified session for the update, including when Supabase
    // requires recent authentication on an otherwise valid, older session.
    const confirmed = await supabase.auth.signInWithPassword({ email: user.email, password: current });
    currentOk = !confirmed.error && confirmed.data.user?.id === user.id;
  }
  const steppedUp = canChangePassword({
    recovery,
    hasPassword,
    currentOk,
    recentSignIn: recentlySignedIn(user),
  });
  if (!steppedUp) {
    return hasPasswordIdentity(user)
      ? { error: "Enter your current password." }
      : { error: "Sign in again, then set a password.", reauthenticate: true };
  }
  const admin = createServiceClient();
  if (forced && !admin) return { error: "Could not save that password." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: passwordUpdatePublicError(error) };
  if (admin) {
    const saved = forced
      ? await saveChosenVendorPassword(admin, user, password)
      : await syncChosenVendorPassword(admin, user, password);
    if (saved.error) {
      if (!saved.stored && current) {
        await admin.auth.admin.updateUserById(user.id, { password: current });
      }
      return { error: saved.error };
    }
    if (forced || saved.wrote) revalidatePath("/admin/vendors", "layout");
  }
  jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  if (forced) {
    let refreshed = await supabase.auth.refreshSession();
    if (refreshed.error) {
      console.error("auth.refreshSession", refreshed.error.code ?? "unknown");
      refreshed = await supabase.auth.refreshSession();
      if (refreshed.error) console.error("auth.refreshSession", refreshed.error.code ?? "unknown");
    }
    await supabase.auth.signOut({ scope: "others" });
    if (returnTo !== "/account") redirect(returnTo);
    const [{ data: ownsMarket }, { data: ownsVendor }] = await Promise.all([
      supabase.rpc("has_owned_market"),
      supabase.rpc("has_owned_vendor"),
    ]);
    if (ownsMarket === true && ownsVendor === true) redirect("/account");
    if (ownsMarket === true) redirect("/market");
    redirect("/vendor");
  }
  await supabase.auth.signOut({ scope: "others" });
  redirect(await signedInDestination(supabase, user, returnTo));
}

export async function signOut(destination?: "password" | "delete" | "reset") {
  const supabase = await createServerSupabaseClient();
  if (supabase) await supabase.auth.signOut(destination ? { scope: "local" } : undefined);
  const jar = await cookies();
  await clearAuthNext();
  await clearPortalOrg();
  jar.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
  if (destination === "password") redirect("/login?next=%2Faccount%2Fpassword");
  if (destination === "delete") redirect("/login?next=%2Faccount%23delete");
  if (destination === "reset") redirect(passwordResetHref("/account"));
  redirect("/");
}

export async function updateProfile(formData: FormData) {
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const supabase = gate.supabase;
  const user = gate.user;
  const display_name = String(formData.get("display_name") ?? "").trim();
  if (display_name.length < 2) return { error: "Add the name that sits on posts." };
  if (display_name.length > 60) return { error: "Keep that name under 60 characters." };
  const { data: updated, error } = await supabase
    .from("profiles")
    .update({ display_name })
    .eq("id", user.id)
    .select("id")
    .maybeSingle();
  if (error || !updated) return { error: dbPublicError(error, "Could not save that name.") };
  revalidatePath("/account");
  return { error: null };
}

export async function deleteAccount(formData: FormData) {
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const supabase = gate.supabase;
  const user = gate.user;
  const confirm = String(formData.get("confirm") ?? "").trim().toLowerCase();
  if (confirm !== "delete") return { error: "Type delete to confirm." };
  const current = String(formData.get("current_password") ?? "");
  if (hasPasswordIdentity(user) && !(await takeSignInSlot(user.email ?? ""))) {
    return { error: "Wait a bit, then try again." };
  }
  const steppedUp = hasPasswordIdentity(user)
    ? await confirmCurrentPassword(user, current)
    : recentlySignedIn(user);
  if (!steppedUp) {
    return hasPasswordIdentity(user)
      ? { error: "Enter your current password." }
      : { error: "Sign in again, then delete the account.", reauthenticate: true };
  }
  const admin = createServiceClient();
  if (!admin) return { error: "Account deletion is not configured." };
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return { error: "Could not delete the account." };
  await purgePostPhotos(admin, user.id);
  await supabase.auth.signOut({ scope: "global" });
  redirect("/");
}
