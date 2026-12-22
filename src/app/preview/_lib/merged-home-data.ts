import "server-only";

import { unstable_cache } from "next/cache";
import { getDirectoryCensus, getVendorBySlug, listMarketHours } from "@/lib/data/catalog";
import { listProductPhotos } from "@/lib/data/product-photos";
import { DIRECTORY_TAG, MENU_PRICE_TAG, PUBLISHED_ROWS_REVALIDATE_SECONDS } from "@/lib/directory-cache";
import { formatPrice } from "@/lib/format";
import { LAUNCH_TZ } from "@/lib/launch";
import { withListingStats } from "@/lib/listing-score";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import { WEEKDAYS, provinceTz } from "@/lib/constants";
import { visiblePriceCents } from "@/lib/product-hits";
import { saleOffer, VENDOR_SALES_OPEN, type SaleOffer } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import {
  pickVisit,
  visitWhen,
  visitWhere,
  type HomeClockSource,
} from "@/app/preview/_lib/merged-home-clock";
import {
  civilDateAtOffset,
  formatMonthDay,
  formatTime,
  inSeason,
  nextOpenSlot,
  parseHm,
  sessionToday,
  zonedParts,
  type NextOpenSlot,
} from "@/lib/schedule";
import { formatStallNote } from "@/lib/stall-note";
import { createServiceClient } from "@/lib/supabase/admin";
import type { Market, MarketSchedule, MenuItem, StallRef } from "@/types/database";

const CITY_CAP = 6;
const MONTH_DAY = /^\d{2}-\d{2}$/;

const POPULAR = [
  { label: "Sourdough", href: "/find/sourdough-toronto" },
  { label: "Butter tarts", href: "/find/butter-tarts-toronto" },
  { label: "Cheese", href: "/find/cheese-toronto" },
  { label: "Honey", href: "/find/honey-toronto" },
  { label: "Tea", href: "/find/tea-toronto" },
  { label: "Soup", href: "/find/soups-toronto" },
] as const;

const AISLES = [
  { slug: "vegetables", label: "Vegetables" },
  { slug: "bread-and-bakery", label: "Bread & bakery" },
  { slug: "pies-and-sweets", label: "Pies & sweets" },
  { slug: "cheese-and-dairy", label: "Cheese & dairy" },
  { slug: "honey", label: "Honey" },
  { slug: "prepared-foods", label: "Prepared foods" },
  { slug: "meat-and-turkey", label: "Meat & turkey" },
  { slug: "coffee-and-tea", label: "Coffee & tea" },
] as const;

const HERO_PLATE_COUNT = 5;
const HERO_DRAW = 24;
/** Today through this many days. Matches home_hero_plates. */
const HERO_UPCOMING_DAYS = 60;

const PRODUCT_PICKS: Array<{ vendorSlug: string; names: string[]; contain: boolean }> = [
  { vendorSlug: "future-bakery", names: ["San Francisco Sourdough Bread"], contain: false },
  {
    vendorSlug: "pierogi-me",
    names: ["Mushroom Tortellini (Uszka z Grzybami)", "Mushroom Tortellini"],
    contain: false,
  },
  {
    vendorSlug: "cathy-s-kombucha",
    names: ["Family Size (750ml) - Ginger Peach", "Ginger Peach, 750ml"],
    contain: true,
  },
  { vendorSlug: "thirus-gourmet", names: ["Rasam"], contain: true },
  { vendorSlug: "carnicero-s-prime-meats-fine-foods", names: ["Peameal Bacon"], contain: false },
  { vendorSlug: "foggy-river-farm", names: ["NOURISH Herbal Tea"], contain: false },
  {
    vendorSlug: "mushroom-meadows",
    names: ["Black Pearl King Oyster Mushroom (Dried)"],
    contain: true,
  },
  { vendorSlug: "chocosol-traders", names: ["Jaguar Swirl 68% Cacao"], contain: true },
  { vendorSlug: "forbes-wild-foods", names: ["Maple Butter"], contain: false },
  {
    vendorSlug: "abby-maes-gluten-free-bakery",
    names: ["6″ Apple Pie (Gluten Free)", "6″ Apple Pie"],
    contain: false,
  },
  { vendorSlug: "babka-baking", names: ["Dark Chocolate Mini Babka"], contain: false },
];

