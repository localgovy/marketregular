import "server-only";

import {
  getDirectoryCensus,
  getVendorBySlug,
  listMarkets,
  listSchedules,
  listStalls,
  listVendors,
} from "@/lib/data/catalog";
import { listProductPhotos } from "@/lib/data/product-photos";
import { selectInChunks } from "@/lib/data/id-chunks";
import { formatPrice } from "@/lib/format";
import {
  menuItemPhotoUrl,
  publishedMenuSelectMissingPhoto,
} from "@/lib/menu-item-photo-url";
import { visiblePriceCents } from "@/lib/product-hits";
import { saleOffer, VENDOR_SALES_OPEN, type SaleOffer } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { formatTime, nextOpenSlot, type NextOpenSlot } from "@/lib/schedule";
import {
  datePhrase,
  daySeed,
  hoursPhrase,
  nextCivilInstant,
  platesFromProducts,
  HERO_PLATE_COUNT,
  mulberry32,
  preferDistinctVendors,
  seasonEndsToday,
  shuffleRows,
  todayLabel,
  todaySession,
  torontoYmd,
  type HomeClockMarket,
  type MergedChipKind,
  type MergedHeroPlate,
  type MergedMarketCard,
} from "@/app/preview/_lib/merged-home-clock";

export type { HomeClockMarket, MergedChipKind, MergedHeroPlate, MergedMarketCard };
import { formatStallNote } from "@/lib/stall-note";
import { createServiceClient } from "@/lib/supabase/admin";
import type { Market, MarketSchedule, StallRef, Vendor } from "@/types/database";

const CITY_CAP = 6;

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

const HERO_DRAW = 24;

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

