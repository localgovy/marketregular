"use server";

import { FIND_PAGES } from "@/data/find-pages";
import { searchDirectory } from "@/lib/data/catalog";
import { isInjectionProbe } from "@/lib/injection-probe";
import { visiblePriceCents } from "@/lib/product-hits";
import { hallSession } from "@/lib/product-visit";
import { foldSearchText } from "@/lib/search-text";
import { createServiceClient } from "@/lib/supabase/admin";
import type { MarketSchedule, VendorHall } from "@/types/database";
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

function takesEs(word: string) {
  return /(?:s|x|z|ch|sh|o)$/.test(word);
}

/** berry → berries. day stays days, because the y follows a vowel. */
function takesIes(word: string) {
  return word.length > 2 && /[^aeiou]y$/.test(word);
}

function pluralOf(stem: string) {
  if (takesIes(stem)) return `${stem.slice(0, -1)}ies`;
  if (takesEs(stem)) return `${stem}es`;
  return `${stem}s`;
}

/** The singular when the plural rule rebuilds this word. pies → pie. asparagus stays null. */
function realPluralStem(word: string) {
  if (/(?:us|is|as|ss)$/.test(word)) return null;
  if (word.length > 4 && word.endsWith("ies")) {
    const stem = `${word.slice(0, -3)}y`;
    return pluralOf(stem) === word ? stem : null;
  }
  if (word.endsWith("es") && word.length > 2) {
    const stem = word.slice(0, -2);
    if (pluralOf(stem) === word) return stem;
  }
  if (word.length > 3 && word.endsWith("s")) {
    const stem = word.slice(0, -1);
    if (pluralOf(stem) === word) return stem;
  }
  return null;
}

/** asparagus, hummus, plus, and glass are not plurals. */
function addPluralStem(forms: Set<string>, word: string) {
  const stem = realPluralStem(word);
  if (stem) forms.add(stem);
}

function wordForms(word: string) {
  const forms = new Set<string>([word]);
  addPluralStem(forms, word);
  const inflected = takesIes(word) || takesEs(word);
  if (takesIes(word)) forms.add(`${word.slice(0, -1)}ies`);
  if (takesEs(word)) forms.add(`${word}es`);
  if (!inflected && !word.endsWith("s")) forms.add(`${word}s`);
  return forms;
}

type MatchKind = "word" | "inflection" | "prefix" | "none";

function matchKind(word: string, queryWord: string): { kind: MatchKind; extra: number } {
  if (word === queryWord) return { kind: "word", extra: 0 };
  // One word has to be a form of the other. Comparing every generated form
  // would treat "car" and "card" as the same word, because both grow a "cards".
  // Both directions, so a fake stem like "asparagu" cannot claim "asparagus"
  // just by growing an s. A real plural still round-trips (pie ↔ pies).
  if (wordForms(queryWord).has(word) && wordForms(word).has(queryWord)) {
    return { kind: "inflection", extra: 0 };
  }
  // "pies" is the plural of pie, not a prefix of a longer word.
  if (
    realPluralStem(queryWord) == null &&
    queryWord.length >= 4 &&
    word.startsWith(queryWord) &&
    !(word === `${queryWord}s` && /(?:us|is|as|ss)$/.test(word))
  ) {
    return { kind: "prefix", extra: word.length - queryWord.length };
  }
  return { kind: "none", extra: 0 };
}

function bestKind(nameWords: string[], queryWord: string) {
  let best: MatchKind = "none";
  let extra = 0;
  for (const word of nameWords) {
    const match = matchKind(word, queryWord);
    if (match.kind === "word") return match;
    if (match.kind === "inflection") {
      best = "inflection";
      extra = 0;
    } else if (match.kind === "prefix" && (best === "none" || match.extra < extra)) {
      best = "prefix";
      extra = match.extra;
    }
  }
  return { kind: best, extra };
}

/** 0 exact string, 1 every word is whole or inflected, 2 a prefix or a partial, 3 none. */
function headerNameScore(name: string, query: string) {
  const foldedName = foldHeaderName(name);
  const foldedQuery = foldHeaderName(query).trim();
  const nameWords = headerWords(name);
  const queryWords = headerWords(query).filter((word) => !HEADER_STOPWORDS.has(word));
  if (!foldedName || !foldedQuery || !nameWords.length || !queryWords.length) {
    return { rank: 3, matched: 0, extra: 0 };
  }
  const parts = queryWords.map((queryWord) => bestKind(nameWords, queryWord));
  const matched = parts.filter((part) => part.kind !== "none").length;
  const extra = parts.reduce(
    (max, part) => (part.kind === "none" ? max : Math.max(max, part.extra)),
    0,
  );
  if (matched === 0) return { rank: 3, matched: 0, extra: 0 };
  if (foldedName === foldedQuery) return { rank: 0, matched, extra: 0 };
  const firm = parts.every((part) => part.kind === "word" || part.kind === "inflection");
  if (firm) return { rank: 1, matched, extra: 0 };
  return { rank: 2, matched, extra };
}