const FEATURED_COUNT = 6;
const FEATURED_MIN_MENUS = 20;
const FEATURED_MIN_PHOTOS = 8;

export type MergedChipKind = "open" | "later" | "done" | "next";

export type MergedMarketCard = {
  id: string;
  name: string;
  city: string;
  href: string;
  logoUrl: string | null;
  lat: number | null;
  lng: number | null;
  chip: string;
  chipKind: MergedChipKind;
  when: string;
};

export type MergedProductCard = {
  name: string;
  href: string;
  imageUrl: string;
  contain: boolean;
  price: string | null;
  vendorName: string;
  vendorHref: string;
  logoUrl: string | null;
  marketName: string | null;
  marketHref: string | null;
  stall: string | null;
  chip: string;
  chipKind: MergedChipKind;
  when: string;
  saleOffer: SaleOffer | null;
};

export type MergedVendorCard = {
  name: string;
  href: string;
  menuHref: string;
  logoUrl: string | null;
  rating: string | null;
  reviewCount: number;
  where: string | null;
  photos: Array<{
    name: string;
    price: string | null;
    imageUrl: string;
    contain: boolean;
    saleOffer: SaleOffer | null;
  }>;
  menuCount: number;
};

export type MergedHeroPlate = {
  href: string;
  imageUrl: string;
  alt: string;
  price: string | null;
  title: string;
  caption: string;
  saleOffer: SaleOffer | null;
};

export type MergedHomeData = {
  census: { markets: number; vendors: number; menus: number };
  popular: Array<{ label: string; href: string }>;
  hero: {
    vegetables: { href: string; imageUrl: string | null; alt: string };
    plates: MergedHeroPlate[];
  };
  products: MergedProductCard[];
  aisles: Array<{ slug: string; label: string; href: string; imageUrl: string | null; alt: string }>;
  vendors: MergedVendorCard[];
  cities: Array<{ name: string; count: number; href: string }>;
  /** Schedules the browser uses to keep open, later, and weekend current. */
  clock: HomeClockSource;
  renderedAt: number;
};

type MenuRow = {
  id: string;
  vendor_id: string;
  name: string;
  price_cents: number | null;
  image_url: string | null;
  product_category: string | null;
  contains_alcohol: boolean;
  can_buy: boolean;
};

type Visit = {
  market: Market;
  stall: StallRef;
  schedules: MarketSchedule[];
  slot: NextOpenSlot;
};

