import "server-only";

import { cache } from "react";
import { buildRosterMenus, isProductionBuild } from "@/lib/data/build-snapshot";
import { cachedMenusForVendors, getListingContact, getMarketBySlug } from "@/lib/data/catalog";
import { FIND_AREAS, sortTagsForDisplay } from "@/lib/find-paths";
import { toGeoMarket, type GeoMarket } from "@/lib/geo";
import { WEEKDAYS } from "@/lib/constants";
import { listingIsClaimed } from "@/lib/listing-claimed";
import { directionsHref } from "@/lib/listing-copy";
import { openMarketApplyHref } from "@/lib/open-market-apply";
import {
  listingNote,
  seasonPlace,
  siblingLead,
  siblingSlugs,
} from "@/lib/listing-siblings";
import type { MapMarket } from "@/lib/directory-page";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import { menuCategoryLabel } from "@/lib/product-categories";
import { reservesAtStall, visiblePriceCents } from "@/lib/product-hits";
import { type SaleClockInput } from "@/lib/sale-windows";
import { saleOffer, VENDOR_SALES_OPEN, type SaleOffer } from "@/lib/selling";
import { lineCanStart, saleWindows } from "@/lib/web-pickup";
import { stripeChargesConfigured } from "@/lib/stripe";
import { serverNowMs } from "@/lib/clock";
import { formatSeasonRange, orderWeekdays } from "@/lib/schedule";
import { formatStallPlace, stallPlaceWord } from "@/lib/stall-place";
import { createServiceClient } from "@/lib/supabase/admin";
import { rankMarketProducts } from "@/lib/rank-market-products";
import type { MarketDateOverride } from "@/lib/pickup-dates";
import { categoryIdsForVendor } from "@/lib/vendor-category";
import { publishesVendorRoster } from "@/lib/vendor-roster";
import type { SeasonPlace } from "@/components/market-seasons";
import type { FloorItem, MarketSchedule, MenuItem } from "@/types/database";

const FEATURED_ITEMS = 3;

export const MARKET_PROFILE_SAMPLES = [
  { slug: "st-lawrence-market", label: "St. Lawrence Market" },
  { slug: "evergreen-brick-works-saturday-farmers-market", label: "Evergreen Brick Works" },
  { slug: "the-stops-farmers-market", label: "The Stop's Farmers' Market" },
] as const;

export const DEFAULT_MARKET_PROFILE_SLUG = MARKET_PROFILE_SAMPLES[0].slug;

export type MarketProfileMenuItem = {
  id: string;
  name: string;
  priceCents: number | null;
  imageUrl: string | null;
  category: string | null;
  categoryLabel: string | null;
  saleOffer: SaleOffer | null;
  canBuy?: boolean;
  containsAlcohol?: boolean;
  cursor?: string | null;
  /** Set only when this line can be bought, so the clock can refresh the button. */
  saleInput?: SaleClockInput;
};

export type MarketProfileVendor = {
  id: string;
  slug: string;
  name: string;
  about: string | null;
  logoUrl: string | null;
  tags: string[];
  stall: string | null;
  placeLabel: string | null;
  placeCode: string | null;
  days: number[];
  dayLabel: string;
  marketCount: number;
  ratingAvg: number | null;
  reviewCount: number;
  categoryId: string | null;
  /** First three lines, in menu order. */
  items: MarketProfileMenuItem[];
  /** Every published line, so a search can show the item that matched. */
  menu: MarketProfileMenuItem[];
  /** Every published item name, so search can find one that is not on the card. */
  itemSearch: string;
};

export type MarketProfileCategory = {
  tag: string;
  label: string;
  count: number;
};

export type MarketProfileSibling = {
  slug: string;
  name: string;
};

