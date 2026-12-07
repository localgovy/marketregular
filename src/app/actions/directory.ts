"use server";

import { listVendors, searchDirectory, shareHeaderSearch } from "@/lib/data/catalog";
import { loadHeaderSearchInputs } from "@/lib/data/header-directory";
import { namedMenuSales } from "@/lib/data/sale-offers";
import {
  emptyHeaderSearch,
  rankHeaderSearch,
  type HeaderSearchSuggestions,
} from "@/lib/header-search-rank";
import { isInjectionProbe } from "@/lib/injection-probe";
import { productHref, visiblePriceCents } from "@/lib/product-hits";
import { HEADER_STOPWORDS, headerNameScore, headerWords, textListsName } from "@/lib/header-match";
import { menuSaleLookupKey, VENDOR_SALES_OPEN } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { takeCatalogSlot } from "@/lib/mail-limit";
import {
  DIRECTORY_MARKET_PAGE,
  DIRECTORY_VENDOR_PAGE,
  directoryVendorCards,
  filtersFromSearch,
  nextDirectoryPage,
  schedulesForMarketIds,
  toDirectoryMarketCard,
  type DirectoryMarketCard,
  type DirectorySchedule,
  type DirectoryVendorCard,
} from "@/lib/directory-page";
import { parseDirectorySort, type MarketsSearch } from "@/lib/find-paths";
import { z } from "zod";

const seenSchema = z.array(z.string().trim().min(1).max(80)).max(2_000);

const searchSchema = z.object({
  q: z.string().max(200).optional(),
  weekdays: z.array(z.number()).max(7).optional(),
  tags: z.array(z.string().max(80)).max(24).optional(),
  areas: z.array(z.string().max(80)).max(24).optional(),
  setup: z.string().max(40).optional(),
  openNow: z.boolean().optional(),
  lat: z.string().max(32).optional(),
  lng: z.string().max(32).optional(),
  sort: z.string().max(20).optional(),
});

function sanitizeSearch(raw: unknown): MarketsSearch {
  const parsed = searchSchema.safeParse(raw);
  if (!parsed.success) return {};
  const search = parsed.data;
  const weekdays = (search.weekdays ?? []).filter(
    (day) => Number.isInteger(day) && day >= 0 && day <= 6,
  );
  const lat = search.lat?.trim() ?? "";
  const lng = search.lng?.trim() ?? "";
  const hasNear = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat !== "" && lng !== "";
  return {
    q: search.q?.trim().slice(0, 80) || undefined,
    weekdays: weekdays.length ? weekdays : undefined,
    tags: search.tags?.filter((tag) => tag.length > 0),
    areas: search.areas?.filter((area) => area.length > 0),
    setup: search.setup?.trim() || undefined,
    openNow: Boolean(search.openNow),
    lat: lat || undefined,
    lng: lng || undefined,
    sort: parseDirectorySort(search.sort, hasNear),
  };
}

export async function getDirectorySlice(input: {
  search: MarketsSearch;
  kind: "markets" | "vendors";
  seen: string[];
  now?: string;
}): Promise<{
  markets: DirectoryMarketCard[];
  vendors: DirectoryVendorCard[];
  schedulesByMarket: Record<string, DirectorySchedule[]>;
  done: boolean;
}> {
  const parsed = z
    .object({
      search: z.unknown().optional(),
      kind: z.enum(["markets", "vendors"]).optional(),
      seen: seenSchema.optional(),
      now: z.string().max(40).optional(),
    })
    .safeParse(input);
  if (!parsed.success) {
    throw new Error("Couldn't load more.");
  }
  if (!(await takeCatalogSlot())) {
    throw new Error("Couldn't load more.");
  }
  const kind = parsed.data.kind === "vendors" ? "vendors" : "markets";
  const seen = new Set(parsed.data.seen ?? []);
  const take = kind === "markets" ? DIRECTORY_MARKET_PAGE : DIRECTORY_VENDOR_PAGE;
  const clock = parsed.data.now ? new Date(parsed.data.now) : new Date();
  const now = Number.isNaN(clock.getTime()) ? new Date() : clock;
  const { markets, vendors, schedulesByMarket, halls } = await searchDirectory(
    filtersFromSearch(sanitizeSearch(parsed.data.search)),
    now,
  );
  if (kind === "markets") {
    const { page, done } = nextDirectoryPage(markets, seen, take);
    const slice = page.map(toDirectoryMarketCard);
    return {
      markets: slice,
      vendors: [],
      schedulesByMarket: schedulesForMarketIds(
        schedulesByMarket,
        slice.map((market) => market.id),
      ),
      done,
    };
  }
  const { page, done } = nextDirectoryPage(vendors, seen, take);
  return {
    markets: [],
    vendors: directoryVendorCards(page, halls, 0, page.length),
    schedulesByMarket: {},
    done,
  };
}