function normalizeName(value: string) {
  return value
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[″“”"]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function findMenu(menus: MenuRow[], names: string[]) {
  for (const name of names) {
    const needle = normalizeName(name);
    const exact = menus.find((menu) => normalizeName(menu.name) === needle);
    if (exact) return exact;
    const stem = needle.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    const loose = menus.find((menu) => {
      const hay = normalizeName(menu.name);
      return hay === stem || hay.startsWith(`${stem} (`) || hay.startsWith(`${stem} `);
    });
    if (loose) return loose;
  }
  return null;
}

function publicPrice(
  category: string | null | undefined,
  cents: number | null,
  containsAlcohol = false,
) {
  return formatPrice(visiblePriceCents(category, cents, containsAlcohol));
}

function cardSalesOpen() {
  return VENDOR_SALES_OPEN && stripeChargesConfigured();
}

function offerForMenu(
  menu: {
    id: string;
    can_buy: boolean;
    product_category: string | null;
    contains_alcohol: boolean;
    price_cents: number | null;
  },
  vendorSlug: string,
) {
  return saleOffer({
    id: menu.id,
    vendorSlug,
    canBuy: menu.can_buy,
    category: menu.product_category,
    containsAlcohol: menu.contains_alcohol,
    priceCents: menu.price_cents,
    cardSalesOpen: cardSalesOpen(),
  });
}

function vendorHasUpcomingMarket(
  stalls: StallRef[],
  marketsById: Map<string, Market>,
  schedulesByMarket: Map<string, MarketSchedule[]>,
  now: Date,
) {
  for (const stall of stalls) {
    if (!stall.days.length) continue;
    const market = marketsById.get(stall.market_id);
    if (!market) continue;
    const days = new Set(stall.days);
    const schedules = (schedulesByMarket.get(market.id) ?? []).filter((row) =>
      days.has(Number(row.weekday)),
    );
    if (nextOpenSlot(schedules, market.province, now, { horizonDays: HERO_UPCOMING_DAYS })) return true;
    if (sessionToday(schedules, market.province, now) === "done") return true;
  }
  return false;
}

function torontoYmd(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LAUNCH_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "2026";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function daySeed(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleRows<T>(rows: T[], seed: number) {
  const random = mulberry32(seed);
  const copy = [...rows];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap]!;
    copy[swap] = current!;
  }
  return copy;
}

function preferDistinctVendors<T extends { vendorId: string }>(rows: T[], limit: number) {
  const primary: T[] = [];
  const extra: T[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.vendorId)) extra.push(row);
    else {
      seen.add(row.vendorId);
      primary.push(row);
    }
  }
  return [...primary, ...extra].slice(0, limit);
}

function platesFromProducts(products: MergedProductCard[], now: Date): MergedHeroPlate[] {
  const random = mulberry32(daySeed(`plates:${torontoYmd(now)}`));
  const pool = [...products].filter((product) => product.imageUrl);
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = pool[index];
    pool[index] = pool[swap]!;
    pool[swap] = current!;
  }
  return preferDistinctVendors(
    pool.map((product) => ({
      vendorId: product.vendorHref,
      href: product.href,
      imageUrl: product.imageUrl,
      alt: product.name,
      price: product.price,
      title: product.name,
      caption: `${product.vendorName} menu`,
      saleOffer: product.saleOffer,
    })),
    HERO_PLATE_COUNT,
  ).map((row) => ({
    href: row.href,
    imageUrl: row.imageUrl,
    alt: row.alt,
    price: row.price,
    title: row.title,
    caption: row.caption,
    saleOffer: row.saleOffer,
  }));
}

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

type HomeVendorRow = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number;
};

type HomeFeatured = {
  vendorId: string;
  menuCount: number;
  photos: MenuRow[];
};

type HomeHeroSeed = {
  href: string;
  imageUrl: string;
  alt: string;
  title: string;
  caption: string;
  vendorSlug: string;
  menuId: string;
  priceCents: number | null;
  productCategory: string | null;
  containsAlcohol: boolean;
  canBuy: boolean;
};

type HomeDaySlice = {
  vendors: HomeVendorRow[];
  stalls: StallRef[];
  featured: HomeFeatured[];
  pickMenus: MenuRow[];
  hero: HomeHeroSeed[];
};

type AbundantVendor = {
  vendorId: string;
  menuCount: number;
  photoCount: number;
};

function emptyHomeSlice(): HomeDaySlice {
  return { vendors: [], stalls: [], featured: [], pickMenus: [], hero: [] };
}

function homeVendor(row: {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  review_count?: number | null;
  rating_avg?: number | null;
}): HomeVendorRow {
  const scored = withListingStats(row);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    logoUrl: row.logo_url,
    ratingAvg: scored.rating_avg,
    reviewCount: scored.review_count,
  };
}

function menuRowFromItem(menu: MenuItem): MenuRow {
  return {
    id: menu.id,
    vendor_id: menu.vendor_id,
    name: menu.name,
    price_cents: menu.price_cents,
    image_url: menuItemPhotoUrl(menu.image_url, menu.id),
    product_category: menu.product_category ?? null,
    contains_alcohol: menu.contains_alcohol === true,
    can_buy: menu.can_buy === true,
  };
}