function joinDetail(parts: Array<string | null | undefined>) {
  const detail = parts.filter((part): part is string => Boolean(part)).join(" · ");
  return detail || null;
}

type HeaderOfferHit = {
  itemName: string;
  vendorName: string;
  vendorSlug: string;
  vendorId: string;
  logoUrl: string | null;
  priceCents: number | null;
  openToday: boolean;
  reviewCount: number;
  markets: Array<{
    name: string;
    slug: string;
    city: string | null;
    session?: "open" | "later" | "off";
    logoUrl?: string | null;
  }>;
};

function offerBetter(next: HeaderOfferHit, current: HeaderOfferHit) {
  if (next.openToday !== current.openToday) return next.openToday;
  const nextPriced = next.priceCents != null;
  const currentPriced = current.priceCents != null;
  if (nextPriced !== currentPriced) return nextPriced;
  return next.reviewCount > current.reviewCount;
}

/** The hall this offer is actually open at, then one that opens later today. */
function offerPlace(hit: HeaderOfferHit) {
  const market =
    hit.markets.find((item) => item.session === "open") ??
    hit.markets.find((item) => item.session === "later") ??
    hit.markets[0] ??
    null;
  const badge =
    market?.session === "open" ? "Open now" : market?.session === "later" ? "Later today" : null;
  return { market, badge };
}

function placeRank(session: HeaderOfferHit["markets"][number]["session"]) {
  if (session === "open") return 0;
  if (session === "later") return 1;
  return session ? 2 : 3;
}

function spreadByVendor<T extends { hit: { vendorSlug: string } }>(ranked: T[], limit: number) {
  const picked: T[] = [];
  const seen = new Set<string>();
  for (const offer of ranked) {
    if (seen.has(offer.hit.vendorSlug)) continue;
    seen.add(offer.hit.vendorSlug);
    picked.push(offer);
    if (picked.length === limit) return picked;
  }
  for (const offer of ranked) {
    if (picked.includes(offer)) continue;
    picked.push(offer);
    if (picked.length === limit) break;
  }
  return picked;
}

/** Open hall for a vendor the offer list did not place, then one that opens later. */
function nameMatchPlace(
  halls: VendorHall[] | undefined,
  schedulesByMarket: Record<string, MarketSchedule[]>,
  now: Date,
) {
  let later: { name: string; slug: string; badge: string; placeRank: number } | null = null;
  for (const hall of halls ?? []) {
    const session = hallSession(
      {
        days: hall.days,
        province: hall.province,
        schedules: schedulesByMarket[hall.marketId] ?? [],
      },
      now,
    );
    if (session === "open") {
      return { name: hall.name, slug: hall.slug, badge: "Open now", placeRank: 0 };
    }
    if (session === "later" && !later) {
      later = { name: hall.name, slug: hall.slug, badge: "Later today", placeRank: 1 };
    }
  }
  return later;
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
  /** Firm menu hits outrank a weaker guide, so they render first. */
  productsFirst: boolean;
};

function emptyHeaderSearch(): HeaderSearchSuggestions {
  return { guides: [], products: [], vendors: [], markets: [], productsFirst: false };
}

function headerGuides(query: string) {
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
  return ranked.slice(0, 2);
}

type HeaderMenuRow = {
  item_name: string;
  price_cents: number | null;
  product_slug: string | null;
  product_category: string | null;
  contains_alcohol: boolean;
  vendor_name: string;
  vendor_slug: string;
  vendor_id: string;
  logo_url: string | null;
};

function readMenuRows(data: unknown): HeaderMenuRow[] {
  if (data == null) return [];
  if (!Array.isArray(data)) throw new Error("Could not search products");
  return data.map((row) => {
    if (!row || typeof row !== "object") throw new Error("Could not search products");
    const item = row as Record<string, unknown>;
    if (
      typeof item.item_name !== "string" ||
      typeof item.vendor_name !== "string" ||
      typeof item.vendor_slug !== "string" ||
      typeof item.vendor_id !== "string"
    ) {
      throw new Error("Could not search products");
    }
    return {
      item_name: item.item_name,
      price_cents: typeof item.price_cents === "number" ? item.price_cents : null,
      product_slug: typeof item.product_slug === "string" ? item.product_slug : null,
      product_category: typeof item.product_category === "string" ? item.product_category : null,
      contains_alcohol: item.contains_alcohol === true,
      vendor_name: item.vendor_name,
      vendor_slug: item.vendor_slug,
      vendor_id: item.vendor_id,
      logo_url: typeof item.logo_url === "string" ? item.logo_url : null,
    };
  });
}

/** Name-index lookup. A timeout or a bad payload rejects the search. */
async function headerMenuHits(query: string): Promise<HeaderMenuRow[]> {
  const supabase = createServiceClient();
  if (!supabase) throw new Error("Could not search products");
  const { data, error } = await supabase
    .rpc("header_menu_hits", { q: query })
    .abortSignal(AbortSignal.timeout(4000));
  if (error) throw new Error("Could not search products");
  return readMenuRows(data);
}

