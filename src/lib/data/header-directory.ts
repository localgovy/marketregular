import { chunkIds } from "@/lib/data/id-chunks";
import {
  peekDirectorySnapshot,
  shareHeaderPlaces,
  type DirectorySnapshotPeek,
} from "@/lib/data/catalog";
import { localMarkets, localSchedules, localStalls, localVendors } from "@/lib/data/local";
import type { HeaderDirectory, HeaderMenuRow } from "@/lib/header-search-rank";
import { isInjectionProbe } from "@/lib/injection-probe";
import { seasonAliasTarget } from "@/lib/listing-siblings";
import { scheduleOrigin, type FoldedSchedule } from "@/lib/season-fold";
import { createServiceClient } from "@/lib/supabase/admin";
import { UNAFFILIATED_VENDOR_SLUGS } from "@/lib/unaffiliated-vendors";
import { groupVendorHalls } from "@/lib/vendor-halls";
import type { MarketSchedule, StallRef } from "@/types/database";

const HEADER_READ_MS = 4000;

function searchFailed(): never {
  throw new Error("Could not search products");
}

function readMenuRows(data: unknown): HeaderMenuRow[] {
  if (data == null) return [];
  if (!Array.isArray(data)) searchFailed();
  return data.map((row) => {
    if (!row || typeof row !== "object") searchFailed();
    const item = row as Record<string, unknown>;
    if (
      typeof item.item_name !== "string" ||
      typeof item.vendor_name !== "string" ||
      typeof item.vendor_slug !== "string" ||
      typeof item.vendor_id !== "string"
    ) {
      searchFailed();
    }
    const menuId = typeof item.menu_id === "string" && item.menu_id.length > 0 ? item.menu_id : null;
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
      menuId,
      canBuy: item.can_buy === true,
      salePriceCents:
        typeof item.sale_price_cents === "number"
          ? item.sale_price_cents
          : item.sale_price_cents === null
            ? null
            : typeof item.price_cents === "number"
              ? item.price_cents
              : null,
      saleCategory:
        typeof item.sale_product_category === "string"
          ? item.sale_product_category
          : item.sale_product_category === null
            ? null
            : typeof item.product_category === "string"
              ? item.product_category
              : null,
      saleContainsAlcohol: menuId
        ? item.sale_contains_alcohol === true
        : item.contains_alcohol === true,
    };
  });
}

type StallHall = { market_id: string; days: number[] };

type NamedRows = {
  rows: HeaderMenuRow[];
  /** Null when the lookup did not return halls, so the stall read still runs. */
  halls: Map<string, StallHall[]> | null;
};

function parseHalls(value: unknown): StallHall[] {
  if (!Array.isArray(value)) return [];
  const halls: StallHall[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.market_id !== "string") continue;
    halls.push({ market_id: row.market_id, days: asDays(row.days) });
  }
  return halls;
}

/** Null when a returned row has no halls column. An empty list has nothing to attach. */
function hallsByVendor(data: unknown, idKey: "vendor_id" | "id"): Map<string, StallHall[]> | null {
  if (!Array.isArray(data)) return null;
  if (!data.length) return new Map();
  if (data.some((row) => !row || typeof row !== "object" || !("halls" in row))) return null;
  const halls = new Map<string, StallHall[]>();
  for (const row of data) {
    const item = row as Record<string, unknown>;
    const id = item[idKey];
    if (typeof id !== "string" || halls.has(id)) continue;
    halls.set(id, parseHalls(item.halls));
  }
  return halls;
}

async function headerMenuHits(query: string): Promise<NamedRows> {
  if (isInjectionProbe(query)) return { rows: [], halls: new Map() };
  const supabase = createServiceClient();
  if (!supabase) searchFailed();
  const { data, error } = await supabase
    .rpc("header_menu_hits", { q: query })
    .abortSignal(AbortSignal.timeout(HEADER_READ_MS));
  if (error) searchFailed();
  return { rows: readMenuRows(data), halls: hallsByVendor(data, "vendor_id") };
}

type NarrowMarket = HeaderDirectory["markets"][number];
type NarrowVendor = HeaderDirectory["vendors"][number];

function asDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((day) => (typeof day === "number" ? [day] : []));
}

function asSchedule(row: Record<string, unknown>): MarketSchedule | null {
  if (typeof row.id !== "string" || typeof row.market_id !== "string") return null;
  if (typeof row.opens_at !== "string" || typeof row.closes_at !== "string") return null;
  const weekday = typeof row.weekday === "number" ? row.weekday : Number(row.weekday);
  if (!Number.isInteger(weekday)) return null;
  return {
    id: row.id,
    market_id: row.market_id,
    weekday,
    opens_at: row.opens_at,
    closes_at: row.closes_at,
    season_start: typeof row.season_start === "string" ? row.season_start : null,
    season_end: typeof row.season_end === "string" ? row.season_end : null,
    notes: typeof row.notes === "string" ? row.notes : null,
  };
}

