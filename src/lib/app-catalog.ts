import "server-only";

import { createServiceClient } from "@/lib/supabase/admin";
import { searchProducts } from "@/lib/data/product-search";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import { reservesAtStall } from "@/lib/product-hits";
import { FOOD_CATEGORIES } from "@/lib/product-categories";
import { provinceTz } from "@/lib/constants";
import { isMarketOpen, isOpenOnWeekday, zonedParts, type ScheduleRow } from "@/lib/schedule";
import { LAUNCH_TZ } from "@/lib/launch";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE = 1000;
const DIRECTORY_TTL_MS = 30_000;

export type AppSchedule = {
  weekday: number;
  opensAt: string;
  closesAt: string;
  seasonStart: string | null;
  seasonEnd: string | null;
  notes: string | null;
};

export type AppMarket = {
  id: string;
  slug: string;
  name: string;
  city: string;
  address: string;
  province: string;
  lat: number;
  lng: number;
  logoUrl: string | null;
  tags: string[];
  schedules: AppSchedule[];
};

export type AppStall = {
  vendorSlug: string;
  vendorName: string;
  logoUrl: string | null;
  stall: string | null;
  days: number[];
};

export type AppMenuLine = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number | null;
  category: string | null;
  imageUrl: string | null;
  section: string | null;
  canBuy: boolean;
  reserve: boolean;
  pickup: boolean;
  preorder: boolean;
};

export type AppProduct = {
  menuItemId: string | null;
  itemName: string;
  priceCents: number | null;
  vendorName: string;
  vendorSlug: string;
  imageUrl: string | null;
  logoUrl: string | null;
  badge: string | null;
  reserve: boolean;
  canBuy: boolean;
  pickup: boolean;
  preorder: boolean;
  marketId: string | null;
  marketSlug: string | null;
  marketName: string | null;
};

type MarketRow = {
  id: string;
  slug: string;
  name: string;
  about: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
  logo_url: string | null;
  tags: string[] | null;
};

type ScheduleDb = {
  market_id: string;
  weekday: number;
  opens_at: string;
  closes_at: string;
  season_start: string | null;
  season_end: string | null;
  notes: string | null;
};

type Directory = {
  at: number;
  markets: MarketRow[];
  schedules: Map<string, AppSchedule[]>;
};

let directoryCache: Directory | null = null;

function text(value: unknown, max = 200) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function httpsUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (!url.startsWith("https://") || url.length > 500 || url.includes(" ")) return null;
  return url;
}

function tagsOf(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length < 40).slice(0, 24);
}

function daysOf(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort(
    (a, b) => a - b,
  );
}

function asSchedule(row: ScheduleDb): AppSchedule {
  return {
    weekday: row.weekday,
    opensAt: row.opens_at.slice(0, 8),
    closesAt: row.closes_at.slice(0, 8),
    seasonStart: text(row.season_start, 5),
    seasonEnd: text(row.season_end, 5),
    notes: text(row.notes, 160),
  };
}

function toScheduleRow(row: AppSchedule): ScheduleRow {
  return {
    weekday: row.weekday,
    opens_at: row.opensAt,
    closes_at: row.closesAt,
    season_start: row.seasonStart,
    season_end: row.seasonEnd,
    notes: row.notes,
  };
}

