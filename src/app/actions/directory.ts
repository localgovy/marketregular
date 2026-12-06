"use server";

import { FIND_PAGES } from "@/data/find-pages";
import { searchDirectory } from "@/lib/data/catalog";
import { searchProducts } from "@/lib/data/product-search";
import type { ProductHit } from "@/lib/product-hits";
import { foldSearchText } from "@/lib/search-text";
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

function foldHeaderName(value: string) {
  return foldSearchText(value.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

function headerWords(value: string) {
  return foldHeaderName(value).split(/[^a-z0-9]+/).filter(Boolean);
}

const HEADER_STOPWORDS = new Set(["and", "on", "of", "the", "with", "for", "from"]);

function wordForms(word: string) {
  const forms = new Set<string>([word]);
  if (word.length > 4 && word.endsWith("ies")) forms.add(`${word.slice(0, -3)}y`);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) forms.add(word.slice(0, -1));
  if (word.length > 2 && word.endsWith("y")) forms.add(`${word.slice(0, -1)}ies`);
  if (!word.endsWith("s")) forms.add(`${word}s`);
  if (/(?:s|x|z|ch|sh|o)$/.test(word)) forms.add(`${word}es`);
  return forms;
}

function wordMatches(word: string, queryWord: string) {
  if (word === queryWord) return true;
  const queryForms = wordForms(queryWord);
  if (queryForms.has(word)) return true;
  for (const form of wordForms(word)) {
    if (queryForms.has(form)) return true;
  }
  return queryWord.length >= 4 && word.startsWith(queryWord);
}

/** 0 exact, 1 every query word, 2 some query words, 3 none. Plurals count both ways. */
function headerNameScore(name: string, query: string) {
  const foldedName = foldHeaderName(name);
  const foldedQuery = foldHeaderName(query).trim();
  const nameWords = headerWords(name);
  const queryWords = headerWords(query).filter((word) => !HEADER_STOPWORDS.has(word));
  if (!foldedName || !foldedQuery || !nameWords.length || !queryWords.length) {
    return { rank: 3, matched: 0 };
  }
  const matched = queryWords.filter((queryWord) =>
    nameWords.some((word) => wordMatches(word, queryWord)),
  ).length;
  if (matched === 0) return { rank: 3, matched: 0 };
  if (foldedName === foldedQuery) return { rank: 0, matched };
  if (matched === queryWords.length) return { rank: 1, matched };
  return { rank: 2, matched };
}

function joinDetail(parts: Array<string | null | undefined>) {
  const detail = parts.filter((part): part is string => Boolean(part)).join(" · ");
  return detail || null;
}

function offerBetter(next: ProductHit, current: ProductHit) {
  if (next.openToday !== current.openToday) return next.openToday;
  const nextPriced = next.priceCents != null;
  const currentPriced = current.priceCents != null;
  if (nextPriced !== currentPriced) return nextPriced;
  return next.reviewCount > current.reviewCount;
}

/** The hall this offer is actually open at, then one that opens later today. */
function offerPlace(hit: ProductHit) {
  const market =
    hit.markets.find((item) => item.session === "open") ??
    hit.markets.find((item) => item.session === "later") ??
    hit.markets[0] ??
    null;
  const badge =
    market?.session === "open" ? "Open now" : market?.session === "later" ? "Later today" : null;
  return { market, badge };
}

function placeRank(session: ProductHit["markets"][number]["session"]) {
  if (session === "open") return 0;
  if (session === "later") return 1;
  return session ? 2 : 3;
}

export async function suggestListings(q: string) {
  const parsed = suggestQuery.safeParse(q);
  if (!parsed.success) return { markets: [] as { href: string; name: string }[], vendors: [] as { href: string; name: string }[] };
  const query = parsed.data.trim();
  if (query.length < 2) return { markets: [] as { href: string; name: string }[], vendors: [] as { href: string; name: string }[] };
  if (!(await takeCatalogSlot())) {
    return { markets: [], vendors: [] };
  }
  const { markets, vendors } = await searchDirectory({ q: query }, new Date());
  const needle = foldSearchText(query);
  const named = needle
    ? vendors.filter((vendor) => foldSearchText(vendor.name).includes(needle))
    : [];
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

export type HeaderSearchGuide = {
  href: string;
  name: string;
};

export type HeaderSearchHit = {
  href: string;
  name: string;
  detail: string | null;
  logoUrl: string | null;
  priceCents: number | null;
};

export type HeaderSearchSuggestions = {
  guides: HeaderSearchGuide[];
  products: HeaderSearchHit[];
  vendors: HeaderSearchHit[];
  markets: HeaderSearchHit[];
};

function emptyHeaderSearch(): HeaderSearchSuggestions {
  return { guides: [], products: [], vendors: [], markets: [] };
}

function headerGuides(query: string): HeaderSearchGuide[] {
  const ranked: Array<HeaderSearchGuide & { rank: number; matched: number }> = [];
  for (const page of FIND_PAGES) {
    const score = headerNameScore(page.term, query);
    if (score.rank === 3) continue;
    ranked.push({ href: `/find/${page.slug}`, name: page.term, ...score });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.matched - a.matched ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name),
  );
  return ranked.slice(0, 2).map(({ href, name }) => ({ href, name }));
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
  const guides = headerGuides(query);
  const [directory, products] = await Promise.all([
    searchDirectory({ q: query }, new Date()),
    searchProducts({ q: query }),
  ]);
  const guideNames = new Set(guides.map((guide) => foldHeaderName(guide.name)));
  const matchedOffers = products.flatMap((hit) => {
    const score = headerNameScore(hit.itemName, query);
    return score.rank < 3 ? [{ hit, ...score }] : [];
  });
  const offersByName = new Map<string, (typeof matchedOffers)[number]>();
  for (const offer of matchedOffers) {
    const key = foldHeaderName(offer.hit.itemName);
    const current = offersByName.get(key);
    if (!current || offerBetter(offer.hit, current.hit)) offersByName.set(key, offer);
  }
  const productHits = [...offersByName.values()]
    .filter((offer) => !guideNames.has(foldHeaderName(offer.hit.itemName)))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.matched - a.matched ||
        a.hit.itemName.localeCompare(b.hit.itemName),
    )
    .slice(0, 4);

  type VendorPick = {
    slug: string;
    name: string;
    logoUrl: string | null;
    market: string | null;
    badge: string | null;
    nameRank: number;
    openToday: boolean;
    placeRank: number;
  };
  const vendors = new Map<string, VendorPick>();
  for (const vendor of directory.vendors) {
    const score = headerNameScore(vendor.name, query);
    if (score.rank === 3) continue;
    vendors.set(vendor.slug, {
      slug: vendor.slug,
      name: vendor.name,
      logoUrl: vendor.logo_url,
      market: null,
      badge: null,
      nameRank: score.rank,
      openToday: false,
      placeRank: 3,
    });
  }
  for (const offer of matchedOffers) {
    const hit = offer.hit;
    const place = offerPlace(hit);
    const rank = placeRank(place.market?.session);
    const current = vendors.get(hit.vendorSlug);
    const nameRank = headerNameScore(hit.vendorName, query).rank;
    if (!current) {
      vendors.set(hit.vendorSlug, {
        slug: hit.vendorSlug,
        name: hit.vendorName,
        logoUrl: hit.logoUrl,
        market: place.market?.name ?? null,
        badge: place.badge,
        nameRank,
        openToday: place.market?.session === "open",
        placeRank: rank,
      });
      continue;
    }
    if (nameRank < current.nameRank) current.nameRank = nameRank;
    if (place.market && rank < current.placeRank) {
      current.placeRank = rank;
      current.market = place.market.name;
      current.badge = place.badge;
      current.openToday = place.market.session === "open";
    }
  }
  for (const vendor of directory.vendors) {
    const pick = vendors.get(vendor.slug);
    if (pick && !pick.market) {
      pick.market = directory.halls.get(vendor.id)?.[0]?.name ?? null;
    }
  }
  const vendorHits = [...vendors.values()]
    .sort(
      (a, b) =>
        a.nameRank - b.nameRank ||
        Number(b.openToday) - Number(a.openToday) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 4);

  type MarketPick = {
    slug: string;
    name: string;
    city: string | null;
    logoUrl: string | null;
    nameRank: number;
    vendorSlugs: Set<string>;
  };
  const markets = new Map<string, MarketPick>();
  for (const market of directory.markets) {
    const nameRank = Math.min(
      headerNameScore(market.name, query).rank,
      headerNameScore(market.city, query).rank,
    );
    if (nameRank === 3) continue;
    markets.set(market.slug, {
      slug: market.slug,
      name: market.name,
      city: market.city || null,
      logoUrl: market.logo_url,
      nameRank,
      vendorSlugs: new Set(),
    });
  }
  for (const offer of matchedOffers) {
    const seen = new Set<string>();
    for (const market of offer.hit.markets) {
      if (seen.has(market.slug)) continue;
      seen.add(market.slug);
      const current = markets.get(market.slug);
      if (!current) {
        const known = directory.markets.find((item) => item.slug === market.slug);
        markets.set(market.slug, {
          slug: market.slug,
          name: market.name,
          city: market.city || known?.city || null,
          logoUrl: market.logoUrl ?? known?.logo_url ?? null,
          nameRank: known
            ? Math.min(
                headerNameScore(known.name, query).rank,
                headerNameScore(known.city, query).rank,
              )
            : 3,
          vendorSlugs: new Set([offer.hit.vendorSlug]),
        });
        continue;
      }
      current.vendorSlugs.add(offer.hit.vendorSlug);
      if (!current.city && market.city) current.city = market.city;
      if (!current.logoUrl && market.logoUrl) current.logoUrl = market.logoUrl;
    }
  }
  const marketHits = [...markets.values()]
    .sort(
      (a, b) =>
        a.nameRank - b.nameRank ||
        b.vendorSlugs.size - a.vendorSlugs.size ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 4);

  return {
    guides,
    products: productHits.map(({ hit }) => {
      const place = offerPlace(hit);
      return {
        href: `/vendors/${hit.vendorSlug}`,
        name: hit.itemName,
        detail: joinDetail([hit.vendorName, place.market?.name, place.badge]),
        logoUrl: hit.logoUrl,
        priceCents: hit.priceCents,
      };
    }),
    vendors: vendorHits.map((vendor) => ({
      href: `/vendors/${vendor.slug}`,
      name: vendor.name,
      detail: joinDetail([vendor.market, vendor.badge]),
      logoUrl: vendor.logoUrl,
      priceCents: null,
    })),
    markets: marketHits.map((market) => ({
      href: `/markets/${market.slug}`,
      name: market.name,
      detail: market.city,
      logoUrl: market.logoUrl,
      priceCents: null,
    })),
  };
}