/** One search card. The alias's Sunday hours still count on the host market. */
function foldSeasonAliases<T extends { id: string; slug: string }>(
  markets: T[],
  schedules: MarketSchedule[],
) {
  let nextMarkets = markets;
  let nextSchedules: FoldedSchedule[] = schedules.map((row) => ({
    ...row,
    origin_market_id: scheduleOrigin(row),
  }));
  for (const market of markets) {
    const hostSlug = seasonAliasTarget(market.slug);
    if (!hostSlug) continue;
    const host = markets.find((item) => item.slug === hostSlug);
    if (!host) continue;
    nextSchedules = nextSchedules.map((row) =>
      scheduleOrigin(row) === market.id ? { ...row, market_id: host.id } : row,
    );
    nextMarkets = nextMarkets.filter((item) => item.slug !== market.slug);
  }
  return { markets: nextMarkets, schedules: nextSchedules };
}

function schedulesRecord(rows: MarketSchedule[]): Record<string, MarketSchedule[]> {
  const schedulesByMarket: Record<string, MarketSchedule[]> = {};
  for (const row of rows) {
    const list = schedulesByMarket[row.market_id] ?? [];
    list.push(row);
    schedulesByMarket[row.market_id] = list;
  }
  return schedulesByMarket;
}

function directoryFromLists(
  vendors: NarrowVendor[],
  markets: NarrowMarket[],
  stalls: StallRef[],
  schedules: MarketSchedule[],
): HeaderDirectory {
  const folded = foldSeasonAliases(markets, schedules);
  return {
    vendors,
    markets: folded.markets,
    halls: groupVendorHalls(stalls, folded.markets),
    schedulesByMarket: schedulesRecord(folded.schedules),
  };
}

function fromWarm(snap: DirectorySnapshotPeek): HeaderDirectory {
  return {
    vendors: snap.vendors.map((vendor) => ({
      id: vendor.id,
      slug: vendor.slug,
      name: vendor.name,
      logo_url: vendor.logo_url,
    })),
    markets: snap.markets.map((market) => ({
      id: market.id,
      slug: market.slug,
      name: market.name,
      city: market.city,
      province: market.province,
      logo_url: market.logo_url,
    })),
    halls: snap.halls,
    schedulesByMarket: snap.schedulesByMarket,
  };
}

function fromLocal(): HeaderDirectory {
  const markets = localMarkets().map((market) => ({
    id: market.id,
    slug: market.slug,
    name: market.name,
    city: market.city,
    province: market.province,
    logo_url: market.logo_url,
  }));
  const vendors = localVendors()
    .filter((vendor) => localStalls().some((stall) => stall.id === vendor.id) || UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug))
    .map((vendor) => ({
      id: vendor.id,
      slug: vendor.slug,
      name: vendor.name,
      logo_url: vendor.logo_url,
    }));
  return directoryFromLists(vendors, markets, localStalls(), localSchedules());
}

async function selectChunks<T>(
  ids: readonly string[],
  run: (slice: string[]) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
): Promise<T[]> {
  if (!ids.length) return [];
  const pages = await Promise.all(
    chunkIds(ids).map(async (slice) => {
      const { data, error } = await run(slice);
      if (error) searchFailed();
      return data ?? [];
    }),
  );
  return pages.flat();
}

function readMarkets(data: unknown): NarrowMarket[] {
  if (!Array.isArray(data)) searchFailed();
  const markets: NarrowMarket[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      typeof item.slug !== "string" ||
      typeof item.name !== "string" ||
      typeof item.city !== "string" ||
      typeof item.province !== "string"
    ) {
      continue;
    }
    markets.push({
      id: item.id,
      slug: item.slug,
      name: item.name,
      city: item.city,
      province: item.province,
      logo_url: typeof item.logo_url === "string" ? item.logo_url : null,
    });
  }
  return markets;
}

function readVendors(data: unknown): NarrowVendor[] {
  if (!Array.isArray(data)) searchFailed();
  const vendors: NarrowVendor[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.slug !== "string" || typeof item.name !== "string") {
      continue;
    }
    vendors.push({
      id: item.id,
      slug: item.slug,
      name: item.name,
      logo_url: typeof item.logo_url === "string" ? item.logo_url : null,
    });
  }
  return vendors;
}

async function loadSchedules(): Promise<MarketSchedule[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("published_schedules")
    .select("id, market_id, weekday, opens_at, closes_at, season_start, season_end, notes")
    .limit(1000)
    .abortSignal(AbortSignal.timeout(HEADER_READ_MS));
  if (error || !Array.isArray(data)) searchFailed();
  return data.flatMap((row) => {
    const schedule = asSchedule(row as Record<string, unknown>);
    return schedule ? [schedule] : [];
  });
}

type HeaderPlaces = { markets: NarrowMarket[]; schedules: MarketSchedule[] };