async function pageAll<T>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
) {
  const rows: T[] = [];
  for (let from = 0; from < 8000; from += PAGE) {
    const { data, error } = await load(from, from + PAGE - 1);
    if (error) throw new Error("Could not load the directory");
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

async function loadDirectory(): Promise<Directory> {
  if (directoryCache && Date.now() - directoryCache.at < DIRECTORY_TTL_MS) return directoryCache;
  const db = createServiceClient();
  if (!db) throw new Error("Directory is not available");
  const [markets, schedules] = await Promise.all([
    pageAll<MarketRow>((from, to) =>
      db
        .from("published_markets")
        .select("id, slug, name, about, address, city, province, postal_code, lat, lng, logo_url, tags")
        .order("name")
        .range(from, to),
    ),
    pageAll<ScheduleDb>((from, to) =>
      db
        .from("published_schedules")
        .select("market_id, weekday, opens_at, closes_at, season_start, season_end, notes")
        .range(from, to),
    ),
  ]);
  const byMarket = new Map<string, AppSchedule[]>();
  for (const row of schedules) {
    if (typeof row.market_id !== "string" || typeof row.opens_at !== "string" || typeof row.closes_at !== "string") continue;
    if (!Number.isInteger(row.weekday)) continue;
    const list = byMarket.get(row.market_id) ?? [];
    list.push(asSchedule(row));
    byMarket.set(row.market_id, list);
  }
  directoryCache = { at: Date.now(), markets, schedules: byMarket };
  return directoryCache;
}

function marketCard(row: MarketRow, schedules: AppSchedule[]): AppMarket | null {
  if (typeof row.lat !== "number" || typeof row.lng !== "number") return null;
  if (!SLUG.test(row.slug)) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    city: text(row.city, 80) ?? "",
    address: text(row.address, 160) ?? "",
    province: text(row.province, 8) ?? "ON",
    lat: row.lat,
    lng: row.lng,
    logoUrl: httpsUrl(row.logo_url),
    tags: tagsOf(row.tags),
    schedules,
  };
}

function kmBetween(lat: number, lng: number, otherLat: number, otherLng: number) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(otherLat - lat);
  const dLng = toRad(otherLng - lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat)) * Math.cos(toRad(otherLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export async function listAppMarkets(query: {
  q?: string;
  weekday?: number | null;
  open?: boolean;
  lat?: number | null;
  lng?: number | null;
  limit?: number;
}) {
  const directory = await loadDirectory();
  const needle = (query.q ?? "").trim().toLowerCase();
  const limit = Math.min(80, Math.max(1, query.limit ?? 60));
  const now = new Date();
  const rows = directory.markets.flatMap((row) => {
    const schedules = directory.schedules.get(row.id) ?? [];
    const card = marketCard(row, schedules);
    if (!card) return [];
    if (needle) {
      const hay = `${card.name} ${card.city} ${card.address}`.toLowerCase();
      if (!hay.includes(needle)) return [];
    }
    const scheduleRows = schedules.map(toScheduleRow);
    if (query.open && !isMarketOpen(scheduleRows, card.province, now)) return [];
    if (query.weekday != null && !isOpenOnWeekday(scheduleRows, query.weekday, provinceTz(card.province), now)) {
      return [];
    }
    return [card];
  });
  if (query.lat != null && query.lng != null) {
    const lat = query.lat;
    const lng = query.lng;
    rows.sort((a, b) => kmBetween(lat, lng, a.lat, a.lng) - kmBetween(lat, lng, b.lat, b.lng));
  } else {
    rows.sort((a, b) => a.name.localeCompare(b.name, "en"));
  }
  return rows.slice(0, limit);
}

export async function getAppMarket(slug: string) {
  if (!SLUG.test(slug)) return null;
  const directory = await loadDirectory();
  const row = directory.markets.find((market) => market.slug === slug);
  if (!row) return null;
  const schedules = directory.schedules.get(row.id) ?? [];
  const card = marketCard(row, schedules);
  if (!card) return null;
  const db = createServiceClient();
  if (!db) return null;
  const { data: stalls, error } = await db
    .from("published_stalls")
    .select("vendor_id, vendor_slug, vendor_name, stall, days")
    .eq("market_id", row.id)
    .limit(400);
  if (error) throw new Error("Could not load that market");
  const vendorIds = [...new Set((stalls ?? []).map((stall) => stall.vendor_id).filter((id): id is string => typeof id === "string"))];
  const logos = new Map<string, string | null>();
  if (vendorIds.length) {
    const { data: vendors } = await db.from("published_vendors").select("id, logo_url").in("id", vendorIds);
    for (const vendor of vendors ?? []) {
      if (typeof vendor.id === "string") logos.set(vendor.id, httpsUrl(vendor.logo_url));
    }
  }
  const roster: AppStall[] = (stalls ?? []).flatMap((stall) => {
    if (typeof stall.vendor_slug !== "string" || !SLUG.test(stall.vendor_slug)) return [];
    if (typeof stall.vendor_name !== "string") return [];
    return [
      {
        vendorSlug: stall.vendor_slug,
        vendorName: stall.vendor_name,
        logoUrl: typeof stall.vendor_id === "string" ? logos.get(stall.vendor_id) ?? null : null,
        stall: text(stall.stall, 80),
        days: daysOf(stall.days),
      },
    ];
  });
  roster.sort((a, b) => a.vendorName.localeCompare(b.vendorName, "en"));
  return {
    ...card,
    about: text(row.about, 2000),
    postalCode: text(row.postal_code, 12),
    stalls: roster,
  };
}

function menuLine(row: {
  id: string;
  name: string;
  description?: string | null;
  price_cents: number | null;
  product_category: string | null;
  image_url?: string | null;
  menu_section?: string | null;
  can_buy?: boolean;
  contains_alcohol?: boolean;
  offer_pickup?: boolean;
  offer_preorder?: boolean;
}): AppMenuLine {
  const category = text(row.product_category, 80);
  const reserve = reservesAtStall(category, row.contains_alcohol === true);
  const price = typeof row.price_cents === "number" ? row.price_cents : null;
  return {
    id: row.id,
    name: row.name,
    description: text(row.description, 400),
    priceCents: price,
    category,
    imageUrl: menuItemPhotoUrl(row.image_url, row.id),
    section: text(row.menu_section, 80),
    canBuy: row.can_buy === true && !reserve,
    reserve: row.can_buy === true && reserve,
    pickup: row.offer_pickup === true,
    preorder: row.offer_preorder === true,
  };
}

export async function getAppVendor(slug: string) {
  if (!SLUG.test(slug)) return null;
  const db = createServiceClient();
  if (!db) return null;
  const { data: vendor, error } = await db
    .from("published_vendors")
    .select("id, slug, name, about, logo_url, tags")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error("Could not load that vendor");
  if (!vendor || typeof vendor.id !== "string") return null;
  const directory = await loadDirectory();
  const [{ data: stalls }, { data: menus, error: menuError }] = await Promise.all([
    db.from("published_stalls").select("market_id, market_slug, market_name, days").eq("vendor_id", vendor.id).limit(40),
    db
      .from("published_menus")
      .select(
        "id, name, description, price_cents, product_category, image_url, menu_section, menu_section_order, can_buy, contains_alcohol, offer_pickup, offer_preorder",
      )
      .eq("vendor_id", vendor.id)
      .order("menu_section_order", { ascending: true })
      .limit(200),
  ]);
  if (menuError) throw new Error("Could not load that menu");
  const markets = (stalls ?? []).flatMap((stall) => {
    if (typeof stall.market_slug !== "string" || typeof stall.market_id !== "string") return [];
    const hall = directory.markets.find((market) => market.id === stall.market_id);
    if (!hall) return [];
    const card = marketCard(hall, directory.schedules.get(hall.id) ?? []);
    if (!card) return [];
    return [{ ...card, days: daysOf(stall.days) }];
  });
  const menu = (menus ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    return [menuLine(row)];
  });
  return {
    id: vendor.id,
    slug: vendor.slug as string,
    name: vendor.name as string,
    about: text(vendor.about, 2000),
    logoUrl: httpsUrl(vendor.logo_url),
    tags: tagsOf(vendor.tags),
    markets,
    menu,
  };
}

const FOOD = new Set<string>(FOOD_CATEGORIES);

export async function searchAppProducts(query: { q?: string; category?: string; open?: boolean }) {
  const db = createServiceClient();
  if (!db) return { products: [] as AppProduct[], vendors: [] as Array<{ slug: string; name: string; logoUrl: string | null }> };
  const q = (query.q ?? "").trim();
  const category = query.category && FOOD.has(query.category) ? query.category : "";
  let products: AppProduct[] = [];
  if (q.length >= 2) {
    const hits = await searchProducts({ q, openToday: query.open });
    products = await attachMenuIds(hits);
  } else if (category) {
    products = await productsInCategory(category, Boolean(query.open));
  }
  const vendors = q.length >= 2 ? await vendorsNamed(q) : [];
  return { products, vendors };
}

async function vendorsNamed(q: string) {
  const db = createServiceClient();
  if (!db) return [];
  const needle = q.replace(/[%_\\]/g, "").slice(0, 80);
  if (needle.length < 2) return [];
  const { data } = await db
    .from("published_vendors")
    .select("slug, name, logo_url")
    .ilike("name", `%${needle}%`)
    .order("name")
    .limit(40);
  return (data ?? []).flatMap((row) => {
    if (typeof row.slug !== "string" || typeof row.name !== "string" || !SLUG.test(row.slug)) return [];
    return [{ slug: row.slug, name: row.name, logoUrl: httpsUrl(row.logo_url) }];
  });
}

type HitLike = {
  itemName: string;
  category: string | null;
  productSlug: string | null;
  priceCents: number | null;
  vendorName: string;
  vendorSlug: string;
  logoUrl: string | null;
  badge: string | null;
  imageUrl: string | null;
  markets: Array<{ name: string; slug: string }>;
};

async function attachMenuIds(hits: HitLike[]): Promise<AppProduct[]> {
  const db = createServiceClient();
  if (!db || !hits.length) return [];
  const directory = await loadDirectory();
  const slugs = [...new Set(hits.map((hit) => hit.vendorSlug))];
  const { data: vendors } = await db.from("published_vendors").select("id, slug").in("slug", slugs);
  const idBySlug = new Map<string, string>();
  for (const vendor of vendors ?? []) {
    if (typeof vendor.slug === "string" && typeof vendor.id === "string") idBySlug.set(vendor.slug, vendor.id);
  }
  const ids = [...idBySlug.values()];
  const { data: menus } = ids.length
    ? await db
        .from("published_menus")
        .select("id, vendor_id, name, price_cents, product_slug, product_category, can_buy, contains_alcohol, offer_pickup, offer_preorder, image_url")
        .in("vendor_id", ids)
        .limit(1000)
    : { data: [] };
  return hits.map((hit) => {
    const vendorId = idBySlug.get(hit.vendorSlug);
    const menu = (menus ?? []).find((row) => {
      if (row.vendor_id !== vendorId || row.name !== hit.itemName) return false;
      if (hit.productSlug && row.product_slug === hit.productSlug) return true;
      return row.price_cents === hit.priceCents || hit.priceCents == null;
    });
    const line = menu && typeof menu.id === "string" && typeof menu.name === "string" ? menuLine(menu) : null;
    const marketSlug = hit.markets[0]?.slug ?? null;
    const hall = marketSlug ? directory.markets.find((market) => market.slug === marketSlug) : null;
    return {
      menuItemId: line?.id ?? null,
      itemName: hit.itemName,
      priceCents: line?.reserve ? line.priceCents : hit.priceCents,
      vendorName: hit.vendorName,
      vendorSlug: hit.vendorSlug,
      imageUrl: line?.imageUrl ?? hit.imageUrl,
      logoUrl: hit.logoUrl,
      badge: hit.badge,
      reserve: line?.reserve ?? false,
      canBuy: line?.canBuy ?? false,
      pickup: line?.pickup ?? false,
      preorder: line?.preorder ?? false,
      marketId: hall?.id ?? null,
      marketSlug,
      marketName: hit.markets[0]?.name ?? null,
    };
  });
}

async function productsInCategory(category: string, open: boolean): Promise<AppProduct[]> {
  const db = createServiceClient();
  if (!db) return [];
  const { data: menus } = await db
    .from("published_menus")
    .select("id, vendor_id, name, price_cents, product_slug, product_category, can_buy, contains_alcohol, offer_pickup, offer_preorder, image_url")
    .eq("product_category", category)
    .limit(40);
  const vendorIds = [...new Set((menus ?? []).map((row) => row.vendor_id).filter((id): id is string => typeof id === "string"))];
  if (!vendorIds.length) return [];
  const [{ data: vendors }, { data: stalls }] = await Promise.all([
    db.from("published_vendors").select("id, slug, name, logo_url").in("id", vendorIds),
    db.from("published_stalls").select("vendor_id, market_slug, market_name, days").in("vendor_id", vendorIds),
  ]);
  const directory = await loadDirectory();
  const now = new Date();
  return (menus ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.vendor_id !== "string") return [];
    const vendor = (vendors ?? []).find((item) => item.id === row.vendor_id);
    if (!vendor || typeof vendor.slug !== "string" || typeof vendor.name !== "string") return [];
    const places = (stalls ?? []).filter((stall) => stall.vendor_id === row.vendor_id);
    const openPlace = places.find((stall) => {
      const hall = directory.markets.find((market) => market.slug === stall.market_slug);
      if (!hall) return false;
      const days = daysOf(stall.days);
      const weekday = zonedParts(now, LAUNCH_TZ).weekday;
      if (!days.includes(weekday)) return false;
      return isMarketOpen(directory.schedules.get(hall.id)?.map(toScheduleRow) ?? [], hall.province ?? "ON", now);
    });
    if (open && !openPlace) return [];
    const place = openPlace ?? places[0];
    const hall = place ? directory.markets.find((market) => market.slug === place.market_slug) : null;
    const line = menuLine(row);
    return [
      {
        menuItemId: line.id,
        itemName: line.name,
        priceCents: line.reserve ? null : line.priceCents,
        vendorName: vendor.name,
        vendorSlug: vendor.slug,
        imageUrl: line.imageUrl,
        logoUrl: httpsUrl(vendor.logo_url),
        badge: openPlace ? "Open now" : null,
        reserve: line.reserve,
        canBuy: line.canBuy,
        pickup: line.pickup,
        preorder: line.preorder,
        marketId: hall?.id ?? null,
        marketSlug: typeof place?.market_slug === "string" ? place.market_slug : null,
        marketName: typeof place?.market_name === "string" ? place.market_name : null,
      },
    ];
  });
}

