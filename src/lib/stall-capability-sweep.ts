import type { SupabaseClient } from "@supabase/supabase-js";

type Account = { vendor_id: string; stripe_account_id: string };

export async function sweepInactiveStallAccounts(
  db: SupabaseClient,
  refresh: (account: Account) => Promise<unknown>,
  now: () => Date = () => new Date(),
) {
  const { data, error } = await db.from("vendor_stripe_accounts")
    .select("vendor_id, stripe_account_id")
    .eq("card_payments_active", false)
    .order("capabilities_checked_at", { nullsFirst: true })
    .order("vendor_id")
    .limit(200);
  if (error) throw new Error(`vendor capability sweep query failed (${error.code})`);
  const rows = data ?? [];
  let failures = 0;
  for (let i = 0; i < rows.length; i += 5) {
    await Promise.all(rows.slice(i, i + 5).map(async (row) => {
      try {
        // A Stripe failure should move this account to the back as well.
        const { data: checked, error: markError } = await db.from("vendor_stripe_accounts")
          .update({ capabilities_checked_at: now().toISOString() })
          .eq("vendor_id", row.vendor_id).eq("stripe_account_id", row.stripe_account_id)
          .eq("card_payments_active", false)
          .select("vendor_id");
        if (markError) throw new Error("vendor capability check could not be recorded");
        if (checked?.length) await refresh(row);
      } catch {
        failures += 1;
        console.error("vendor capability sweep item failed", row.vendor_id);
      }
    }));
  }
  return failures;
}
