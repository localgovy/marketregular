import { chunkIds } from "@/lib/data/id-chunks";
import {
  peekDirectorySnapshot,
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

async function headerMenuHits(query: string): Promise<HeaderMenuRow[]> {
  if (isInjectionProbe(query)) return [];
  const supabase = createServiceClient();
  if (!supabase) searchFailed();
  const { data, error } = await supabase
    .rpc("header_menu_hits", { q: query })
    .abortSignal(AbortSignal.timeout(HEADER_READ_MS));
  if (error) searchFailed();
  return readMenuRows(data);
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

type ColdNames = { markets: NarrowMarket[]; vendors: NarrowVendor[] };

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

async function loadColdNames(query: string): Promise<ColdNames> {
  const supabase = createServiceClient();
  if (!supabase) return { markets: [], vendors: [] };
  const [markets, vendors] = await Promise.all([
    supabase
      .from("published_markets")
      .select("id, slug, name, city, province, logo_url")
      .limit(1000)
      .abortSignal(AbortSignal.timeout(HEADER_READ_MS)),
    supabase
      .rpc("header_vendor_hits", { q: query })
      .limit(1000)
      .abortSignal(AbortSignal.timeout(HEADER_READ_MS)),
  ]);
  if (markets.error || vendors.error) searchFailed();
  return { markets: readMarkets(markets.data), vendors: readVendors(vendors.data) };
}

/**
 * Name matches and the halls those stalls use. Does not sort the directory
 * or load every vendor. Callers pass menu vendor ids so product halls are included.
 */
export async function loadColdHeaderDirectory(
  query: string,
  menuVendorIds: readonly string[],
): Promise<HeaderDirectory> {
  if (!createServiceClient()) return fromLocal();
  const [names, schedules] = await Promise.all([loadColdNames(query), loadSchedules()]);
  return finishCold(names, menuVendorIds, schedules);
}

/** Menu rows plus the halls and names the header ranks. Uses a warm snapshot when this process already has one. */
export async function loadHeaderSearchInputs(query: string): Promise<{
  directory: HeaderDirectory;
  menuRows: HeaderMenuRow[];
}> {
  const warm = peekDirectorySnapshot();
  if (warm) {
    const menuRows = await headerMenuHits(query);
    return { directory: fromWarm(warm), menuRows };
  }
  if (!createServiceClient()) {
    const menuRows = await headerMenuHits(query);
    return { directory: fromLocal(), menuRows };
  }
  const [menuRows, names, schedules] = await Promise.all([
    headerMenuHits(query),
    loadColdNames(query),
    loadSchedules(),
  ]);
  const vendorIds = [...new Set(menuRows.map((row) => row.vendor_id))];
  const directory = await finishCold(names, vendorIds, schedules);
  return { directory, menuRows };
}

async function finishCold(
  names: ColdNames,
  menuVendorIds: readonly string[],
  schedules: MarketSchedule[],
): Promise<HeaderDirectory> {
  const supabase = createServiceClient();
  if (!supabase) return fromLocal();
  const vendorIds = [...new Set([...names.vendors.map((vendor) => vendor.id), ...menuVendorIds])];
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
  return directoryFromLists(names.vendors, names.markets, stalls, schedules);
}