export type MarketProfilePreview = {
  market: {
    id: string;
    slug: string;
    name: string;
    about: string | null;
    address: string;
    city: string;
    province: string;
    postalCode: string | null;
    lat: number | null;
    lng: number | null;
    website: string | null;
    instagram: string | null;
    tiktok: string | null;
    facebook: string | null;
    logoUrl: string | null;
    tags: string[];
    ratingAvg: number | null;
    reviewCount: number;
    geofenceRadiusM: number;
  };
  placeLine: string;
  neighbourhood: string | null;
  setupLabel: string | null;
  emblemSetup: "Indoor" | "Outdoor" | null;
  publishesRoster: boolean;
  vendorCount: number;
  dayCount: number;
  weekdays: number[];
  seasonSummary: string | null;
  schedules: MarketSchedule[];
  directions: string | null;
  /** Open vendor call, https only. Null when the market has no apply link. */
  applyHref: string | null;
  contact: { phone: string | null; email: string | null };
  taken: boolean;
  siblingNote: string | null;
  siblingLead: string | null;
  otherFloors: MarketProfileSibling[];
  showSeasons: boolean;
  seasonPlaces: SeasonPlace[];
  mapMarkets: MapMarket[];
  vendors: MarketProfileVendor[];
  /** First 24 products for the static page. Later pages load from list_market_products. */
  products: Array<MarketProfileMenuItem & { vendorSlug: string; vendorName: string; vendorId: string }>;
  productCount: number;
  overrides: MarketDateOverride[];
  categories: MarketProfileCategory[];
  feed: FloorItem[];
  geo: GeoMarket;
  nowMs: number;
};

async function loadMarketOverrides(marketId: string): Promise<MarketDateOverride[]> {
  const db = createServiceClient();
  if (!db) {
    if (isProductionBuild()) throw new Error("special hours could not be read");
    return [];
  }
  const { data, error } = await db
    .from("market_date_overrides")
    .select("on_date, closed, opens_at, closes_at")
    .eq("market_id", marketId);
  if (error) {
    const missing = /market_date_overrides|schema cache|does not exist/i.test(error.message ?? "");
    if (isProductionBuild() && !missing) throw new Error("special hours could not be read");
    return [];
  }
  return (data ?? []).flatMap((row) => {
    if (typeof row.on_date !== "string") return [];
    return [{
      date: row.on_date,
      closed: row.closed === true,
      opensAt: typeof row.opens_at === "string" ? row.opens_at : null,
      closesAt: typeof row.closes_at === "string" ? row.closes_at : null,
    }];
  });
}

async function menusForRoster(ids: string[]): Promise<MenuItem[]> {
  if (!ids.length) return [];
  if (isProductionBuild()) {
    const baked = buildRosterMenus(ids);
    if (baked) return baked;
  }
  if (!createServiceClient()) {
    const { menusFor } = await import("@/data/directory");
    return ids.flatMap((id) => menusFor(id));
  }
  return cachedMenusForVendors(ids);
}

function menuLines(
  items: MenuItem[],
  vendorSlug: string,
  cardSalesOpen: boolean,
  roster: { days: number[]; schedules: MarketSchedule[] },
  now: Date,
): MarketProfileMenuItem[] {
  const windows = items.some((item) => item.can_buy === true) ? saleWindows(now, [roster]) : null;
  return [...items]
    .filter((item) => item.name?.trim())
    .sort((a, b) => {
      const orderA = typeof a.menu_section_order === "number" ? a.menu_section_order : 999;
      const orderB = typeof b.menu_section_order === "number" ? b.menu_section_order : 999;
      return orderA - orderB || a.name.localeCompare(b.name);
    })
    .map((item) => {
      const category = item.product_category ?? null;
      const containsAlcohol = item.contains_alcohol === true;
      return {
        id: item.id,
        name: item.name.trim(),
        priceCents: visiblePriceCents(category, item.price_cents, containsAlcohol),
        imageUrl: menuItemPhotoUrl(item.image_url, item.id),
        category,
        categoryLabel: category ? menuCategoryLabel(category) : null,
        saleOffer: saleOffer({
          id: item.id,
          vendorSlug,
          canBuy: item.can_buy === true,
          category,
          containsAlcohol,
          priceCents: item.price_cents,
          cardSalesOpen,
          canStart: item.can_buy === true && windows
            ? lineCanStart({
                pickup: item.offer_pickup === true,
                preorder: item.offer_preorder === true,
                reserve: reservesAtStall(category, containsAlcohol),
                windows,
              })
            : undefined,
        }),
        ...(item.can_buy === true
          ? {
              saleInput: {
                category,
                containsAlcohol,
                priceCents: item.price_cents,
                cardSalesOpen,
                pickup: item.offer_pickup === true,
                preorder: item.offer_preorder === true,
              },
            }
          : {}),
      };
    });
}

