import "server-only";

import {
  alignIssuedPassword,
  CHOSEN_PASSWORD_MARKER,
  claimPasswordAction,
  decryptVendorPassword,
  encryptVendorPassword,
  generateVendorPassword,
  secretAfterFailedAuth,
  vendorPasswordKey,
  withMustSetPassword,
  type StoredSecret,
} from "@/lib/vendor-password";
import { mustSetPassword } from "@/lib/password-gate";
import type { SupabaseClient, User } from "@supabase/supabase-js";

function metadata(user: User) {
  const raw = user.app_metadata;
  if (!raw || typeof raw !== "object") return {};
  return { ...raw } as Record<string, unknown>;
}

function hasEmailPassword(user: User) {
  return (user.identities ?? []).some((identity) => identity.provider === "email");
}

export type PreparedVendorPassword =
  | { error: string }
  | { error: null; email: string; password: string | null };

/** Sets the one-time password. The caller does this only after the claim is approved, then sends the mail. */
export async function prepareVendorClaimPassword(
  admin: SupabaseClient,
  userId: string,
): Promise<PreparedVendorPassword> {
  const key = vendorPasswordKey();
  if (!key) return { error: "Vendor passwords are not configured yet." };

  const { data: owner, error: ownerError } = await admin.auth.admin.getUserById(userId);
  if (ownerError || !owner.user) return { error: "Could not open that account." };
  const email = owner.user.email;
  if (!email) return { error: "That account has no email." };

  const { data: existing, error: readError } = await admin
    .from("vendor_sign_in_secrets")
    .select("ciphertext, chosen")
    .eq("user_id", userId)
    .maybeSingle();
  if (readError) return { error: "Could not open that password." };

  const row =
    existing && typeof existing.ciphertext === "string"
      ? { ciphertext: existing.ciphertext, chosen: existing.chosen === true }
      : null;
  const action = claimPasswordAction(
    row ? { chosen: row.chosen } : null,
    metadata(owner.user).must_set_password === true,
    hasEmailPassword(owner.user),
  );

  if (action === "skip") return { error: null, email, password: null };

  if (action === "resend") {
    try {
      return { error: null, email, password: decryptVendorPassword(row!.ciphertext, key) };
    } catch {
      return { error: "Could not read that password." };
    }
  }

  const previous: StoredSecret | null = row;
  const password = generateVendorPassword();
  const { error: storeError } = await admin.from("vendor_sign_in_secrets").upsert({
    user_id: userId,
    ciphertext: encryptVendorPassword(password, key),
    chosen: false,
  });
  if (storeError) return { error: "Could not store that password." };

  const appMetadata = withMustSetPassword(metadata(owner.user), true);
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    password,
    app_metadata: appMetadata,
  });
  if (updateError) {
    const rollback = secretAfterFailedAuth(previous);
    if (rollback.action === "delete") {
      await admin.from("vendor_sign_in_secrets").delete().eq("user_id", userId);
    } else {
      await admin.from("vendor_sign_in_secrets").upsert({
        user_id: userId,
        ciphertext: rollback.row.ciphertext,
        chosen: rollback.row.chosen,
      });
    }
    return { error: "Could not set a sign-in password." };
  }

  const issued = { error: null as null, email, password };
  const { data: current, error: rereadError } = await admin
    .from("vendor_sign_in_secrets")
    .select("ciphertext")
    .eq("user_id", userId)
    .maybeSingle();
  if (rereadError || !current || typeof current.ciphertext !== "string") return issued;
  let stored: string;
  try {
    stored = decryptVendorPassword(current.ciphertext, key);
  } catch {
    return issued;
  }
  const aligned = alignIssuedPassword(password, stored);
  if (!aligned.realign) return { error: null, email, password: aligned.password };
  const { error: realignError } = await admin.auth.admin.updateUserById(userId, {
    password: aligned.password,
    app_metadata: appMetadata,
  });
  if (!realignError) return { error: null, email, password: aligned.password };
  await admin.from("vendor_sign_in_secrets").upsert({
    user_id: userId,
    ciphertext: encryptVendorPassword(password, key),
    chosen: false,
  });
  return issued;
}

export async function syncChosenVendorPassword(admin: SupabaseClient, user: User, password: string) {
  const { data, error } = await admin
    .from("vendor_sign_in_secrets")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) return { error: "Could not save that password.", stored: false, wrote: false };
  if (!data) return { error: null, stored: true, wrote: false };
  const saved = await saveChosenVendorPassword(admin, user, password);
  return { ...saved, wrote: !saved.error };
}

/** Portal signup must not clear an owed one-time password. */
export async function markChosenPasswordUnlessOwed(admin: SupabaseClient, user: User) {
  const { data: fresh, error } = await admin.auth.admin.getUserById(user.id);
  if (error || !fresh.user) return { error: null };
  if (mustSetPassword(fresh.user.app_metadata)) return { error: null };
  return markChosenVendorPassword(admin, fresh.user);
}

/** Remember that this person chose their own password, so a later claim does not replace it. */
export async function markChosenVendorPassword(admin: SupabaseClient, user: User) {
  const { error: storeError } = await admin.from("vendor_sign_in_secrets").upsert({
    user_id: user.id,
    ciphertext: CHOSEN_PASSWORD_MARKER,
    chosen: true,
  });
  if (storeError) return { error: "Could not save that password." as const };
  const { data: fresh } = await admin.auth.admin.getUserById(user.id);
  if (mustSetPassword(fresh.user?.app_metadata)) return { error: null };
  const nextMeta = withMustSetPassword(metadata(fresh.user ?? user), false);
  const { error: metaError } = await admin.auth.admin.updateUserById(user.id, { app_metadata: nextMeta });
  if (metaError) return { error: "Could not finish that password." as const };
  return { error: null };
}

export async function saveChosenVendorPassword(admin: SupabaseClient, user: User, password: string) {
  if (password.length < 8) return { error: "Could not save that password.", stored: false, wrote: false };
  const { error: storeError } = await admin.from("vendor_sign_in_secrets").upsert({
    user_id: user.id,
    ciphertext: CHOSEN_PASSWORD_MARKER,
    chosen: true,
  });
  if (storeError) return { error: "Could not save that password.", stored: false, wrote: false };
  const { data: fresh } = await admin.auth.admin.getUserById(user.id);
  const nextMeta = withMustSetPassword(metadata(fresh.user ?? user), false);
  let { error: metaError } = await admin.auth.admin.updateUserById(user.id, { app_metadata: nextMeta });
  if (metaError) {
    metaError = (await admin.auth.admin.updateUserById(user.id, { app_metadata: nextMeta })).error;
  }
  if (metaError) return { error: "Could not finish that password.", stored: true, wrote: true };
  return { error: null, stored: true, wrote: true };
}
