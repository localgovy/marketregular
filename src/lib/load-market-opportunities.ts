import "server-only";
import { opportunityDetailsUnavailable, presentMarketOpportunities } from "@/lib/market-opportunities";
import { torontoDate } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MARKET_FIELDS = "markets!inner(name, slug, status)";
const BASE_FIELDS = `id, title, summary, categories, apply_url, opens_on, closes_on, status, ${MARKET_FIELDS}`;
const DETAIL_FIELDS = `id, title, summary, categories, apply_url, opens_on, closes_on, status, fee_label, fee_amount_cents, fee_unit, organizer_email, organizer_phone, requirements, requirement_flags, deadline_basis, opens_month, event_starts_on, event_ends_on, event_venue, ${MARKET_FIELDS}`;

/**
 * Open calls for the vendor workspace, including rows that only name a
 * month. Call this only after the page has confirmed the signed-in user
 * owns the stall. Source fields stay on the server. Opening-soon rows are
 * in the list and the panel keeps them out of the open-call count.
 */
export async function loadOpenMarketOpportunities(menuCategories: readonly string[]) {
  const supabase = createServiceClient();
  const today = torontoDate();
  if (!supabase || !ISO_DATE.test(today)) return [];
  const detailed = await openRows(supabase, today, DETAIL_FIELDS);
  if (!detailed.error) return presentMarketOpportunities(detailed.data ?? [], menuCategories, today);
  if (!opportunityDetailsUnavailable(detailed.error.message)) {
    console.error("market opportunities", detailed.error.message);
    return [];
  }
  const plain = await openRows(supabase, today, BASE_FIELDS);
  if (plain.error) {
    console.error("market opportunities", plain.error.message);
    return [];
  }
  return presentMarketOpportunities(plain.data ?? [], menuCategories, today);
}

function openRows(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  today: string,
  columns: string,
) {
  return supabase
    .from("market_opportunities")
    .select(columns)
    .eq("status", "open")
    .eq("markets.status", "published")
    .or(`closes_on.is.null,closes_on.gte.${today}`);
}