async function loadMarkets(): Promise<NarrowMarket[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("published_markets")
    .select("id, slug, name, city, province, logo_url")
    .limit(1000)
    .abortSignal(AbortSignal.timeout(HEADER_READ_MS));
  if (error) searchFailed();
  return readMarkets(data);
}

async function loadHeaderPlaces(): Promise<HeaderPlaces> {
  const [markets, schedules] = await Promise.all([loadMarkets(), loadSchedules()]);
  return { markets, schedules };
}

type VendorPack = { vendors: NarrowVendor[]; halls: Map<string, StallHall[]> | null };

async function loadVendorHits(query: string): Promise<VendorPack> {
  const supabase = createServiceClient();
  if (!supabase) return { vendors: [], halls: new Map() };
  const { data, error } = await supabase
    .rpc("header_vendor_hits", { q: query })
    .limit(1000)
    .abortSignal(AbortSignal.timeout(HEADER_READ_MS));
  if (error) searchFailed();
  return { vendors: readVendors(data), halls: hallsByVendor(data, "id") };
}

function combinedHalls(
  menuHalls: Map<string, StallHall[]> | null,
  vendorHalls: Map<string, StallHall[]> | null,
): Map<string, StallHall[]> | null {
  if (!menuHalls || !vendorHalls) return null;
  const halls = new Map(vendorHalls);
  for (const [id, rows] of menuHalls) {
    if (!halls.has(id)) halls.set(id, rows);
  }
  return halls;
}

function stallsFromHalls(halls: Map<string, StallHall[]>): StallRef[] {
  const stalls: StallRef[] = [];
  for (const [vendorId, rows] of halls) {
    for (const hall of rows) {
      stalls.push({
        id: vendorId,
        name: "",
        slug: "",
        market_id: hall.market_id,
        stall: null,
        days: hall.days,
      });
    }
  }
  return stalls;
}

/**
 * Name matches and the halls those stalls use. Does not sort the directory
 * or load every vendor. Menu vendor ids fill halls the name lookup did not return.
 */
export async function loadColdHeaderDirectory(
  query: string,
  menuVendorIds: readonly string[],
): Promise<HeaderDirectory> {
  if (!createServiceClient()) return fromLocal();
  const [menu, vendors, places] = await Promise.all([
    headerMenuHits(query),
    loadVendorHits(query),
    shareHeaderPlaces(loadHeaderPlaces),
  ]);
  return finishCold(vendors, places, menuVendorIds, menu.halls);
}

/** Menu rows plus the halls and names the header ranks. Uses a warm snapshot when this process already has one. */
export async function loadHeaderSearchInputs(query: string): Promise<{
  directory: HeaderDirectory;
  menuRows: HeaderMenuRow[];
}> {
  const warm = peekDirectorySnapshot();
  if (warm) {
    const menu = await headerMenuHits(query);
    return { directory: fromWarm(warm), menuRows: menu.rows };
  }
  if (!createServiceClient()) {
    const menu = await headerMenuHits(query);
    return { directory: fromLocal(), menuRows: menu.rows };
  }
  const [menu, vendors, places] = await Promise.all([
    headerMenuHits(query),
    loadVendorHits(query),
    shareHeaderPlaces(loadHeaderPlaces),
  ]);
  const directory = await finishCold(vendors, places, menu.rows.map((row) => row.vendor_id), menu.halls);
  return { directory, menuRows: menu.rows };
}

async function finishCold(
  vendors: VendorPack,
  places: HeaderPlaces,
  menuVendorIds: readonly string[],
  menuHalls: Map<string, StallHall[]> | null,
): Promise<HeaderDirectory> {
  const halls = combinedHalls(menuHalls, vendors.halls);
  if (halls) {
    return directoryFromLists(vendors.vendors, places.markets, stallsFromHalls(halls), places.schedules);
  }
  const supabase = createServiceClient();
  if (!supabase) return fromLocal();
  const vendorIds = [...new Set([...vendors.vendors.map((vendor) => vendor.id), ...menuVendorIds])];
  const stallRows = await selectChunks<Record<string, unknown>>(vendorIds, (slice) =>
    supabase
      .from("published_stalls")
      .select("market_id, vendor_id, stall, days, vendor_name, vendor_slug")
      .in("vendor_id", slice)
      .abortSignal(AbortSignal.timeout(HEADER_READ_MS)),
  );
  const stalls: StallRef[] = [];
  for (const row of stallRows) {
    if (typeof row.vendor_id !== "string" || typeof row.market_id !== "string") continue;
    stalls.push({
      id: row.vendor_id,
      name: typeof row.vendor_name === "string" ? row.vendor_name : "",
      slug: typeof row.vendor_slug === "string" ? row.vendor_slug : "",
      market_id: row.market_id,
      stall: typeof row.stall === "string" ? row.stall : null,
      days: asDays(row.days),
    });
  }
  return directoryFromLists(vendors.vendors, places.markets, stalls, places.schedules);
}