function menuRowFromRecord(row: {
  id?: unknown;
  vendor_id?: unknown;
  name?: unknown;
  price_cents?: unknown;
  image_url?: unknown;
  product_category?: unknown;
  contains_alcohol?: unknown;
  can_buy?: unknown;
}): MenuRow | null {
  if (typeof row.id !== "string" || typeof row.vendor_id !== "string" || typeof row.name !== "string") {
    return null;
  }
  const name = row.name.trim();
  if (!name) return null;
  return {
    id: row.id,
    vendor_id: row.vendor_id,
    name,
    price_cents: typeof row.price_cents === "number" ? row.price_cents : null,
    image_url: menuItemPhotoUrl(row.image_url, row.id),
    product_category: typeof row.product_category === "string" ? row.product_category : null,
    contains_alcohol: row.contains_alcohol === true,
    can_buy: row.can_buy === true,
  };
}

function quotePostgrest(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

function pickLoosePattern(name: string) {
  const words = normalizeName(name)
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3);
  if (!words.length) return null;
  return `%${words.join("%")}%`;
}

function pickMenuFilter() {
  const clauses: string[] = [];
  const seen = new Set<string>();
  for (const pick of PRODUCT_PICKS) {
    for (const name of pick.names) {
      const exact = name.trim();
      if (exact && !seen.has(`eq:${exact}`)) {
        seen.add(`eq:${exact}`);
        clauses.push(`name.eq.${quotePostgrest(exact)}`);
      }
      const loose = pickLoosePattern(name);
      if (loose && !seen.has(loose)) {
        seen.add(loose);
        clauses.push(`name.ilike.${quotePostgrest(loose)}`);
      }
    }
  }
  return clauses.join(",");
}

const VENDOR_SLICE = "id, slug, name, logo_url, review_count, rating_avg";
const PICK_MENU_COLUMNS =
  "id, vendor_id, name, price_cents, image_url, product_category, contains_alcohol, can_buy";

async function fetchAbundant(supabase: ServiceClient): Promise<AbundantVendor[]> {
  const { data, error } = await supabase.rpc("abundant_menu_vendors", {
    min_menus: FEATURED_MIN_MENUS,
    min_photos: FEATURED_MIN_PHOTOS,
  });
  if (error) throw new Error(error.message || "Could not load featured vendors");
  if (!Array.isArray(data)) return [];
  return (data as Array<{ vendor_id?: string; menu_count?: number; photo_count?: number }>).flatMap(
    (row) => {
      if (typeof row.vendor_id !== "string") return [];
      const menuCount = Number(row.menu_count);
      const photoCount = Number(row.photo_count);
      if (!Number.isFinite(menuCount) || !Number.isFinite(photoCount)) return [];
      return [{ vendorId: row.vendor_id, menuCount, photoCount }];
    },
  );
}

async function fetchVendorsBySlug(supabase: ServiceClient, slugs: string[]): Promise<HomeVendorRow[]> {
  const unique = [...new Set(slugs)];
  if (!unique.length) return [];
  const { data, error } = await supabase
    .from("published_vendors")
    .select(VENDOR_SLICE)
    .eq("status", "published")
    .in("slug", unique);
  if (error) throw new Error(error.message || "Could not load homepage vendors");
  return (data ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.name !== "string") return [];
    return [
      homeVendor({
        id: row.id,
        slug: row.slug,
        name: row.name,
        logo_url: row.logo_url,
        review_count: row.review_count,
        rating_avg: row.rating_avg,
      }),
    ];
  });
}

