import "server-only";

import { loadMyProfile } from "@/lib/my-profile";
import { needsOnboarding, skipsShopperOnboarding } from "@/lib/onboarding";
import { mustSetPassword } from "@/lib/password-gate";
import { createAuthedServerClient } from "@/lib/supabase/server";
import type { User } from "@supabase/supabase-js";

export const PASSWORD_OWED = "Set a password first.";
export const ONBOARDING_OWED = "Finish setting up this account.";

export function writableUserError(user: Pick<User, "app_metadata"> | null) {
  if (!user) return "Sign in first.";
  if (mustSetPassword(user.app_metadata)) return PASSWORD_OWED;
  return null;
}

/** Session user who may write. An owed one-time password is not enough. */
export async function requireWritableUser() {
  const session = await createAuthedServerClient();
  if (!session.user || !session.supabase) {
    return { supabase: null, user: null, error: "Sign in first." as const };
  }
  const error = writableUserError(session.user);
  if (error) return { supabase: session.supabase, user: session.user, error };
  return { supabase: session.supabase, user: session.user, error: null };
}

/** Shopper writes wait until onboarding is finished, unless a portal skip applies. */
export async function requireOnboardedUser() {
  const gate = await requireWritableUser();
  if (gate.error || !gate.supabase || !gate.user) return gate;
  const { profile, error } = await loadMyProfile(gate.supabase);
  if (error) return { supabase: gate.supabase, user: gate.user, error: "Could not load this account." };
  if (needsOnboarding(profile) && !(await skipsShopperOnboarding(gate.supabase, profile))) {
    return { supabase: gate.supabase, user: gate.user, error: ONBOARDING_OWED };
  }
  return gate;
}
