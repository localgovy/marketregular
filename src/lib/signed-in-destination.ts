import { passwordChangeHref } from "@/lib/auth-redirect";
import { loadMyProfile } from "@/lib/my-profile";
import { onboardingExemptPath, onboardingHref, skipsShopperOnboarding } from "@/lib/onboarding";
import { mustSetPassword, passwordChangeAllowed } from "@/lib/password-gate";
import type { SupabaseClient, User } from "@supabase/supabase-js";

/** Server Actions must redirect to the gate itself, not fetch its target through Proxy.
 * Otherwise the browser can display the gate at the target URL and drop its fragment. */
export async function signedInDestination(supabase: SupabaseClient, user: User, next: string) {
  if (mustSetPassword(user.app_metadata) && !passwordChangeAllowed(next)) {
    return passwordChangeHref(next);
  }
  if (onboardingExemptPath(next.split(/[?#]/, 1)[0])) return next;

  const { profile, error } = await loadMyProfile(supabase);
  if (error) return "/account/retry";
  if (!(await skipsShopperOnboarding(supabase, profile))) return onboardingHref(next);
  return next;
}
