import "server-only";

import { buildApplyHref, isProductionBuild } from "@/lib/data/build-snapshot";
import { pickApplyHref } from "@/lib/listing-audience";
import { torontoDate } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";

/** Public Apply link for a market with an open vendor call. Missing data stays a quiet null. */
export async function openMarketApplyHref(marketId: string): Promise<string | null> {
  if (isProductionBuild()) {
    const baked = buildApplyHref(marketId);
    if (baked !== undefined) return baked;
  }
  try {
    const supabase = createServiceClient();
    if (!supabase) return null;
    const today = torontoDate();
    const { data, error } = await supabase
      .from("market_opportunities")
      .select("apply_url, closes_on")
      .eq("market_id", marketId)
      .eq("status", "open")
      .or(`closes_on.is.null,closes_on.gte.${today}`)
      .order("closes_on", { ascending: true, nullsFirst: false })
      .limit(8);
    if (error || !data) return null;
    return pickApplyHref(data, today);
  } catch {
    return null;
  }
}
