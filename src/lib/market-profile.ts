import "server-only";

import { cache } from "react";
import { isProductionBuild, requireBuildSnapshot } from "@/lib/data/build-snapshot";
import { getListingContact, getMarketBySlug } from "@/lib/data/catalog";
import { chunkIds, ID_IN_CHUNK } from "@/lib/data/id-chunks";
import {
  MENU_PUBLIC_FLAT,
  MENU_PUBLIC_PHOTO,
  stripContainsAlcohol,
  stripMenuCategory,
} from "@/lib/data/published-menu-select";
import { FIND_AREAS, sortTagsForDisplay } from "@/lib/find-paths";
import { toGeoMarket, type GeoMarket } from "@/lib/geo";
import { PRODUCT_TAGS, WEEKDAYS } from "@/lib/constants";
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
import { menuItemPhotoUrl, publishedMenuSelectMissingPhoto } from "@/lib/menu-item-photo-url";
import { publishedMenuSelectMissingSections } from "@/lib/menu-sections";
import { menuCategoryLabel } from "@/lib/product-categories";
import { reservesAtStall, visiblePriceCents } from "@/lib/product-hits";
import { saleOffer, VENDOR_SALES_OPEN, type SaleOffer } from "@/lib/selling";
import { saleCanStart } from "@/lib/web-pickup";
import { stripeChargesConfigured } from "@/lib/stripe";
import { serverNowMs } from "@/lib/clock";
import { formatSeasonRange, orderWeekdays } from "@/lib/schedule";
import { tagLabel } from "@/lib/tag-label";
import { formatStallPlace, stallPlaceWord } from "@/lib/stall-place";
import { createServiceClient } from "@/lib/supabase/admin";
import { categoryIdsForVendor } from "@/lib/vendor-category";
import { publishesVendorRoster } from "@/lib/vendor-roster";
import type { SeasonPlace } from "@/components/market-seasons";
import type { FloorItem, MarketSchedule, MenuItem } from "@/types/database";

const PRODUCT_TAG_SET = new Set<string>(PRODUCT_TAGS);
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
  categories: MarketProfileCategory[];
  feed: FloorItem[];
  geo: GeoMarket;
  nowMs: number;
};

function narrowerMenuColumns(columns: string, error: { message?: string; code?: string }) {
  if (columns.includes("image_url") && publishedMenuSelectMissingPhoto(error)) {
    return columns.replace(", image_url", "");
  }
  if (publishedMenuSelectMissingSections(error)) return MENU_PUBLIC_FLAT;
  const message = (error.message ?? "").toLowerCase();
  if (message.includes("contains_alcohol")) return stripContainsAlcohol(columns);
  if (message.includes("product_category") || message.includes("product_slug")) {
    return stripMenuCategory(columns);
  }
  return null;
}

async function menusForRoster(ids: string[]): Promise<MenuItem[]> {
  if (!ids.length) return [];
  if (isProductionBuild()) {
    const snap = await requireBuildSnapshot();
    if (snap) return ids.flatMap((id) => snap.menusForVendor(id));
  }
  const supabase = createServiceClient();
  if (!supabase) {
    const { menusFor } = await import("@/data/directory");
    return ids.flatMap((id) => menusFor(id));
  }

  let columns: string = MENU_PUBLIC_PHOTO;
  const rows: MenuItem[] = [];
  for (const slice of chunkIds(ids, ID_IN_CHUNK)) {
    for (let from = 0; from < 20_000; from += 1000) {
      let result = await supabase
        .from("published_menus")
        .select(columns)
        .in("vendor_id", slice)
        .range(from, from + 999);
      const narrower = result.error ? narrowerMenuColumns(columns, result.error) : null;
      if (result.error && narrower && narrower !== columns) {
        columns = narrower;
        result = await supabase
          .from("published_menus")
          .select(columns)
          .in("vendor_id", slice)
          .range(from, from + 999);
      }
      if (result.error) return [];
      const batch = (result.data ?? []) as unknown as MenuItem[];
      rows.push(...batch);
      if (batch.length < 1000) break;
    }
  }

  const seen = new Set<string>();
  return rows.filter((row) => {
    if (!row?.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

function menuLines(
  items: MenuItem[],
  vendorSlug: string,
  cardSalesOpen: boolean,
  roster: { days: number[]; schedules: MarketSchedule[] },
  now: Date,
): MarketProfileMenuItem[] {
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
          canStart: saleCanStart({
            pickup: item.offer_pickup === true,
            preorder: item.offer_preorder === true,
            reserve: reservesAtStall(category, containsAlcohol),
            now,
            markets: [roster],
          }),
        }),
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

  const [contact, taken, menus, applyHref] = await Promise.all([
    getListingContact("market", market.slug),
    listingIsClaimed("market", market.id),
    menusForRoster(market.vendors.map((vendor) => vendor.id)),
    openMarketApplyHref(market.id),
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
      menu,
      itemSearch: menu.map((item) => item.name).join(" "),
    };
  });

  const categoryCounts = new Map<string, number>();
  for (const vendor of vendors) {
    for (const tag of vendor.tags) {
      if (!PRODUCT_TAG_SET.has(tag)) continue;
      categoryCounts.set(tag, (categoryCounts.get(tag) ?? 0) + 1);
    }
  }
  const categories = [...categoryCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([tag, count]) => ({ tag, label: tagLabel(tag), count }));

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
    categories,
    feed: market.feed,
    geo: toGeoMarket(market),
    nowMs,
  };
});