async function fetchVendorsById(supabase: ServiceClient, ids: string[]): Promise<HomeVendorRow[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const { data, error } = await supabase
    .from("published_vendors")
    .select(VENDOR_SLICE)
    .eq("status", "published")
    .in("id", unique);
  if (error) throw new Error(error.message || "Could not load featured vendors");
  return (data ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.name !== "string") return [];
    return [
      homeVendor({
        id: row.id,
        slug: row.slug,
        name: row.name,
        logo_url: row.logo_url,
        review_count: row.review_count,
        rating_avg: row.rating_avg,
      }),
    ];
  });
}

async function fetchStalls(supabase: ServiceClient, vendorIds: string[]): Promise<StallRef[]> {
  const unique = [...new Set(vendorIds)];
  if (!unique.length) return [];
  const { data, error } = await supabase
    .from("published_stalls")
    .select("market_id, stall, days, vendor_id, vendor_name, vendor_slug")
    .in("vendor_id", unique);
  if (error) throw new Error(error.message || "Could not load homepage stalls");
  return (data ?? []).flatMap((row) => {
    if (
      typeof row.vendor_id !== "string" ||
      typeof row.market_id !== "string" ||
      typeof row.vendor_name !== "string" ||
      typeof row.vendor_slug !== "string"
    ) {
      return [];
    }
    return [
      {
        id: row.vendor_id,
        name: row.vendor_name,
        slug: row.vendor_slug,
        market_id: row.market_id,
        stall: typeof row.stall === "string" ? row.stall : null,
        days: Array.isArray(row.days) ? row.days.filter((day): day is number => typeof day === "number") : [],
      },
    ];
  });
}

async function fetchPickMenus(supabase: ServiceClient, vendorIds: string[]): Promise<MenuRow[]> {
  const unique = [...new Set(vendorIds)];
  const filter = pickMenuFilter();
  if (!unique.length || !filter) return [];
  const { data, error } = await supabase
    .from("published_menus")
    .select(PICK_MENU_COLUMNS)
    .in("vendor_id", unique)
    .or(filter)
    .limit(200);
  if (error) throw new Error(error.message || "Could not load homepage products");
  return (data ?? []).flatMap((row) => {
    const menu = menuRowFromRecord(row);
    return menu ? [menu] : [];
  });
}

async function fetchFeaturedPhotos(
  supabase: ServiceClient,
  vendorIds: string[],
  day: string,
): Promise<MenuRow[]> {
  const unique = [...new Set(vendorIds)].slice(0, FEATURED_COUNT * 2);
  if (!unique.length) return [];
  const { data, error } = await supabase.rpc("home_featured_photos", {
    vendor_ids: unique,
    seed: `featured:${day}`,
  });
  if (error) throw new Error(error.message || "Could not load featured photos");
  if (!Array.isArray(data)) return [];
  return (data as Array<{ id?: string; vendor_id?: string; name?: string }>).flatMap((row) => {
    const menu = menuRowFromRecord(row);
    return menu?.image_url ? [menu] : [];
  });
}

function heroFromRows(rows: unknown[]): HomeHeroSeed[] {
  const ordered = rows.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as {
      menu_id?: unknown;
      image_url?: unknown;
      vendor_id?: unknown;
      vendor_slug?: unknown;
      vendor_name?: unknown;
      name?: unknown;
      price_cents?: unknown;
      product_category?: unknown;
      contains_alcohol?: unknown;
      can_buy?: unknown;
    };
    if (
      typeof row.menu_id !== "string" ||
      typeof row.vendor_id !== "string" ||
      typeof row.vendor_slug !== "string" ||
      typeof row.vendor_name !== "string" ||
      typeof row.name !== "string"
    ) {
      return [];
    }
    const name = row.name.trim();
    const vendorName = row.vendor_name.trim();
    const imageUrl = menuItemPhotoUrl(row.image_url, row.menu_id);
    if (!name || !vendorName || !imageUrl) return [];
    return [
      {
        vendorId: row.vendor_id,
        href: `/vendors/${row.vendor_slug}#menu`,
        imageUrl,
        alt: name,
        title: name,
        caption: `${vendorName} menu`,
        vendorSlug: row.vendor_slug,
        menuId: row.menu_id,
        priceCents: typeof row.price_cents === "number" ? row.price_cents : null,
        productCategory: typeof row.product_category === "string" ? row.product_category : null,
        containsAlcohol: row.contains_alcohol === true,
        canBuy: row.can_buy === true,
      },
    ];
  });
  const seen = new Set<string>();
  const unique = ordered.filter((plate) => {
    if (seen.has(plate.imageUrl)) return false;
    seen.add(plate.imageUrl);
    return true;
  });
  return preferDistinctVendors(unique, HERO_PLATE_COUNT).map((row) => ({
    href: row.href,
    imageUrl: row.imageUrl,
    alt: row.alt,
    title: row.title,
    caption: row.caption,
    vendorSlug: row.vendorSlug,
    menuId: row.menuId,
    priceCents: row.priceCents,
    productCategory: row.productCategory,
    containsAlcohol: row.containsAlcohol,
    canBuy: row.canBuy,
  }));
}

