import "server-only";
import { presentMarketOpportunities } from "@/lib/market-opportunities";
import { torontoDate } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Open calls for the vendor workspace. Call this only after the page has
 * confirmed the signed-in user owns the stall. Source fields stay on the server.
 */
export async function loadOpenMarketOpportunities(menuCategories: readonly string[]) {
  const supabase = createServiceClient();
  const today = torontoDate();
  if (!supabase || !ISO_DATE.test(today)) return [];
  const { data, error } = await supabase
    .from("market_opportunities")
    .select("id, title, summary, categories, apply_url, opens_on, closes_on, status, markets!inner(name, slug, status)")
    .eq("status", "open")
    .eq("markets.status", "published")
    .or(`closes_on.is.null,closes_on.gte.${today}`);
  if (error) {
    console.error("market opportunities", error.message);
    return [];
  }
  return presentMarketOpportunities(data ?? [], menuCategories, today);
}