const MONTH_DAY = /^\d{2}-\d{2}$/;

/** One span for the hours header. Each row still keeps its own dates. */
function seasonSummary(schedules: MarketSchedule[]) {
  const spans = schedules.flatMap((row) => {
    const start = row.season_start && MONTH_DAY.test(row.season_start) ? row.season_start : null;
    const end = row.season_end && MONTH_DAY.test(row.season_end) ? row.season_end : null;
    if (!start && !end) return [];
    return [{ start, end }];
  });
  if (!spans.length) return null;
  const labels = new Set(spans.map((span) => formatSeasonRange(span.start, span.end)));
  if (labels.size === 1) return [...labels][0] ?? null;
  if (spans.some((span) => span.start && span.end && span.start > span.end)) return null;
  const starts = spans.flatMap((span) => (span.start ?? span.end ? [span.start ?? span.end] : []));
  const ends = spans.flatMap((span) => (span.end ?? span.start ? [span.end ?? span.start] : []));
  const min = [...starts].sort()[0];
  const max = [...ends].sort().at(-1);
  if (!min || !max) return null;
  return formatSeasonRange(min, max);
}

function setupFromTags(tags: string[]): {
  label: string | null;
  emblem: "Indoor" | "Outdoor" | null;
} {
  const indoor = tags.includes("indoor");
  const outdoor = tags.includes("outdoor");
  if (indoor && outdoor) return { label: "Indoor and outdoor", emblem: null };
  if (indoor) return { label: "Indoor", emblem: "Indoor" };
  if (outdoor) return { label: "Outdoor", emblem: "Outdoor" };
  return { label: null, emblem: null };
}