async function fetchHeroPlates(supabase: ServiceClient, day: string): Promise<HomeHeroSeed[]> {
  const { data, error } = await supabase.rpc("home_hero_plates", {
    seed: day,
    take: HERO_DRAW,
  });
  if (error) throw new Error(error.message || "Could not load hero plates");
  return heroFromRows(Array.isArray(data) ? data : []);
}

async function readHomeDaySlice(day: string): Promise<HomeDaySlice> {
  const supabase = createServiceClient();
  if (!supabase) throw new Error("Home day slice needs the service client");
  const [abundant, productVendors, hero] = await Promise.all([
    fetchAbundant(supabase),
    fetchVendorsBySlug(
      supabase,
      PRODUCT_PICKS.map((pick) => pick.vendorSlug),
    ),
    fetchHeroPlates(supabase, day),
  ]);
  const featuredPool = shuffleRows(abundant, daySeed(`featured:${day}`)).slice(0, FEATURED_COUNT * 2);
  const featuredIds = featuredPool.map((row) => row.vendorId);
  const productIds = productVendors.map((vendor) => vendor.id);
  const known = new Set(productIds);
  const [extraVendors, pickMenus, featuredPhotos, stalls] = await Promise.all([
    fetchVendorsById(
      supabase,
      featuredIds.filter((id) => !known.has(id)),
    ),
    fetchPickMenus(supabase, productIds),
    fetchFeaturedPhotos(supabase, featuredIds, day),
    fetchStalls(supabase, [...productIds, ...featuredIds]),
  ]);
  const photosByVendor = new Map<string, MenuRow[]>();
  for (const photo of featuredPhotos) {
    const list = photosByVendor.get(photo.vendor_id) ?? [];
    list.push(photo);
    photosByVendor.set(photo.vendor_id, list);
  }
  return {
    vendors: [...productVendors, ...extraVendors],
    stalls,
    featured: featuredPool.map((row) => ({
      vendorId: row.vendorId,
      menuCount: row.menuCount,
      photos: (photosByVendor.get(row.vendorId) ?? []).slice(0, 2),
    })),
    pickMenus,
    hero,
  };
}

const loadCachedHomeSlice = unstable_cache(readHomeDaySlice, ["home-day-slice-v2"], {
  revalidate: PUBLISHED_ROWS_REVALIDATE_SECONDS,
  tags: [DIRECTORY_TAG, MENU_PRICE_TAG],
});

async function loadOfflineHomeSlice(): Promise<HomeDaySlice> {
  const details = await Promise.all(PRODUCT_PICKS.map((pick) => getVendorBySlug(pick.vendorSlug)));
  const vendors: HomeVendorRow[] = [];
  const stalls: StallRef[] = [];
  const pickMenus: MenuRow[] = [];
  const seen = new Set<string>();
  for (const vendor of details) {
    if (!vendor || seen.has(vendor.id)) continue;
    seen.add(vendor.id);
    vendors.push(homeVendor(vendor));
    for (const market of vendor.markets) {
      stalls.push({
        id: vendor.id,
        name: vendor.name,
        slug: vendor.slug,
        market_id: market.id,
        stall: market.stall,
        days: market.days ?? [],
      });
    }
    for (const menu of vendor.menus) pickMenus.push(menuRowFromItem(menu));
  }
  return { vendors, stalls, featured: [], pickMenus, hero: [] };
}

