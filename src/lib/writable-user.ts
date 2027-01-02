import "server-only";

import { mustSetPassword } from "@/lib/password-gate";
import { createAuthedServerClient } from "@/lib/supabase/server";
import type { User } from "@supabase/supabase-js";

export const PASSWORD_OWED = "Set a password first.";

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