export const loadMarketProfilePreview = cache(async function loadMarketProfilePreview(
  slug: string,
): Promise<MarketProfilePreview | null> {
  const market = await getMarketBySlug(slug);
  if (!market) return null;

  const nowMs = serverNowMs();
  const siblingMarkets = (
    await Promise.all(siblingSlugs(market.slug).map((item) => getMarketBySlug(item)))
  ).filter((item) => item != null);

  const seasonPlaces: SeasonPlace[] = [market, ...siblingMarkets].flatMap((item) => {
    const place = seasonPlace(item.slug);
    if (!place) return [];
    return [
      {
        label: place.label,
        place: place.place,
        name: item.name,
        address: item.address,
        city: item.city,
        province: item.province,
        postalCode: item.postal_code,
        lat: item.lat,
        lng: item.lng,
        schedules: item.schedules,
      },
    ];
  });
  const showSeasons = seasonPlaces.length > 1;
  const otherFloors = siblingMarkets
    .filter((item) => !seasonPlace(item.slug))
    .map((item) => ({ slug: item.slug, name: item.name }));

  const [contact, taken, menus, applyHref, overrides] = await Promise.all([
    getListingContact("market", market.slug),
    listingIsClaimed("market", market.id),
    menusForRoster(market.vendors.map((vendor) => vendor.id)),
    openMarketApplyHref(market.id),
    loadMarketOverrides(market.id),
  ]);

  const menusByVendor = new Map<string, MenuItem[]>();
  for (const item of menus) {
    const list = menusByVendor.get(item.vendor_id) ?? [];
    list.push(item);
    menusByVendor.set(item.vendor_id, list);
  }

  const placeWord = stallPlaceWord(market.name);
  const cardSalesOpen = VENDOR_SALES_OPEN && stripeChargesConfigured();
  const vendors: MarketProfileVendor[] = market.vendors.map((vendor) => {
    const place = formatStallPlace(vendor.stall, placeWord);
    const days = vendor.days.map(Number).filter((day) => day >= 0 && day <= 6);
    const menu = menuLines(
      menusByVendor.get(vendor.id) ?? [],
      vendor.slug,
      cardSalesOpen,
      { days, schedules: market.schedules },
      new Date(nowMs),
    );
    return {
      id: vendor.id,
      slug: vendor.slug,
      name: vendor.name,
      about: vendor.about,
      logoUrl: vendor.logo_url,
      tags: sortTagsForDisplay(vendor.tags),
      stall: vendor.stall,
      placeLabel: place?.label ?? null,
      placeCode: place?.code ?? null,
      days,
      dayLabel: days
        .map((day) => WEEKDAYS[day]?.slice(0, 3))
        .filter(Boolean)
        .join(", "),
      marketCount: vendor.halls.length,
      ratingAvg: vendor.rating_avg,
      reviewCount: vendor.review_count,
      categoryId: categoryIdsForVendor(vendor.name, vendor.tags)[0] ?? null,
      items: menu.slice(0, FEATURED_ITEMS),
      menu: [],
      itemSearch: "",
    };
  });

  const categoryCounts = new Map<string, number>();
  for (const item of menus) {
    const category = item.product_category?.trim();
    if (!category) continue;
    categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
  }
  const categories = [...categoryCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 11)
    .map(([tag, count]) => ({ tag, label: menuCategoryLabel(tag), count }));

  const weekdays = orderWeekdays(
    market.schedules.map((row) => Number(row.weekday)),
    market.schedules,
  );
  const neighbourhood = FIND_AREAS.find((area) => area.slugs.includes(market.slug))?.label ?? null;
  const setup = setupFromTags(market.tags);
  const placeLine = showSeasons
    ? seasonPlaces.map((place) => place.place).join(" and ")
    : neighbourhood
      ? `${neighbourhood} · ${market.city}`
      : market.city;

  const mapSource = showSeasons ? [market, ...siblingMarkets] : [market];

  return {
    market: {
      id: market.id,
      slug: market.slug,
      name: market.name,
      about: market.about,
      address: market.address,
      city: market.city,
      province: market.province,
      postalCode: market.postal_code,
      lat: market.lat,
      lng: market.lng,
      website: market.website,
      instagram: market.instagram,
      tiktok: market.tiktok,
      facebook: market.facebook,
      logoUrl: market.logo_url,
      tags: sortTagsForDisplay(market.tags),
      ratingAvg: market.rating_avg,
      reviewCount: market.review_count,
      geofenceRadiusM: market.geofence_radius_m,
    },
    placeLine,
    neighbourhood,
    setupLabel: setup.label,
    emblemSetup: setup.emblem,
    publishesRoster: publishesVendorRoster(market.slug),
    vendorCount: vendors.length,
    dayCount: weekdays.length,
    weekdays,
    seasonSummary: seasonSummary(showSeasons ? seasonPlaces.flatMap((place) => place.schedules) : market.schedules),
    schedules: market.schedules,
    directions: directionsHref(market.lat, market.lng),
    applyHref,
    contact,
    taken,
    siblingNote: showSeasons ? null : listingNote(market.slug),
    siblingLead: siblingLead(market.slug),
    otherFloors,
    showSeasons,
    seasonPlaces,
    mapMarkets: mapSource.map((item) => ({
      id: item.id,
      name: item.name,
      slug: item.slug,
      lat: item.lat,
      lng: item.lng,
      city: item.city,
      address: item.address,
    })),
    vendors,
    products: rankMarketProducts(
      vendors.flatMap((vendor) =>
        menuLines(
          menusByVendor.get(vendor.id) ?? [],
          vendor.slug,
          cardSalesOpen,
          { days: vendor.days, schedules: market.schedules },
          new Date(nowMs),
        ).map((item) => ({
          ...item,
          vendorSlug: vendor.slug,
          vendorName: vendor.name,
          vendorId: vendor.id,
          canBuy: Boolean(item.saleOffer),
        })),
      ),
    ).slice(0, 24),
    productCount: menus.length,
    overrides,
    categories,
    feed: market.feed,
    geo: toGeoMarket(market),
    nowMs,
  };
});
