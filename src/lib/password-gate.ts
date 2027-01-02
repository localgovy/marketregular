import type { User } from "@supabase/supabase-js";
import { passwordRecoveryMatches } from "@/lib/password-recovery";

/** First sign-in after an issued password must land on the new-password page. */
export function mustSetPassword(appMetadata: unknown) {
  return (
    typeof appMetadata === "object" &&
    appMetadata !== null &&
    (appMetadata as { must_set_password?: unknown }).must_set_password === true
  );
}

/** The reset cookie names the account that opened the link. Another sign-in does not inherit it. */
export function recoveryMatchesUser(cookie: string | undefined, userId: string) {
  return passwordRecoveryMatches(cookie, userId);
}

/** A recovery link proves the inbox. A normal sign-in still needs the current password. */
export function canChangePassword(input: {
  recovery: boolean;
  hasPassword: boolean;
  currentOk: boolean;
  recentSignIn: boolean;
}) {
  if (input.recovery) return true;
  if (input.hasPassword) return input.currentOk;
  return input.recentSignIn;
}

export function passwordChangeAllowed(path: string) {
  const bare = path.split("?")[0]?.split("#")[0] ?? path;
  return bare === "/account/password" || bare.startsWith("/auth/");
}

export function recentlySignedIn(user: Pick<User, "last_sign_in_at">, now = Date.now()) {
  const at = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
  return Number.isFinite(at) && at <= now && now - at < 10 * 60 * 1000;
}

export function hasPasswordIdentity(user: Pick<User, "identities">) {
  return (user.identities ?? []).some((identity) => identity.provider === "email");
}