async function loadHomeSlice(day: string): Promise<HomeDaySlice> {
  if (!createServiceClient()) return loadOfflineHomeSlice();
  try {
    return await loadCachedHomeSlice(day);
  } catch (error) {
    console.error("home day slice", error instanceof Error ? error.message : "failed");
    return emptyHomeSlice();
  }
}

function assembleHome(
  now: Date,
  census: { markets: number; vendors: number; menus: number },
  hours: { markets: Market[]; schedules: MarketSchedule[] },
  photos: Awaited<ReturnType<typeof listProductPhotos>>,
  slice: HomeDaySlice,
): MergedHomeData {
  const schedulesByMarket = new Map<string, MarketSchedule[]>();
  for (const row of hours.schedules) {
    const list = schedulesByMarket.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarket.set(row.market_id, list);
  }
  const marketsById = new Map(hours.markets.map((market) => [market.id, market]));

  const vendorById = new Map(slice.vendors.map((vendor) => [vendor.id, vendor]));
  const vendorBySlug = new Map(slice.vendors.map((vendor) => [vendor.slug, vendor]));
  const menusByVendor = new Map<string, MenuRow[]>();
  for (const menu of slice.pickMenus) {
    const list = menusByVendor.get(menu.vendor_id) ?? [];
    list.push(menu);
    menusByVendor.set(menu.vendor_id, list);
  }
  const stallsByVendor = new Map<string, StallRef[]>();
  for (const stall of slice.stalls) {
    const list = stallsByVendor.get(stall.id) ?? [];
    list.push(stall);
    stallsByVendor.set(stall.id, list);
  }

  const products: MergedProductCard[] = [];
  const plateFallbacks: MergedProductCard[] = [];
  const clockProducts: HomeClockSource["products"] = [];
  for (const pick of PRODUCT_PICKS) {
    const vendor = vendorBySlug.get(pick.vendorSlug);
    if (!vendor) continue;
    const menu = findMenu(menusByVendor.get(vendor.id) ?? [], pick.names);
    if (!menu?.image_url) continue;
    const stalls = stallsByVendor.get(vendor.id) ?? [];
    clockProducts.push({ stalls });
    const visit = pickVisit(stalls, marketsById, schedulesByMarket, now);
    const when = visit
      ? visitWhen(visit, now)
      : { chip: "See hours", chipKind: "next" as const, when: "See the vendor's markets" };
    const card: MergedProductCard = {
      name: menu.name,
      href: `/vendors/${vendor.slug}#menu`,
      imageUrl: menu.image_url,
      contain: pick.contain,
      price: publicPrice(menu.product_category, menu.price_cents, menu.contains_alcohol),
      vendorName: vendor.name,
      vendorHref: `/vendors/${vendor.slug}`,
      logoUrl: vendor.logoUrl,
      marketName: visit?.market.name ?? null,
      marketHref: visit ? `/markets/${visit.market.slug}` : null,
      stall: formatStallNote(visit?.stall.stall ?? null),
      ...when,
      saleOffer: offerForMenu(menu, vendor.slug),
    };
    products.push(card);
    if (vendorHasUpcomingMarket(stalls, marketsById, schedulesByMarket, now)) plateFallbacks.push(card);
  }

  const featured: MergedVendorCard[] = [];
  const clockVendors: HomeClockSource["vendors"] = [];
  for (const row of slice.featured) {
    if (featured.length >= FEATURED_COUNT) break;
    const vendor = vendorById.get(row.vendorId);
    if (!vendor) continue;
    const highlights = row.photos.flatMap((menu) => {
      if (!menu.image_url) return [];
      return [
        {
          name: menu.name,
          price: publicPrice(menu.product_category, menu.price_cents, menu.contains_alcohol),
          imageUrl: menu.image_url,
          contain: false,
          saleOffer: offerForMenu(menu, vendor.slug),
        },
      ];
    });
    if (highlights.length < 2) continue;
    const stalls = stallsByVendor.get(vendor.id) ?? [];
    clockVendors.push({ stalls });
    const visit = pickVisit(stalls, marketsById, schedulesByMarket, now);
    const rating =
      vendor.ratingAvg != null && Number.isFinite(vendor.ratingAvg) ? vendor.ratingAvg.toFixed(1) : null;
    featured.push({
      name: vendor.name,
      href: `/vendors/${vendor.slug}`,
      menuHref: `/vendors/${vendor.slug}#menu`,
      logoUrl: vendor.logoUrl,
      rating,
      reviewCount: vendor.reviewCount,
      where: visit ? visitWhere(visit, now) : null,
      photos: highlights,
      menuCount: row.menuCount,
    });
  }

  const cityCounts = new Map<string, number>();
  for (const market of hours.markets) {
    const city = market.city.trim();
    if (!city) continue;
    cityCounts.set(city, (cityCounts.get(city) ?? 0) + 1);
  }
  const cities = [...cityCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, CITY_CAP)
    .map(([name, count]) => ({
      name,
      count,
      href: `/markets?area=${encodeURIComponent(name)}`,
    }));

  const vegetables = photos.aisle.vegetables;
  const plates = slice.hero.map((plate) => ({
    href: plate.href,
    imageUrl: plate.imageUrl,
    alt: plate.alt,
    price: publicPrice(plate.productCategory, plate.priceCents, plate.containsAlcohol),
    title: plate.title,
    caption: plate.caption,
    saleOffer: saleOffer({
      id: plate.menuId,
      vendorSlug: plate.vendorSlug,
      canBuy: plate.canBuy,
      category: plate.productCategory,
      containsAlcohol: plate.containsAlcohol,
      priceCents: plate.priceCents,
      cardSalesOpen: cardSalesOpen(),
    }),
  }));

  return {
    census: { markets: census.markets, vendors: census.vendors, menus: census.menus },
    popular: [...POPULAR],
    hero: {
      vegetables: {
        href: "/products?aisle=vegetables",
        imageUrl: vegetables?.url ?? null,
        alt: vegetables?.alt ?? "Vegetables at a market stall",
      },
      plates: plates.length ? plates : platesFromProducts(plateFallbacks, now),
    },
    products,
    aisles: AISLES.map((aisle) => {
      const photo = photos.aisle[aisle.slug];
      return {
        slug: aisle.slug,
        label: aisle.label,
        href: `/products?aisle=${aisle.slug}`,
        imageUrl: photo?.url ?? null,
        alt: photo?.alt ?? aisle.label,
      };
    }),
    vendors: featured,
    cities,
    clock: {
      markets: hours.markets.map((market) => ({
        id: market.id,
        name: market.name,
        slug: market.slug,
        city: market.city,
        province: market.province,
        lat: market.lat,
        lng: market.lng,
        logo_url: market.logo_url,
      })),
      schedules: hours.schedules.map((row) => ({
        market_id: row.market_id,
        weekday: row.weekday,
        opens_at: row.opens_at,
        closes_at: row.closes_at,
        season_start: row.season_start,
        season_end: row.season_end,
      })),
      products: clockProducts,
      vendors: clockVendors,
    },
    renderedAt: now.getTime(),
  };
}

export async function loadMergedHomeData(now = new Date()): Promise<MergedHomeData> {
  const day = torontoYmd(now);
  const [census, hours, photos, slice] = await Promise.all([
    getDirectoryCensus(),
    listMarketHours(),
    listProductPhotos(),
    loadHomeSlice(day),
  ]);
  return assembleHome(now, census, hours, photos, slice);
}