const suggestQuery = z.string().max(80);
const headerQuery = z.string().max(500);

export async function suggestListings(q: string) {
  const parsed = suggestQuery.safeParse(q);
  if (!parsed.success) return { markets: [] as { href: string; name: string }[], vendors: [] as { href: string; name: string }[] };
  const query = parsed.data.trim();
  if (query.length < 2) return { markets: [] as { href: string; name: string }[], vendors: [] as { href: string; name: string }[] };
  if (!(await takeCatalogSlot())) {
    return { markets: [], vendors: [] };
  }
  const { markets, vendors } = await searchDirectory({ q: query }, new Date());
  const named = query ? vendors.filter((vendor) => textListsName(query, vendor.name)) : [];
  return {
    markets: markets.slice(0, 6).map((market) => ({
      href: `/markets/${market.slug}`,
      name: market.name,
    })),
    vendors: named.slice(0, 6).map((vendor) => ({
      href: `/vendors/${vendor.slug}`,
      name: vendor.name,
    })),
  };
}

export type {
  HeaderSearchGuide,
  HeaderSearchHit,
  HeaderSearchSuggestions,
} from "@/lib/header-search-rank";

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

/** One matching menu line per stall, for the markets page. A miss keeps the local list. */
export async function menuVendorsForSearch(q: string): Promise<MenuVendorHit[]> {
  const parsed = headerQuery.safeParse(q);
  if (!parsed.success) return [];
  const query = parsed.data.trim().slice(0, 80);
  if (query.length < 2) return [];
  if (headerWords(query).every((word) => HEADER_STOPWORDS.has(word))) return [];
  if (isInjectionProbe(query)) return [];
  const supabase = createServiceClient();
  if (!supabase) return [];
  const [{ data, error }, vendors] = await Promise.all([
    supabase.rpc("header_menu_vendors", { q: query }).abortSignal(AbortSignal.timeout(4000)),
    listVendors(),
  ]);
  if (error || !Array.isArray(data)) return [];
  const hits: Array<MenuVendorHit & { listPriceCents: number | null }> = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.vendor_slug !== "string" || typeof item.item_name !== "string") continue;
    const score = headerNameScore(item.item_name, query);
    if (score.rank > 2) continue;
    const rank = score.rank;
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
      rank,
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

/**
 * Header typeahead. Not charged to the catalog page limit: that cap is for
 * paging, and a closed slot would blank the list while someone is still typing.
 */
export async function suggestHeaderSearch(q: string): Promise<HeaderSearchSuggestions> {
  const parsed = headerQuery.safeParse(q);
  if (!parsed.success) return emptyHeaderSearch();
  const query = parsed.data.trim().slice(0, 80);
  if (query.length < 2) return emptyHeaderSearch();
  if (headerWords(query).every((word) => HEADER_STOPWORDS.has(word))) return emptyHeaderSearch();
  const inputs = await shareHeaderSearch(query, () => loadHeaderSearchInputs(query));
  return rankHeaderSearch({
    query,
    directory: inputs.directory,
    menuRows: inputs.menuRows,
    now: new Date(),
    cardSalesOpen: VENDOR_SALES_OPEN && stripeChargesConfigured(),
  });
}
