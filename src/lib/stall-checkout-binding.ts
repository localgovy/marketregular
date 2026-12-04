import type { SupabaseClient } from "@supabase/supabase-js";

/** Re-read the owner and connected account together, independent of the catalog snapshot. */
export async function stallCheckoutOwner(db: SupabaseClient, vendorId: string, accountId: string) {
  const { data: vendor, error } = await db.from("vendors")
    .select("claimed_by, vendor_stripe_accounts!inner(owner_user_id)")
    .eq("id", vendorId)
    .eq("status", "published")
    .eq("selling_approved", true)
    .eq("vendor_stripe_accounts.stripe_account_id", accountId)
    .eq("vendor_stripe_accounts.card_payments_active", true)
    .maybeSingle();
  if (error) throw new Error("vendor checkout binding could not be checked");
  const accounts = vendor?.vendor_stripe_accounts;
  const account = Array.isArray(accounts) ? accounts[0] : accounts;
  return typeof vendor?.claimed_by === "string" && account?.owner_user_id === vendor.claimed_by
    ? vendor.claimed_by as string : null;
}
