import "server-only";

import {
  getListingContact,
  getVendorBySlug,
  listMarkets,
  listSchedules,
  listStalls,
  listVendors,
} from "@/lib/data/catalog";
import {
  EMPTY_PRODUCT_PHOTOS,
  listProductPhotos,
  productPhoto,
} from "@/lib/data/product-photos";
import { FIND_PAGES } from "@/data/find-pages";
import { DIRECTORY_REVALIDATE_SECONDS } from "@/lib/directory-cache";
import { FIND_AREAS, sortTagsForDisplay } from "@/lib/find-paths";
import { listingMarkSrc } from "@/lib/format";
import { toGeoMarket, type GeoMarket } from "@/lib/geo";
import { listingIsClaimed } from "@/lib/listing-claimed";
import type { ListingContactFields } from "@/lib/listing-substance";
import { reservesAtStall, visiblePriceCents } from "@/lib/product-hits";
import type { ScheduleRow } from "@/lib/schedule";
import { saleOffer, VENDOR_SALES_OPEN, type SaleOffer } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { saleCanStart } from "@/lib/web-pickup";
import { applyVendorClock, clockScheduleRow } from "@/lib/vendor-atlas-clock";
import { rankVendorMarkets } from "@/lib/vendor-markets";
import {
  matchFindPageByName,
  orderedSectionNames,
  stallCompareLabel,
} from "@/lib/vendor-atlas-match";
import {
  categoryIdsForVendor,
  categoryLabel as labelForCategory,
  vendorSummaryLine,
} from "@/lib/vendor-category";
import type {
  FloorItem,
  Market,
  MarketSchedule,
  StallPick,
  StallRef,
  Vendor,
  VendorDetail,
} from "@/types/database";

export type VendorAtlasMenuItem = {
  id: string;
  name: string;
  description: string | null;
  section: string;
  sectionOrder: number | null;
  season: string | null;
  dietary: string[];
  imageUrl: string | null;
  productCategory: string | null;
  productCategoryLabel: string | null;
  productSlug: string | null;
  compareHref: string;
  compareLabel: string;
  compareVendorsCount: number | null;
  categoryHref: string;
  priceCents: number | null;
  saleOffer: SaleOffer | null;
  pickup: boolean;
  preorder: boolean;
  delivery: boolean;
  terms: string | null;
};

export type VendorAtlasFellowStall = {
  slug: string;
  name: string;
  logoUrl: string | null;
  specialty: string;
  categoryId: string | null;
  categoryLabel: string;
  ratingAvg: number | null;
  reviewCount: number;
  stall: string | null;
};

export type VendorAtlasMarket = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  setup: "Indoor" | "Outdoor" | null;
  neighbourhood: string;
  address: string;
  city: string;
  province: string;
  lat: number | null;
  lng: number | null;
  stall: string | null;
  ratingAvg: number | null;
  reviewCount: number;
  days: number[];
  hours: Array<{ day: string; hours: string }>;
  openNow: boolean;
  inSeason: boolean;
  nextOpen: string;
  fellowVendors: VendorAtlasFellowStall[];
};

export type VendorAtlasPeer = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number;
  badge: "Selling now" | "Later today" | "Selling this weekend" | "On the schedule";
  primaryCategoryId: string | null;
  primaryCategoryLabel: string | null;
  photoUrl: string | null;
  photoAlt: string | null;
  sharedMarketName: string | null;
  sharedMarketSlug: string | null;
  items: Array<{ name: string; priceCents: number | null; href: string }>;
  markets: Array<{
    name: string;
    slug: string;
    hours: Array<{ day: string; hours: string }>;
  }>;
};

export type VendorAtlasCategoryGuide = {
  id: string;
  label: string;
  href: string;
  photoUrl: string | null;
  photoAlt: string | null;
  itemCountOnMenu: number;
  findPages: Array<{
    term: string;
    slug: string;
    href: string;
    vendorsCount: number;
  }>;
};

