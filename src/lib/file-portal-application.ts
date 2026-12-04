import "server-only";

import { CLAIM_INBOX, SITE_URL } from "@/lib/constants";
import {
  clientIp,
  hashMailKey,
  releaseMailSlot,
  releaseSiteMailSlot,
  takeMailSlot,
  takeSiteMailSlot,
} from "@/lib/mail-limit";
import {
  PORTAL_ORG_COOKIE,
  PORTAL_SIGNUP_META,
  encodePortalOrgCookie,
  portalOrgCookieOptions,
  readPortalSignupIntent,
  type PortalSignupIntent,
} from "@/lib/portal-application";
import { sendPortalApplicationNotice } from "@/lib/portal-application-mail";
import { savePortalApplication, type PortalApplicationResult } from "@/lib/save-portal-application";
import { createServiceClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import type { SupabaseClient, User } from "@supabase/supabase-js";

export type { PortalApplicationResult };

type Listing = { id: string; name: string; path: string };

async function openListing(
  service: SupabaseClient,
  kind: "vendor" | "market",
  id: string,
  userId: string,
): Promise<{ error: string } | { listing: Listing }> {
  const table = kind === "vendor" ? "vendors" : "markets";
  const { data } = await service
    .from(table)
    .select("id, name, slug, status, claimed_by")
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();
  if (!data?.slug || !data.name) return { error: "That listing is missing." };
  if (data.claimed_by && data.claimed_by !== userId) {
    return {
      error:
        kind === "vendor"
          ? "Someone else already runs this vendor."
          : "Someone else already runs this market.",
    };
  }
  return {
    listing: {
      id: data.id as string,
      name: data.name as string,
      path: kind === "vendor" ? `/vendors/${data.slug}` : `/markets/${data.slug}`,
    },
  };
}

async function alreadyOwns(supabase: SupabaseClient, kind: "vendor" | "market", listingId: string) {
  const { data, error } = await supabase.rpc(kind === "vendor" ? "owns_vendor" : "owns_market", {
    p_id: listingId,
  });
  return !error && data === true;
}

const SIGN_IN_FIRST = "Sign in first so we can assign the listing to this account.";
type PortalApplicationInput = PortalSignupIntent & { supabase: SupabaseClient };

async function portalUser(supabase: SupabaseClient, expectedId?: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user && (!expectedId || user.id === expectedId) ? user : null;
}

export async function filePortalApplication(
  input: PortalApplicationInput,
  source: "form" | "signup" = "form",
): Promise<PortalApplicationResult> {
  const user = await portalUser(input.supabase);
  return user ? fileForUser(input, user, source === "signup") : { error: SIGN_IN_FIRST };
}

async function fileForUser(
  input: PortalApplicationInput,
  user: User,
  automatic: boolean,
): Promise<PortalApplicationResult> {
  const { supabase, kind } = input;
  if (!user.email_confirmed_at) return { error: "Confirm your email, then send the request." };

  const requestId = input.requestId?.toLowerCase() ?? null;
  const organizationName = requestId ? null : input.organizationName;
  if (requestId && input.organizationName) {
    return { error: "Send the listing or the organization name, not both." };
  }
  if (!requestId && !organizationName) {
    return { error: kind === "vendor" ? "Add the vendor or the organization name." : "Add the market or the organization name." };
  }

  const prepared: { listing?: Listing; release?: () => Promise<void> } = {};
  const saved = await savePortalApplication(
    supabase,
    { kind, userId: user.id, requestId, organizationName, automatic },
    async () => {
      const service = createServiceClient();
      if (!service) return { error: "Could not save that request." };
      if (requestId) {
        const opened = await openListing(service, kind, requestId, user.id);
        if ("error" in opened) return opened;
        if (await alreadyOwns(supabase, kind, opened.listing.id)) {
          return {
            error: null,
            message: kind === "vendor" ? "You already edit this vendor." : "You already edit this market.",
          };
        }
        prepared.listing = opened.listing;
      }

      const ip = await clientIp();
      const ipKey = hashMailKey(`ip:${ip}`);
      const keys = [hashMailKey(`ip:${ip}|user:${user.id}`), hashMailKey(`user:${user.id}`)];
      const wait = { error: "Wait a bit before sending another request." };
      if (!(await takeMailSlot(service, "claim_ip", [ipKey]))) return wait;
      if (!(await takeMailSlot(service, "claim", keys))) {
        await releaseMailSlot(service, "claim_ip", [ipKey]);
        return wait;
      }
      prepared.release = async () => {
        await releaseMailSlot(service, "claim_ip", [ipKey]);
        await releaseMailSlot(service, "claim", keys);
      };
      return null;
    },
  );
  if (!saved.changed) await prepared.release?.();
  if (saved.error || saved.message) return { error: saved.error, message: saved.message };

  if (saved.changed) {
    const { listing } = prepared;
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();
    const name = profile?.display_name?.trim() || user.email || "Account";
    if (user.email && (await takeSiteMailSlot())) {
      const notice = await sendPortalApplicationNotice({
        to: CLAIM_INBOX,
        replyTo: user.email,
        kind,
        name,
        email: user.email,
        organizationName,
        listingName: listing?.name ?? null,
        listingUrl: listing ? `${SITE_URL}${listing.path}` : null,
      });
      if (!notice.sent) await releaseSiteMailSlot();
    }

    revalidatePath(kind === "vendor" ? "/vendor" : "/market");
    revalidatePath("/account");
    revalidatePath("/admin/applications");
  }

  const jar = await cookies();
  jar.set(PORTAL_ORG_COOKIE, "", { ...portalOrgCookieOptions(), maxAge: 0 });
  return { error: null, message: "Thanks. We'll email you when the listing is assigned." };
}

async function clearPortalIntent(userId: string) {
  const admin = createServiceClient();
  if (!admin) return;
  const { error } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { [PORTAL_SIGNUP_META]: null },
  });
  if (error) console.error("auth.portalSignup", error.message);
}

/** Files the request stored at signup, once, from whichever confirm path created the session. */
export async function completePortalSignup(supabase: SupabaseClient, user: User) {
  if (!readPortalSignupIntent(user.app_metadata)) return;
  const fresh = await portalUser(supabase, user.id);
  if (!fresh) return;
  // An earlier callback may already have consumed the intent in this session.
  const intent = readPortalSignupIntent(fresh.app_metadata);
  if (!intent) return;
  const filed = await fileForUser({ supabase, ...intent }, fresh, true);
  if (!filed.error) {
    await clearPortalIntent(user.id);
    return;
  }
  console.error("auth.portalSignup", filed.error);
  if (intent.organizationName) {
    const jar = await cookies();
    jar.set(PORTAL_ORG_COOKIE, encodePortalOrgCookie(intent.organizationName), portalOrgCookieOptions());
  }
}

/** Files a listing request carried on the sign-in next path. */
export async function fileRequestedListing(
  supabase: SupabaseClient,
  user: User,
  kind: "vendor" | "market",
  requestId: string | null,
) {
  if (!requestId) return;
  const fresh = await portalUser(supabase, user.id);
  if (!fresh) return;
  const filed = await fileForUser({ supabase, kind, requestId, organizationName: null }, fresh, true);
  if (filed.error) console.error("auth.portalSignup", filed.error);
}
