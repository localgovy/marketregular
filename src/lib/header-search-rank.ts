import { FIND_PAGES } from "@/data/find-pages";
import { namedMenuSales } from "@/lib/data/sale-offers";
import {
  foldHeaderName,
  headerNameScore,
  headerWords,
  HEADER_STOPWORDS,
} from "@/lib/header-match";
import { hallSession } from "@/lib/product-visit";
import { visiblePriceCents } from "@/lib/product-hits";
import { menuSaleLookupKey, saleOffer } from "@/lib/selling";
import type { MarketSchedule, VendorHall } from "@/types/database";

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
  saleOffer?: {
    href: string;
    label: "Buy" | "Reserve";
  } | null;
};

export type HeaderSearchSuggestions = {
  guides: HeaderSearchGuide[];
  products: HeaderSearchHit[];
  vendors: HeaderSearchHit[];
  markets: HeaderSearchHit[];
  /** Firm menu hits outrank a weaker guide, so they render first. */
  productsFirst: boolean;
};

export type HeaderMenuRow = {
  item_name: string;
  price_cents: number | null;
  product_slug: string | null;
  product_category: string | null;
  contains_alcohol: boolean;
  vendor_name: string;
  vendor_slug: string;
  vendor_id: string;
  logo_url: string | null;
  /** Set when the menu lookup already chose the buyable line. */
  menuId: string | null;
  canBuy: boolean;
  salePriceCents: number | null;
  saleCategory: string | null;
  saleContainsAlcohol: boolean;
};

export type HeaderDirectory = {
  vendors: Array<{ id: string; slug: string; name: string; logo_url: string | null }>;
  markets: Array<{
    id: string;
    slug: string;
    name: string;
    city: string;
    province: string;
    logo_url: string | null;
  }>;
  halls: Map<string, VendorHall[]>;
  schedulesByMarket: Record<string, MarketSchedule[]>;
};

export function emptyHeaderSearch(): HeaderSearchSuggestions {
  return { guides: [], products: [], vendors: [], markets: [], productsFirst: false };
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
  listPriceCents: number | null;
  openToday: boolean;
  reviewCount: number;
  menuId: string | null;
  canBuy: boolean;
  salePriceCents: number | null;
  saleCategory: string | null;
  saleContainsAlcohol: boolean;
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
  let later: { name: string; slug: string; city: string; badge: string; placeRank: number } | null = null;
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
      return { name: hall.name, slug: hall.slug, city: hall.city, badge: "Open now", placeRank: 0 };
    }
    if (session === "later" && !later) {
      later = { name: hall.name, slug: hall.slug, city: hall.city, badge: "Later today", placeRank: 1 };
    }
  }
  return later;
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
    listPriceCents: row.price_cents,
    openToday: session != null,
    reviewCount: 0,
    menuId: row.menuId,
    canBuy: row.canBuy,
    salePriceCents: row.salePriceCents,
    saleCategory: row.saleCategory,
    saleContainsAlcohol: row.saleContainsAlcohol,
    markets:
      place && session
        ? [{ name: place.name, slug: place.slug, city: null, session }]
        : [],
  };
}

function embeddedSale(hit: HeaderOfferHit, cardSalesOpen: boolean) {
  if (!hit.menuId) return null;
  const listPrice = hit.salePriceCents;
  const offer = saleOffer({
    id: hit.menuId,
    vendorSlug: hit.vendorSlug,
    canBuy: hit.canBuy,
    category: hit.saleCategory,
    containsAlcohol: hit.saleContainsAlcohol,
    priceCents: listPrice,
    cardSalesOpen,
  });
  return {
    priceCents: visiblePriceCents(hit.saleCategory, listPrice, hit.saleContainsAlcohol),
    offer,
  };
}

/**
 * Same ranking the header used when it read the full directory.
 * `now` is the caller's clock, so a cached hall list still badges open and later correctly.
 * A menu row without `menuId` still resolves Buy and Reserve through the sale lookup.
 */