export type VendorAtlasClockHall = { province: string; schedules: ScheduleRow[] };

/** Schedules the browser needs to keep hours and badges current on a cached stall page. */
export type VendorAtlasClock = {
  renderedAt: number;
  halls: Record<string, VendorAtlasClockHall>;
  peerHalls: Record<string, VendorAtlasClockHall>;
  peerStalls: Record<string, Array<{ marketId: string; days: number[] }>>;
};

export type VendorAtlasData = {
  nowMs: number;
  todayWeekday: number;
  clock: VendorAtlasClock;
  vendor: {
    id: string;
    slug: string;
    name: string;
    about: string | null;
    summaryLine: string;
    logoUrl: string | null;
    ratingAvg: number | null;
    reviewCount: number;
    tags: string[];
    claimed: boolean;
    badge: "Selling now" | "Later today" | "Selling this weekend" | "On the schedule";
    openNow: boolean;
    sellingToday: boolean;
    nextSessionSummary: string | null;
    primaryCategoryId: string | null;
    primaryCategoryLabel: string | null;
    secondaryCategoryLabel: string | null;
    bannerPhoto: { url: string; alt: string } | null;
    contact: {
      phone: string | null;
      email: string | null;
      website: string | null;
      instagram: string | null;
      tiktok: string | null;
      facebook: string | null;
    };
  };
  menus: VendorAtlasMenuItem[];
  menuSections: string[];
  dietaryOptions: string[];
  categoryGuides: VendorAtlasCategoryGuide[];
  markets: VendorAtlasMarket[];
  similarVendors: VendorAtlasPeer[];
  feed: FloorItem[];
  geoMarkets: GeoMarket[];
  gateStalls: StallPick[];
};

function inferNeighbourhood(market: Pick<Market, "slug" | "city">): string {
  for (const area of FIND_AREAS) {
    if (area.slugs.includes(market.slug)) return area.label;
  }
  return market.city || "Toronto";
}

type SharedVendorAtlasContext = {
  expires: number;
  vendorById: Map<string, Vendor>;
  stallsByMarketId: Map<string, StallRef[]>;
  stallsByVendorId: Map<string, StallRef[]>;
  marketsById: Map<string, Market>;
  schedulesByMarketId: Map<string, MarketSchedule[]>;
  photos: typeof EMPTY_PRODUCT_PHOTOS;
};

let sharedContextMemory: SharedVendorAtlasContext | null = null;
let sharedContextTask: Promise<SharedVendorAtlasContext> | null = null;

function fallbackSharedContext(): SharedVendorAtlasContext {
  return {
    expires: 0,
    vendorById: new Map(),
    stallsByMarketId: new Map(),
    stallsByVendorId: new Map(),
    marketsById: new Map(),
    schedulesByMarketId: new Map(),
    photos: EMPTY_PRODUCT_PHOTOS,
  };
}

/**
 * Directory rows the stall page already needs.
 * The homepage atlas and a full menu-table scan do not belong on this path:
 * they ran until the function was killed, so the page was never cached.
 */
async function loadSharedVendorAtlasContext(): Promise<SharedVendorAtlasContext> {
  const [allVendors, allStalls, markets, schedules, photos] = await Promise.all([
    listVendors(),
    listStalls(),
    listMarkets(),
    listSchedules(),
    listProductPhotos().catch(() => EMPTY_PRODUCT_PHOTOS),
  ]);

  const vendorById = new Map(allVendors.map((vendor) => [vendor.id, vendor]));
  const stallsByMarketId = new Map<string, StallRef[]>();
  const stallsByVendorId = new Map<string, StallRef[]>();
  for (const stall of allStalls) {
    const atMarket = stallsByMarketId.get(stall.market_id) ?? [];
    atMarket.push(stall);
    stallsByMarketId.set(stall.market_id, atMarket);
    const forVendor = stallsByVendorId.get(stall.id) ?? [];
    forVendor.push(stall);
    stallsByVendorId.set(stall.id, forVendor);
  }
  const schedulesByMarketId = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = schedulesByMarketId.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarketId.set(row.market_id, list);
  }

  return {
    expires: Date.now() + DIRECTORY_REVALIDATE_SECONDS * 1000,
    vendorById,
    stallsByMarketId,
    stallsByVendorId,
    marketsById: new Map(markets.map((market) => [market.id, market])),
    schedulesByMarketId,
    photos,
  };
}