function menuOffer(
  row: HeaderMenuRow,
  halls: VendorHall[] | undefined,
  schedulesByMarket: Record<string, MarketSchedule[]>,
  now: Date,
): HeaderOfferHit {
  const place = nameMatchPlace(halls, schedulesByMarket, now);
  const session = place == null ? null : place.placeRank === 0 ? "open" : "later";
  return {
    itemName: row.item_name,
    vendorName: row.vendor_name,
    vendorSlug: row.vendor_slug,
    vendorId: row.vendor_id,
    logoUrl: row.logo_url,
    priceCents: visiblePriceCents(row.product_category, row.price_cents, row.contains_alcohol),
    openToday: session != null,
    reviewCount: 0,
    markets:
      place && session
        ? [{ name: place.name, slug: place.slug, city: null, session }]
        : [],
  };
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
  const now = new Date();
  const [directory, menuRows] = await Promise.all([
    searchDirectory({ q: query }, now),
    isInjectionProbe(query) ? Promise.resolve([]) : headerMenuHits(query),
  ]);
  const guideNames = new Set(guides.map((guide) => foldHeaderName(guide.name)));
  const products = menuRows.map((row) =>
    menuOffer(row, directory.halls.get(row.vendor_id), directory.schedulesByMarket, now),
  );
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
  const rankedProducts = [...offersByName.values()]
    .filter((offer) => !guideNames.has(foldHeaderName(offer.hit.itemName)))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.matched - a.matched ||
        a.extra - b.extra ||
        placeRank(offerPlace(a.hit).market?.session) - placeRank(offerPlace(b.hit).market?.session) ||
        a.hit.itemName.localeCompare(b.hit.itemName),
    );
  const productHits = spreadByVendor(rankedProducts, 4);

  type VendorPick = {
    slug: string;
    name: string;
    logoUrl: string | null;
    market: string | null;
    badge: string | null;
    nameRank: number;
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
        placeRank: rank,
      });
      continue;
    }
    if (nameRank < current.nameRank) current.nameRank = nameRank;
    if (place.market && rank < current.placeRank) {
      current.placeRank = rank;
      current.market = place.market.name;
      current.badge = place.badge;
    }
  }
  for (const vendor of directory.vendors) {
    const pick = vendors.get(vendor.slug);
    if (!pick || pick.market) continue;
    const place = nameMatchPlace(directory.halls.get(vendor.id), directory.schedulesByMarket, now);
    if (!place) continue;
    pick.market = place.name;
    pick.badge = place.badge;
    pick.placeRank = place.placeRank;
  }
  const vendorHits = [...vendors.values()]
    .sort(
      (a, b) =>
        a.nameRank - b.nameRank ||
        a.placeRank - b.placeRank ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 4);

  type MarketPick = {
    slug: string;
    name: string;
    city: string | null;
    logoUrl: string | null;
    nameRank: number;
    placeRank: number;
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
      placeRank: 3,
      vendorSlugs: new Set(),
    });
  }
  for (const offer of matchedOffers) {
    const seen = new Set<string>();
    for (const hall of directory.halls.get(offer.hit.vendorId) ?? []) {
      if (seen.has(hall.slug)) continue;
      seen.add(hall.slug);
      const sessionRank = placeRank(
        hallSession(
          {
            days: hall.days,
            province: hall.province,
            schedules: directory.schedulesByMarket[hall.marketId] ?? [],
          },
          now,
        ),
      );
      const current = markets.get(hall.slug);
      const known = directory.markets.find((item) => item.slug === hall.slug);
      if (!current) {
        markets.set(hall.slug, {
          slug: hall.slug,
          name: hall.name,
          city: known?.city || null,
          logoUrl: known?.logo_url ?? null,
          nameRank: known
            ? Math.min(
                headerNameScore(known.name, query).rank,
                headerNameScore(known.city, query).rank,
              )
            : 3,
          placeRank: sessionRank,
          vendorSlugs: new Set([offer.hit.vendorSlug]),
        });
        continue;
      }
      current.vendorSlugs.add(offer.hit.vendorSlug);
      if (sessionRank < current.placeRank) current.placeRank = sessionRank;
      if (!current.city && known?.city) current.city = known.city;
      if (!current.logoUrl && known?.logo_url) current.logoUrl = known.logo_url;
    }
  }
  const marketHits = [...markets.values()]
    .sort(
      (a, b) =>
        a.nameRank - b.nameRank ||
        a.placeRank - b.placeRank ||
        b.vendorSlugs.size - a.vendorSlugs.size ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 4);

  const bestProductRank = productHits[0]?.rank ?? 3;
  const productsFirst =
    productHits.length > 0 &&
    guides.length > 0 &&
    guides.every((guide) => bestProductRank < guide.rank);

  return {
    guides: guides.map(({ href, name }) => ({ href, name })),
    productsFirst,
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