export type MergedHomeData = {
  /** When this document was built. The browser clock moves open-now and the hero off this instant. */
  renderedAt: number;
  census: { markets: number; vendors: number; menus: number };
  todayLabel: string;
  popular: Array<{ label: string; href: string }>;
  hero: {
    vegetables: { href: string; imageUrl: string | null; alt: string };
    /** Sampled plates keyed by Toronto `YYYY-MM-DD`, including the next day. */
    byDay: Record<string, MergedHeroPlate[]>;
  };
  clockMarkets: HomeClockMarket[];
  products: MergedProductCard[];
  aisles: Array<{ slug: string; label: string; href: string; imageUrl: string | null; alt: string }>;
  vendors: MergedVendorCard[];
  cities: Array<{ name: string; count: number; href: string }>;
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


function stallSchedules(stall: StallRef, schedules: MarketSchedule[]) {
  if (!stall.days.length) return [];
  const days = new Set(stall.days);
  return schedules.filter((row) => days.has(Number(row.weekday)));
}

function pickVisit(
  stalls: StallRef[],
  marketsById: Map<string, Market>,
  schedulesByMarket: Map<string, MarketSchedule[]>,
  now: Date,
): Visit | null {
  let best: Visit | null = null;
  for (const stall of stalls) {
    const market = marketsById.get(stall.market_id);
    if (!market) continue;
    const schedules = stallSchedules(stall, schedulesByMarket.get(market.id) ?? []);
    const slot = nextOpenSlot(schedules, market.province, now);
    if (!slot) continue;
    if (!best || slot.waitMinutes < best.slot.waitMinutes) {
      best = { market, stall, schedules, slot };
    }
  }
  return best;
}

function visitWhen(visit: Visit, now: Date) {
  const { slot, schedules, market } = visit;
  const hours = hoursPhrase(slot.opensAt, slot.closesAt);
  if (slot.waitMinutes === 0) {
    const openRow = todaySession(schedules, market.province, now);
    const last = openRow != null && seasonEndsToday(openRow, market.province, now);
    return {
      chip: last ? "Last day" : "Open today",
      chipKind: "open" as const,
      when: `Today · ${hours}`,
    };
  }
  if (slot.offset === 0) {
    return {
      chip: `Opens ${formatTime(slot.opensAt)}`,
      chipKind: "later" as const,
      when: `Today · ${hours}`,
    };
  }
  const label = datePhrase(slot.offset, market.province, now);
  return { chip: "Next market day", chipKind: "next" as const, when: `${label} · ${hours}` };
}

function visitWhere(visit: Visit, now: Date) {
  const { slot, market, schedules } = visit;
  if (slot.waitMinutes === 0) {
    const row = todaySession(schedules, market.province, now);
    if (row && seasonEndsToday(row, market.province, now)) return `${market.name} · Today, last day`;
    return `${market.name} · Today`;
  }
  if (slot.offset === 0) return `${market.name} · Today, opens ${formatTime(slot.opensAt)}`;
  return `${market.name} · Next: ${datePhrase(slot.offset, market.province, now)}`;
}


function selectMissingColumn(
  error: { message?: string; code?: string } | null | undefined,
  column: string,
) {
  if (!error) return false;
  const message = (error.message ?? "").toLowerCase();
  if (!message.includes(column)) return false;
  const code = (error.code ?? "").toUpperCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("schema cache") ||
    message.includes("could not find")
  );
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

async function menusFromService(vendorIds: string[]): Promise<MenuRow[]> {
  const supabase = createServiceClient();
  if (!supabase || !vendorIds.length) return [];
  const client = supabase;

  async function read(columns: string) {
    const rows: MenuRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await client
        .from("published_menus")
        .select(columns)
        .in("vendor_id", vendorIds)
        .order("id")
        .range(from, from + 999);
      if (error) return { error, rows };
      const chunk = (data ?? []) as unknown as Array<{
        id: string;
        vendor_id: string;
        name: string;
        price_cents: number | null;
        image_url?: string | null;
        product_category?: string | null;
        contains_alcohol?: boolean | null;
        can_buy?: boolean | null;
      }>;
      for (const row of chunk) {
        if (typeof row.id !== "string" || typeof row.name !== "string") continue;
        rows.push({
          id: row.id,
          vendor_id: row.vendor_id,
          name: row.name,
          price_cents: row.price_cents,
          image_url: menuItemPhotoUrl(row.image_url, row.id),
          product_category: typeof row.product_category === "string" ? row.product_category : null,
          contains_alcohol: row.contains_alcohol === true,
          can_buy: row.can_buy === true,
        });
      }
      if (chunk.length < 1000) return { error: null, rows };
    }
  }

  const saleColumns = "id, vendor_id, name, price_cents, product_category, contains_alcohol, can_buy";
  const withPhoto = await read(`${saleColumns}, image_url`);
  let rows = withPhoto.rows;
  let failed = withPhoto.error;
  if (failed && publishedMenuSelectMissingPhoto(failed)) {
    const plain = await read(saleColumns);
    failed = plain.error;
    rows = plain.rows;
  }
  if (failed && selectMissingColumn(failed, "contains_alcohol")) {
    const bare = saleColumns.replace(", contains_alcohol", "");
    const retry = await read(withPhoto.error && !publishedMenuSelectMissingPhoto(withPhoto.error) ? `${bare}, image_url` : bare);
    failed = retry.error;
    rows = retry.rows;
  }
  if (failed && (selectMissingColumn(failed, "can_buy") || selectMissingColumn(failed, "product_category"))) {
    const basic = "id, vendor_id, name, price_cents";
    const retry = await read(`${basic}, image_url`);
    if (retry.error && publishedMenuSelectMissingPhoto(retry.error)) {
      const plain = await read(basic);
      if (plain.error) throw new Error(plain.error.message ?? "Could not load menu items");
      rows = plain.rows;
    } else if (retry.error) {
      throw new Error(retry.error.message ?? "Could not load menu items");
    } else {
      rows = retry.rows;
    }
    failed = null;
  }
  if (failed) throw new Error(failed.message ?? "Could not load menu items");

  const missing = rows.filter((row) => !row.image_url).map((row) => row.id);
  if (!missing.length) return rows;
  try {
    const photos = await selectInChunks<{ menu_id: string; image_url: string }>(
      missing,
      (slice) => client.from("menu_item_photos").select("menu_id, image_url").in("menu_id", slice),
      (error) => {
        throw new Error(error?.message ?? "Could not load menu photos");
      },
    );
    const byId = new Map<string, string>();
    for (const photo of photos) {
      const url = menuItemPhotoUrl(photo.image_url, photo.menu_id);
      if (url && !byId.has(photo.menu_id)) byId.set(photo.menu_id, url);
    }
    return rows.map((row) =>
      row.image_url ? row : { ...row, image_url: byId.get(row.id) ?? null },
    );
  } catch (error) {
    console.error("merged homepage menu photos", error instanceof Error ? error.message : "failed");
    return rows;
  }
}