async function getSharedVendorAtlasContext(): Promise<SharedVendorAtlasContext> {
  if (sharedContextMemory && sharedContextMemory.expires > Date.now()) {
    return sharedContextMemory;
  }
  if (!sharedContextTask) {
    sharedContextTask = loadSharedVendorAtlasContext()
      .then((ctx) => {
        sharedContextMemory = ctx;
        return ctx;
      })
      .catch(() => fallbackSharedContext())
      .finally(() => {
        sharedContextTask = null;
      });
  }
  return sharedContextTask;
}

export async function buildVendorAtlasData({
  vendor: resolvedVendor,
  contact,
  claimed,
  nowMs,
}: {
  vendor: VendorDetail;
  contact: ListingContactFields;
  claimed: boolean;
  nowMs: number;
}): Promise<VendorAtlasData> {
  const ctx = await getSharedVendorAtlasContext();

  const {
    vendorById,
    stallsByMarketId,
    stallsByVendorId,
    marketsById,
    schedulesByMarketId,
    photos,
  } = ctx;
  const now = new Date(nowMs);

  // Tags name a category only when the map has one. Nothing else fills the gap.
  const tagCategories = categoryIdsForVendor(resolvedVendor.name, resolvedVendor.tags);

  const liveSalesEnabled = VENDOR_SALES_OPEN && stripeChargesConfigured();

  // Enrich menu items with category, find-page comparison links, and live selling state
  const menus: VendorAtlasMenuItem[] = resolvedVendor.menus.map((item) => {
    const rawCategory = item.product_category ?? null;
    const rawSlug = item.product_slug ?? null;
    const matchedFindPage = matchFindPageByName(item.name, rawSlug);
    const shortName = item.name.split("(")[0]?.trim() || item.name;

    const productCategory = rawCategory ?? matchedFindPage?.category ?? null;
    const productCategoryLabel = productCategory ? labelForCategory(productCategory) : null;

    const productSlug = rawSlug ?? matchedFindPage?.matchSlugs[0] ?? null;
    const compareHref = matchedFindPage
      ? `/find/${matchedFindPage.slug}`
      : productCategory
        ? `/products?aisle=${encodeURIComponent(productCategory)}&q=${encodeURIComponent(shortName)}`
        : `/products?q=${encodeURIComponent(shortName)}`;
    const compareLabel = matchedFindPage
      ? stallCompareLabel(matchedFindPage.vendors, matchedFindPage.term)
      : productCategoryLabel
        ? `Compare in ${productCategoryLabel.toLowerCase()}`
        : `Find ${shortName}`;
    const compareVendorsCount = matchedFindPage?.vendors ?? null;

    const priceCents = visiblePriceCents(rawCategory, item.price_cents, item.contains_alcohol === true);
    const pickup = Boolean(item.offer_pickup);
    const preorder = Boolean(item.offer_preorder);
    const containsAlcohol = item.contains_alcohol === true;
    const offer = saleOffer({
      id: item.id,
      vendorSlug: resolvedVendor.slug,
      canBuy: item.can_buy === true,
      category: rawCategory,
      containsAlcohol,
      priceCents: item.price_cents,
      cardSalesOpen: liveSalesEnabled,
      canStart: saleCanStart({
        pickup,
        preorder,
        reserve: reservesAtStall(rawCategory, containsAlcohol),
        now,
        markets: resolvedVendor.markets,
      }),
    });
    const delivery = false;

    const namedSection = item.menu_section?.trim() || null;
    const section = namedSection || productCategoryLabel || "Menu";
    const sectionOrder = namedSection
      ? typeof item.menu_section_order === "number"
        ? item.menu_section_order
        : null
      : null;

    return {
      id: item.id,
      name: item.name,
      description: item.description ?? null,
      section,
      sectionOrder,
      season: item.season ?? null,
      dietary: item.dietary ?? [],
      imageUrl: item.image_url ?? null,
      productCategory,
      productCategoryLabel,
      productSlug,
      compareHref,
      compareLabel,
      compareVendorsCount,
      categoryHref: productCategory
        ? `/products?aisle=${encodeURIComponent(productCategory)}`
        : compareHref,
      priceCents,
      saleOffer: offer,
      pickup,
      preorder,
      delivery,
      terms: item.offer_terms ?? null,
    };
  });

  const menuSections = orderedSectionNames(
    menus.map((item) => ({ name: item.section, order: item.sectionOrder })),
  );

  const dietaryOptions = [
    ...new Set(menus.flatMap((item) => item.dietary.map((d) => d.trim())).filter(Boolean)),
  ];

  // Menu rows first. Tags fill in only when no row named a category.
  const categoryCounts = new Map<string, number>();
  for (const item of menus) {
    if (!item.productCategory) continue;
    categoryCounts.set(
      item.productCategory,
      (categoryCounts.get(item.productCategory) ?? 0) + 1,
    );
  }
  if (categoryCounts.size === 0) {
    for (const cat of tagCategories.slice(0, 3)) {
      categoryCounts.set(cat, 0);
    }
  }

  const sortedCategoryEntries = [...categoryCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const primaryCategoryId = sortedCategoryEntries[0]?.[0] ?? null;
  const primaryCategoryLabel = primaryCategoryId ? labelForCategory(primaryCategoryId) : null;

  const secondaryEntry = sortedCategoryEntries.find(([id]) => id !== primaryCategoryId);
  const secondaryCategoryLabel = secondaryEntry ? labelForCategory(secondaryEntry[0]) : null;

  const orderedCategoryEntries = [
    ...sortedCategoryEntries.filter(([id]) => id === primaryCategoryId),
    ...sortedCategoryEntries.filter(([id]) => id !== primaryCategoryId),
  ];

  const firstProductSlug = primaryCategoryId
    ? (menus.find((m) => m.productCategory === primaryCategoryId && m.productSlug)?.productSlug ??
      menus.find((m) => m.productSlug)?.productSlug ??
      FIND_PAGES.find((p) => p.category === primaryCategoryId && p.vendors > 0)?.slug ??
      null)
    : null;
  const bannerPhotoObj =
    primaryCategoryId == null
      ? null
      : firstProductSlug
        ? productPhoto(photos, firstProductSlug, primaryCategoryId)
        : (photos.aisle[primaryCategoryId] ?? null);

  const categoryGuides: VendorAtlasCategoryGuide[] = orderedCategoryEntries.map(
    ([categoryId, count]) => {
      const label = labelForCategory(categoryId);
      const matchingPages = FIND_PAGES.filter(
        (p) => p.category === categoryId && p.vendors > 0,
      ).slice(0, 6);
      const catPhoto =
        photos.aisle[categoryId] ??
        (matchingPages[0] ? productPhoto(photos, matchingPages[0].slug, categoryId) : null);

      return {
        id: categoryId,
        label,
        href: `/products?aisle=${encodeURIComponent(categoryId)}`,
        photoUrl: catPhoto?.url ?? null,
        photoAlt: catPhoto?.alt ?? label,
        itemCountOnMenu: count,
        findPages: matchingPages.map((p) => ({
          term: p.term.replace(/^General\s+/i, ""),
          slug: p.slug,
          href: `/find/${p.slug}`,
          vendorsCount: p.vendors,
        })),
      };
    },
  );

  // Ranked at render time. The browser refreshes hours and open state, not the order.
  const rankedMarkets = rankVendorMarkets(resolvedVendor.markets, now);
  const halls: VendorAtlasClock["halls"] = {};
  for (const market of resolvedVendor.markets) {
    halls[market.id] = {
      province: market.province,
      schedules: market.schedules.map(clockScheduleRow),
    };
  }
  const markets: VendorAtlasMarket[] = rankedMarkets.map((market) => {
    const rawFellows = (stallsByMarketId.get(market.id) ?? []).filter(
      (st) => st.id !== resolvedVendor.id,
    );
    const fellowVendors: VendorAtlasFellowStall[] = rawFellows
      .map((st) => {
        const v = vendorById.get(st.id);
        const catId = categoryIdsForVendor(st.name, v?.tags)[0] ?? null;
        const categoryLabel = catId ? labelForCategory(catId) : "";
        const specialty = categoryLabel;
        return {
          slug: st.slug,
          name: st.name,
          logoUrl: listingMarkSrc(v?.logo_url),
          specialty,
          categoryId: catId,
          categoryLabel,
          ratingAvg: v?.rating_avg ?? null,
          reviewCount: v?.review_count ?? 0,
          stall: st.stall,
        };
      })
      .sort(
        (a, b) =>
          Number(Boolean(b.logoUrl)) - Number(Boolean(a.logoUrl)) ||
          (b.reviewCount ?? 0) - (a.reviewCount ?? 0) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 6);

    const tags = (market.tags ?? []).map((tag) => tag.toLowerCase());
    return {
      id: market.id,
      slug: market.slug,
      name: market.name,
      logoUrl: listingMarkSrc(market.logo_url),
      setup: tags.includes("indoor") ? "Indoor" : tags.includes("outdoor") ? "Outdoor" : null,
      neighbourhood: inferNeighbourhood(market),
      address: market.address,
      city: market.city,
      province: market.province,
      lat: market.lat,
      lng: market.lng,
      stall: market.stall,
      ratingAvg: market.rating_avg ?? null,
      reviewCount: market.review_count ?? 0,
      days: market.days,
      hours: [],
      openNow: false,
      inSeason: false,
      nextOpen: "",
      fellowVendors,
    };
  });

  // Similar stalls in the same product category
  const vendorMarketSlugSet = new Set(markets.map((m) => m.slug));

  const peerPhoto = primaryCategoryId ? (photos.aisle[primaryCategoryId] ?? null) : null;
  const peerLabel = primaryCategoryLabel;
  const rankedPeers =
    primaryCategoryId == null
      ? []
      : [...vendorById.values()].flatMap((vendor) => {
      if (vendor.slug === resolvedVendor.slug) return [];
      if (categoryIdsForVendor(vendor.name, vendor.tags)[0] !== primaryCategoryId) return [];
      const stalls = stallsByVendorId.get(vendor.id);
      if (!stalls?.length) return [];
      const shared = stalls.find((stall) => {
        const market = marketsById.get(stall.market_id);
        return market ? vendorMarketSlugSet.has(market.slug) : false;
      });
      return [{ vendor, stalls, shared: Boolean(shared) }];
    })
    .sort(
      (a, b) =>
        Number(b.shared) - Number(a.shared) ||
        (b.vendor.review_count ?? 0) - (a.vendor.review_count ?? 0) ||
        a.vendor.name.localeCompare(b.vendor.name, "en-CA"),
    )
    .slice(0, 6);
  const peerHalls: VendorAtlasClock["peerHalls"] = {};
  const peerStalls: VendorAtlasClock["peerStalls"] = {};
  const similarVendors: VendorAtlasPeer[] = rankedPeers.map(({ vendor, stalls }) => {
    const sharedStall = stalls.find((stall) => {
      const market = marketsById.get(stall.market_id);
      return market ? vendorMarketSlugSet.has(market.slug) : false;
    });
    const sharedMarket = sharedStall ? marketsById.get(sharedStall.market_id) : undefined;
    const knownStalls = stalls.filter((stall) => marketsById.has(stall.market_id));
    for (const stall of knownStalls) {
      const market = marketsById.get(stall.market_id)!;
      peerHalls[market.id] ??= {
        province: market.province,
        schedules: (schedulesByMarketId.get(market.id) ?? []).map(clockScheduleRow),
      };
    }
    peerStalls[vendor.id] = knownStalls.map((stall) => ({
      marketId: stall.market_id,
      days: stall.days,
    }));
    const peerMarkets = knownStalls.map((stall) => {
      const market = marketsById.get(stall.market_id)!;
      return { name: market.name, slug: market.slug, hours: [] };
    });
    return {
      id: vendor.id,
      slug: vendor.slug,
      name: vendor.name,
      logoUrl: listingMarkSrc(vendor.logo_url),
      ratingAvg: vendor.rating_avg ?? null,
      reviewCount: vendor.review_count ?? 0,
      badge: "On the schedule",
      primaryCategoryId,
      primaryCategoryLabel: peerLabel ?? "",
      photoUrl: peerPhoto?.url ?? null,
      photoAlt: peerPhoto?.alt ?? peerLabel ?? "",
      sharedMarketName: sharedMarket?.name ?? null,
      sharedMarketSlug: sharedMarket?.slug ?? null,
      items: [],
      markets: peerMarkets.slice(0, 2),
    };
  });

  const summaryLine = vendorSummaryLine({
    name: resolvedVendor.name,
    about: resolvedVendor.about,
    categoryLabel: primaryCategoryLabel,
    marketNames: markets.map((market) => market.name),
  });

  return applyVendorClock({
    nowMs,
    todayWeekday: 0,
    clock: { renderedAt: nowMs, halls, peerHalls, peerStalls },
    vendor: {
      id: resolvedVendor.id,
      slug: resolvedVendor.slug,
      name: resolvedVendor.name,
      about: resolvedVendor.about,
      summaryLine,
      logoUrl: listingMarkSrc(resolvedVendor.logo_url),
      ratingAvg: resolvedVendor.rating_avg ?? null,
      reviewCount: resolvedVendor.review_count ?? 0,
      tags: sortTagsForDisplay(resolvedVendor.tags),
      claimed,
      badge: "On the schedule",
      openNow: false,
      sellingToday: false,
      nextSessionSummary: null,
      primaryCategoryId,
      primaryCategoryLabel,
      secondaryCategoryLabel,
      bannerPhoto: bannerPhotoObj
        ? { url: bannerPhotoObj.url, alt: bannerPhotoObj.alt }
        : null,
      contact: {
        phone: contact.phone,
        email: contact.email,
        website: resolvedVendor.website,
        instagram: resolvedVendor.instagram,
        tiktok: resolvedVendor.tiktok,
        facebook: resolvedVendor.facebook,
      },
    },
    menus,
    menuSections,
    dietaryOptions,
    categoryGuides,
    markets,
    similarVendors,
    feed: resolvedVendor.feed,
    geoMarkets: resolvedVendor.markets.map(toGeoMarket),
    gateStalls: resolvedVendor.markets.map((market) => ({
      id: resolvedVendor.id,
      name: resolvedVendor.name,
      slug: resolvedVendor.slug,
      market_id: market.id,
      stall: market.stall,
    })),
  }, now);
}

export async function loadVendorAtlasData(slug: string, nowMs = Date.now()): Promise<VendorAtlasData | null> {
  const [vendor, contact] = await Promise.all([
    getVendorBySlug(slug),
    getListingContact("vendor", slug),
  ]);
  if (!vendor) return null;
  const claimed = await listingIsClaimed("vendor", vendor.id).catch(() => false);
  return buildVendorAtlasData({ vendor, contact, claimed, nowMs });
}
