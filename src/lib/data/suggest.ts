import "server-only";

import { listVendors, shareHeaderSearch } from "@/lib/data/catalog";
import { loadHeaderSearchInputs } from "@/lib/data/header-directory";
import { namedMenuSales } from "@/lib/data/sale-offers";
import { headerNameScore, headerQueryWords } from "@/lib/header-match";
import {
  emptyHeaderSearch,
  rankHeaderSearch,
  type HeaderSearchSuggestions,
} from "@/lib/header-search-rank";
import { isInjectionProbe } from "@/lib/injection-probe";
import { productHref, visiblePriceCents } from "@/lib/product-hits";
import { menuSaleLookupKey, VENDOR_SALES_OPEN } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";

export type MenuVendorHit = {
  slug: string;
  itemName: string;
  priceCents: number | null;
  rank: number;
  href: string;
  saleOffer: {
    href: string;
    label: "Buy" | "Reserve";
  } | null;
};

function cleanQuery(q: string) {
  return q.trim().slice(0, 80);
}

/** Header typeahead. Throws when the directory read fails so a failure is not cached. */
export async function headerSuggestions(q: string): Promise<HeaderSearchSuggestions> {
  const query = cleanQuery(q);
  if (query.length < 2) return emptyHeaderSearch();
  if (!headerQueryWords(query).length) return emptyHeaderSearch();
  const inputs = await shareHeaderSearch(query, () => loadHeaderSearchInputs(query));
  return rankHeaderSearch({
    query,
    directory: inputs.directory,
    menuRows: inputs.menuRows,
    now: new Date(),
    cardSalesOpen: VENDOR_SALES_OPEN && stripeChargesConfigured(),
  });
}

/** One matching menu line per stall, for the markets page. Throws when the lookup fails. */
export async function menuVendorsForSearch(q: string): Promise<MenuVendorHit[]> {
  const query = cleanQuery(q);
  if (query.length < 2) return [];
  if (!headerQueryWords(query).length) return [];
  if (isInjectionProbe(query)) return [];
  const supabase = createServiceClient();
  if (!supabase) return [];
  const [{ data, error }, vendors] = await Promise.all([
    supabase.rpc("header_menu_vendors", { q: query }).abortSignal(AbortSignal.timeout(4000)),
    listVendors(),
  ]);
  if (error || !Array.isArray(data)) throw new Error("Could not search stalls");
  const hits: Array<MenuVendorHit & { listPriceCents: number | null }> = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.vendor_slug !== "string" || typeof item.item_name !== "string") continue;
    const score = headerNameScore(item.item_name, query);
    if (score.rank > 2) continue;
    const listPriceCents = typeof item.price_cents === "number" ? item.price_cents : null;
    hits.push({
      slug: item.vendor_slug,
      itemName: item.item_name,
      priceCents: visiblePriceCents(
        typeof item.product_category === "string" ? item.product_category : null,
        listPriceCents,
        item.contains_alcohol === true,
      ),
      listPriceCents,
      rank: score.rank,
      href: productHref(typeof item.product_slug === "string" ? item.product_slug : null, item.item_name),
      saleOffer: null,
    });
  }
  if (!hits.length) return hits;
  const idBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor.id]));
  const sales = await namedMenuSales(
    hits.flatMap((hit) => {
      const vendorId = idBySlug.get(hit.slug);
      if (!vendorId) return [];
      return [
        {
          vendorId,
          vendorSlug: hit.slug,
          name: hit.itemName,
          priceCents: hit.listPriceCents,
          visibleCents: hit.priceCents,
        },
      ];
    }),
  );
  return hits.map((hit) => {
    const named = sales.get(menuSaleLookupKey(hit.slug, hit.itemName, hit.listPriceCents));
    return {
      slug: hit.slug,
      itemName: hit.itemName,
      priceCents: named ? named.priceCents : hit.priceCents,
      rank: hit.rank,
      href: hit.href,
      saleOffer: named?.offer ?? null,
    };
  });
}