export async function lookupAppSaves(marketSlugs: string[], vendorSlugs: string[]) {
  const markets = marketSlugs.filter((slug) => SLUG.test(slug)).slice(0, 80);
  const vendors = vendorSlugs.filter((slug) => SLUG.test(slug)).slice(0, 80);
  const directory = await loadDirectory();
  const marketCards = directory.markets.flatMap((row) => {
    if (!markets.includes(row.slug)) return [];
    const card = marketCard(row, directory.schedules.get(row.id) ?? []);
    return card ? [card] : [];
  });
  const db = createServiceClient();
  if (!db || !vendors.length) return { markets: marketCards, vendors: [] as AppVendorCard[] };
  const { data: rows } = await db.from("published_vendors").select("id, slug, name, logo_url").in("slug", vendors);
  const ids = (rows ?? []).map((row) => row.id).filter((id): id is string => typeof id === "string");
  const { data: stalls } = ids.length
    ? await db.from("published_stalls").select("vendor_id, market_slug, days").in("vendor_id", ids).limit(400)
    : { data: [] };
  const cards: AppVendorCard[] = (rows ?? []).flatMap((vendor) => {
    if (typeof vendor.slug !== "string" || typeof vendor.name !== "string" || typeof vendor.id !== "string") return [];
    const halls = (stalls ?? []).flatMap((stall) => {
      if (stall.vendor_id !== vendor.id || typeof stall.market_slug !== "string") return [];
      const hall = directory.markets.find((market) => market.slug === stall.market_slug);
      if (!hall) return [];
      const card = marketCard(hall, directory.schedules.get(hall.id) ?? []);
      if (!card) return [];
      return [{ slug: card.slug, name: card.name, province: card.province, days: daysOf(stall.days), schedules: card.schedules }];
    });
    return [{ slug: vendor.slug, name: vendor.name, logoUrl: httpsUrl(vendor.logo_url), markets: halls }];
  });
  return { markets: marketCards, vendors: cards };
}

export type AppVendorCard = {
  slug: string;
  name: string;
  logoUrl: string | null;
  markets: Array<{
    slug: string;
    name: string;
    province: string;
    days: number[];
    schedules: AppSchedule[];
  }>;
};