async function menusForVendors(vendors: Vendor[]): Promise<MenuRow[]> {
  if (!createServiceClient()) {
    const details = await Promise.all(vendors.map((vendor) => getVendorBySlug(vendor.slug)));
    return details.flatMap((vendor) =>
      (vendor?.menus ?? []).map((menu) => ({
        id: menu.id,
        vendor_id: menu.vendor_id,
        name: menu.name,
        price_cents: menu.price_cents,
        image_url: menuItemPhotoUrl(menu.image_url, menu.id),
        product_category: menu.product_category ?? null,
        contains_alcohol: menu.contains_alcohol === true,
        can_buy: menu.can_buy === true,
      })),
    );
  }
  return menusFromService(vendors.map((vendor) => vendor.id));
}

function pickIndexes(count: number, take: number, seed: number) {
  const random = mulberry32(seed);
  const chosen: number[] = [];
  const seen = new Set<number>();
  const limit = Math.min(count, take);
  let spins = 0;
  while (chosen.length < limit && spins < limit * 30) {
    const index = Math.floor(random() * count);
    spins += 1;
    if (seen.has(index)) continue;
    seen.add(index);
    chosen.push(index);
  }
  return chosen;
}

type AbundantVendor = {
  vendorId: string;
  menuCount: number;
  photoCount: number;
};