export async function rankHeaderSearch(input: {
  query: string;
  directory: HeaderDirectory;
  menuRows: HeaderMenuRow[];
  now: Date;
  cardSalesOpen: boolean;
}): Promise<HeaderSearchSuggestions> {
  const { query, directory, menuRows, now, cardSalesOpen } = input;
  if (query.length < 2) return emptyHeaderSearch();
  if (headerWords(query).every((word) => HEADER_STOPWORDS.has(word))) return emptyHeaderSearch();
  const guides = headerGuides(query);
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
  const namedHalls: Array<{
    slug: string;
    name: string;
    city: string;
    placeRank: number;
    vendorSlug: string;
  }> = [];
  for (const vendor of directory.vendors) {
    const pick = vendors.get(vendor.slug);
    if (!pick || pick.market) continue;
    const place = nameMatchPlace(directory.halls.get(vendor.id), directory.schedulesByMarket, now);
    if (!place) continue;
    pick.market = place.name;
    pick.badge = place.badge;
    pick.placeRank = place.placeRank;
    namedHalls.push({
      slug: place.slug,
      name: place.name,
      city: place.city,
      placeRank: place.placeRank,
      vendorSlug: vendor.slug,
    });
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
      const city = hall.city || known?.city || null;
      if (!current) {
        markets.set(hall.slug, {
          slug: hall.slug,
          name: hall.name,
          city,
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
      if (!current.city && city) current.city = city;
      if (!current.logoUrl && known?.logo_url) current.logoUrl = known.logo_url;
    }
  }
  for (const hall of namedHalls) {
    const known = directory.markets.find((item) => item.slug === hall.slug);
    const nameRank = known
      ? Math.min(headerNameScore(known.name, query).rank, headerNameScore(known.city, query).rank)
      : 3;
    const current = markets.get(hall.slug);
    if (!current) {
      markets.set(hall.slug, {
        slug: hall.slug,
        name: hall.name,
        city: hall.city || known?.city || null,
        logoUrl: known?.logo_url ?? null,
        nameRank,
        placeRank: hall.placeRank,
        vendorSlugs: new Set([hall.vendorSlug]),
      });
      continue;
    }
    current.vendorSlugs.add(hall.vendorSlug);
    if (hall.placeRank < current.placeRank) current.placeRank = hall.placeRank;
    if (nameRank < current.nameRank) current.nameRank = nameRank;
    if (!current.city && (hall.city || known?.city)) current.city = hall.city || known?.city || null;
    if (!current.logoUrl && known?.logo_url) current.logoUrl = known.logo_url;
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
  const productSales = productHits.some(({ hit }) => !hit.menuId)
    ? await namedMenuSales(
        productHits.flatMap(({ hit }) =>
          hit.menuId
            ? []
            : [
                {
                  vendorId: hit.vendorId,
                  vendorSlug: hit.vendorSlug,
                  name: hit.itemName,
                  priceCents: hit.listPriceCents,
                  visibleCents: hit.priceCents,
                },
              ],
        ),
      )
    : null;

  return {
    guides: guides.map(({ href, name }) => ({ href, name })),
    productsFirst,
    products: productHits.map(({ hit }) => {
      const place = offerPlace(hit);
      const embedded = embeddedSale(hit, cardSalesOpen);
      const named = productSales?.get(menuSaleLookupKey(hit.vendorSlug, hit.itemName, hit.listPriceCents));
      const priced = embedded ?? named;
      return {
        href: `/vendors/${hit.vendorSlug}`,
        name: hit.itemName,
        detail: joinDetail([hit.vendorName, place.market?.name, place.badge]),
        logoUrl: hit.logoUrl,
        priceCents: priced ? priced.priceCents : hit.priceCents,
        saleOffer: priced?.offer ?? null,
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
