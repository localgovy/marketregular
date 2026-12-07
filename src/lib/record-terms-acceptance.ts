import "server-only";

import { createServiceClient } from "@/lib/supabase/admin";
import { termsAreCurrent } from "@/lib/selling";

/** Records that this signed-in account agreed to the terms now. */
export async function recordTermsAcceptance(userId: string) {
  const admin = createServiceClient();
  if (!admin) return { error: "Could not save that agreement." as const };
  const { error } = await admin
    .from("profiles")
    .update({ terms_accepted_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) return { error: "Could not save that agreement." as const };
  return { error: null };
}

export async function vendorTermsCurrent(userId: string) {
  const admin = createServiceClient();
  if (!admin) return false;
  const { data } = await admin.from("profiles").select("terms_accepted_at").eq("id", userId).maybeSingle();
  const stamp = data && typeof data.terms_accepted_at === "string" ? data.terms_accepted_at : null;
  return termsAreCurrent(stamp);
}