async function loadAbundantVendors(): Promise<AbundantVendor[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("abundant_menu_vendors", {
    min_menus: FEATURED_MIN_MENUS,
    min_photos: FEATURED_MIN_PHOTOS,
  });
  if (error || !Array.isArray(data)) {
    console.error("abundant menu vendors", error?.message ?? "failed");
    return [];
  }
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


async function loadHeroPlates(now: Date, vendors: Vendor[]): Promise<MergedHeroPlate[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const counted = await supabase.from("menu_item_photos").select("menu_id", { count: "exact", head: true });
  if (counted.error || !counted.count) return [];
  const indexes = pickIndexes(counted.count, HERO_DRAW, daySeed(torontoYmd(now)));
  const photos = await Promise.all(
    indexes.map(async (index) => {
      const { data, error } = await supabase
        .from("menu_item_photos")
        .select("menu_id, image_url")
        .order("menu_id")
        .range(index, index);
      if (error) return null;
      const row = (data ?? [])[0] as { menu_id?: string; image_url?: string } | undefined;
      if (!row || typeof row.menu_id !== "string") return null;
      const imageUrl = menuItemPhotoUrl(row.image_url, row.menu_id);
      if (!imageUrl) return null;
      return { id: row.menu_id, imageUrl };
    }),
  );
  const photoById = new Map<string, string>();
  for (const photo of photos) {
    if (photo && !photoById.has(photo.id)) photoById.set(photo.id, photo.imageUrl);
  }
  const ids = [...photoById.keys()];
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("published_menus")
    .select("id, vendor_id, name, price_cents, product_category, contains_alcohol, can_buy")
    .in("id", ids);
  if (error || !data) return [];
  const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const menuById = new Map(
    (data as Array<{
      id?: string;
      vendor_id?: string;
      name?: string;
      price_cents?: number | null;
      product_category?: string | null;
      contains_alcohol?: boolean | null;
      can_buy?: boolean | null;
    }>).flatMap((row) => {
        if (typeof row.id !== "string" || typeof row.vendor_id !== "string" || typeof row.name !== "string") {
          return [];
        }
        const name = row.name.trim();
        if (!name) return [];
        return [
          [
            row.id,
            {
              vendorId: row.vendor_id,
              name,
              priceCents: row.price_cents ?? null,
              category: typeof row.product_category === "string" ? row.product_category : null,
              containsAlcohol: row.contains_alcohol === true,
              canBuy: row.can_buy === true,
            },
          ] as const,
        ];
      }),
  );
  const ordered = indexes.flatMap((_, position) => {
    const photo = photos[position];
    if (!photo) return [];
    const menu = menuById.get(photo.id);
    const vendor = menu ? vendorById.get(menu.vendorId) : undefined;
    if (!menu || !vendor) return [];
    return [
      {
        vendorId: vendor.id,
        href: `/vendors/${vendor.slug}#menu`,
        imageUrl: photo.imageUrl,
        alt: menu.name,
        price: publicPrice(menu.category, menu.priceCents, menu.containsAlcohol),
        title: menu.name,
        caption: `${vendor.name} menu`,
        saleOffer: saleOffer({
          id: photo.id,
          vendorSlug: vendor.slug,
          canBuy: menu.canBuy,
          category: menu.category,
          containsAlcohol: menu.containsAlcohol,
          priceCents: menu.priceCents,
          cardSalesOpen: cardSalesOpen(),
        }),
      },
    ];
  });
  const seenMenu = new Set<string>();
  const unique = ordered.filter((plate) => {
    if (seenMenu.has(plate.imageUrl)) return false;
    seenMenu.add(plate.imageUrl);
    return true;
  });
  return preferDistinctVendors(unique, HERO_PLATE_COUNT).map((row) => ({
    href: row.href,
    imageUrl: row.imageUrl,
    alt: row.alt,
    price: row.price,
    title: row.title,
    caption: row.caption,
    saleOffer: row.saleOffer,
  }));
}

export async function loadMergedHomeData(now = new Date()): Promise<MergedHomeData> {
  const [census, markets, schedules, vendors, stalls, photos, abundant] = await Promise.all([
    getDirectoryCensus(),
    listMarkets(),
    listSchedules(),
    listVendors(),
    listStalls(),
    listProductPhotos(),
    loadAbundantVendors(),
  ]);

  const schedulesByMarket = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = schedulesByMarket.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarket.set(row.market_id, list);
  }
  const marketsById = new Map(markets.map((market) => [market.id, market]));
  const clockMarkets: HomeClockMarket[] = markets.map((market) => ({
    id: market.id,
    name: market.name,
    city: market.city,
    href: `/markets/${market.slug}`,
    logoUrl: market.logo_url,
    lat: market.lat,
    lng: market.lng,
    province: market.province,
    schedules: (schedulesByMarket.get(market.id) ?? []).map((row) => ({
      weekday: Number(row.weekday),
      opens_at: row.opens_at,
      closes_at: row.closes_at,
      season_start: row.season_start,
      season_end: row.season_end,
    })),
  }));

  const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const day = torontoYmd(now);
  const featuredPool = shuffleRows(
    abundant.filter((row) => vendorById.has(row.vendorId)),
    daySeed(`featured:${day}`),
  ).slice(0, FEATURED_COUNT * 2);
  const featuredVendors = featuredPool.flatMap((row) => {
    const vendor = vendorById.get(row.vendorId);
    return vendor ? [vendor] : [];
  });
  const productSlugs = new Set(PRODUCT_PICKS.map((pick) => pick.vendorSlug));
  const stallSlugs = new Set([
    ...productSlugs,
    ...featuredVendors.map((vendor) => vendor.slug),
  ]);
  const menuVendors = [
    ...vendors.filter((vendor) => productSlugs.has(vendor.slug)),
    ...featuredVendors.filter((vendor) => !productSlugs.has(vendor.slug)),
  ];
  const vendorBySlug = new Map(menuVendors.map((vendor) => [vendor.slug, vendor]));
  const nextDay = nextCivilInstant(now);
  const [menus, sampledToday, sampledNext] = await Promise.all([
    menusForVendors(menuVendors),
    loadHeroPlates(now, vendors),
    loadHeroPlates(nextDay, vendors),
  ]);
  const menusByVendor = new Map<string, MenuRow[]>();
  for (const menu of menus) {
    const list = menusByVendor.get(menu.vendor_id) ?? [];
    list.push(menu);
    menusByVendor.set(menu.vendor_id, list);
  }
  const stallsByVendor = new Map<string, StallRef[]>();
  for (const stall of stalls) {
    if (!stallSlugs.has(stall.slug)) continue;
    const list = stallsByVendor.get(stall.id) ?? [];
    list.push(stall);
    stallsByVendor.set(stall.id, list);
  }

  const products: MergedProductCard[] = [];
  for (const pick of PRODUCT_PICKS) {
    const vendor = vendorBySlug.get(pick.vendorSlug);
    if (!vendor) continue;
    const menu = findMenu(menusByVendor.get(vendor.id) ?? [], pick.names);
    if (!menu?.image_url) continue;
    const visit = pickVisit(
      stallsByVendor.get(vendor.id) ?? [],
      marketsById,
      schedulesByMarket,
      now,
    );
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
      logoUrl: vendor.logo_url,
      marketName: visit?.market.name ?? null,
      marketHref: visit ? `/markets/${visit.market.slug}` : null,
      stall: formatStallNote(visit?.stall.stall ?? null),
      ...when,
      saleOffer: offerForMenu(menu, vendor.slug),
    };
    products.push(card);
  }

  const featured: MergedVendorCard[] = [];
  for (const row of featuredPool) {
    if (featured.length >= FEATURED_COUNT) break;
    const vendor = vendorById.get(row.vendorId);
    if (!vendor) continue;
    const withPhotos = (menusByVendor.get(vendor.id) ?? []).filter((menu) => menu.image_url);
    const highlights = shuffleRows(withPhotos, daySeed(`featured:${day}:${vendor.id}`))
      .slice(0, 2)
      .flatMap((menu) => {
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
    const visit = pickVisit(
      stallsByVendor.get(vendor.id) ?? [],
      marketsById,
      schedulesByMarket,
      now,
    );
    const rating =
      vendor.rating_avg != null && Number.isFinite(vendor.rating_avg)
        ? vendor.rating_avg.toFixed(1)
        : null;
    featured.push({
      name: vendor.name,
      href: `/vendors/${vendor.slug}`,
      menuHref: `/vendors/${vendor.slug}#menu`,
      logoUrl: vendor.logo_url,
      rating,
      reviewCount: vendor.review_count,
      where: visit ? visitWhere(visit, now) : null,
      photos: highlights,
      menuCount: row.menuCount,
    });
  }

  const cityCounts = new Map<string, number>();
  for (const market of markets) {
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
  const heroByDay = {
    [torontoYmd(now)]: sampledToday.length ? sampledToday : platesFromProducts(products, now),
    [torontoYmd(nextDay)]: sampledNext.length ? sampledNext : platesFromProducts(products, nextDay),
  };

  return {
    renderedAt: now.getTime(),
    census: { markets: census.markets, vendors: census.vendors, menus: census.menus },
    todayLabel: todayLabel(now),
    popular: [...POPULAR],
    hero: {
      vegetables: {
        href: "/products?aisle=vegetables",
        imageUrl: vegetables?.url ?? null,
        alt: vegetables?.alt ?? "Vegetables at a market stall",
      },
      byDay: heroByDay,
    },
    clockMarkets,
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
  };
}
