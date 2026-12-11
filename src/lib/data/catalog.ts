import { unstable_cache } from "next/cache";
import { cache } from "react";
import { isSupabaseConfigured, provinceTz } from "@/lib/constants";
import {
  DIRECTORY_CACHE_BUDGET,
  DIRECTORY_DATA_REVALIDATE_SECONDS,
  DIRECTORY_FETCH_CAP,
  DIRECTORY_REVALIDATE_SECONDS,
  DIRECTORY_TAG,
  PUBLISHED_ROWS_REVALIDATE_SECONDS,
  budgetRangeResult,
  chunkBySerializedSize,
  joinDirectoryPages,
  loadBudgetedRange,
  rangesForCount,
  serializedBytes,
  windowFromSample,
  type BudgetedRange,
} from "@/lib/directory-cache";
import {
  isProductionBuild,
  readMarketBuildSlice,
  readVendorBuildSlice,
  registerBuildDirectoryLoader,
  requireBuildSnapshot,
  type BuildSnapshot,
  type MarketBuildSlice,
} from "@/lib/data/build-snapshot";
import { selectInChunks } from "@/lib/data/id-chunks";
import {
  LISTING_REVIEW_CAP,
  MARKET_POST_CAP,
  REVIEW_CHUNK,
  VENDOR_POST_CAP,
} from "@/lib/data/snapshot-select";
import {
  MENU_PUBLIC,
  MENU_PUBLIC_FLAT,
  MENU_PUBLIC_PHOTO,
  stripContainsAlcohol,
  stripMenuCategory,
} from "@/lib/data/published-menu-select";
import { DIRECTORY_CENSUS_ID } from "@/lib/launch";
import {
  localFeatured,
  localMarketBySlug,
  localMarkets,
  localMenuCount,
  localMenuVendorIds,
  localSchedules,
  localSearch,
  localStalls,
  localTablePeek,
  localVendorBySlug,
  localVendors,
} from "@/lib/data/local";
import {
  applyDirectoryTags,
  filterMarketsByAreas,
  parseDirectorySort,
  placeAreasForMarkets,
  queryNamesHall,
  scopeVendorsToMarkets,
  searchWeekdays,
  slugsForPlaceQuery,
  unionById,
} from "@/lib/find-paths";
import { directoryInitialProps } from "@/lib/directory-page";
import { sortDirectoryMarkets, sortDirectoryVendors } from "@/lib/directory-sort";
import { countryTagsFromQuery, withVendorCountryTags } from "@/lib/country-tags";
import { productTagsFromQuery, isProductNounQuery, withVendorProductTags } from "@/lib/vendor-tags";
import { textListsName } from "@/lib/header-match";
import { preferQueryNameHits, hallsHostingNameHits } from "@/lib/search-rank";
import { isMarketOpen, isOpenOnWeekday } from "@/lib/schedule";
import { mergeReviews, reviewFromPost, reviewFromReview } from "@/lib/floor-note";
import { withListingStats } from "@/lib/listing-score";
import type { ListingContactFields } from "@/lib/listing-substance";
import { loadMyProfile } from "@/lib/my-profile";
import { createServiceClient } from "@/lib/supabase/admin";
import { createPublicSupabaseClient } from "@/lib/supabase/public";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { groupVendorHalls, withVendorHalls } from "@/lib/vendor-halls";
import { isSeasonAlias, seasonAliasTarget } from "@/lib/listing-siblings";
import { scheduleOrigin, type FoldedSchedule } from "@/lib/season-fold";
import { UNAFFILIATED_VENDOR_SLUGS } from "@/lib/unaffiliated-vendors";
import { publishesVendorRoster } from "@/lib/vendor-roster";
import { menuItemPhotoUrl, publishedMenuSelectMissingPhoto } from "@/lib/menu-item-photo-url";
import { publishedMenuSelectMissingSections } from "@/lib/menu-sections";
import type {
  FloorItem,
  Market,
  MarketDetail,
  MarketSchedule,
  MenuItem,
  Post,
  Profile,
  Review,
  SearchFilters,
  StallRef,
  Vendor,
  VendorDetail,
  VendorHall,
} from "@/types/database";

async function db() {
  if (!isSupabaseConfigured()) return null;
  return createServerSupabaseClient();
}

/** Published directory views. Service role only; the anon key cannot read these tables. */
function publicDb() {
  return createServiceClient();
}

/** Posts and reviews stay on the anon key so row policies still hide flagged notes. */
function visitorDb() {
  return createPublicSupabaseClient();
}

/** Notes on a listing page. The live list renders this many; the header score is rating_avg. */
const LISTING_NOTE_CAP = LISTING_REVIEW_CAP;
const REVIEW_ID_CHUNK = REVIEW_CHUNK;

/** Private columns stay off these views. Contact is get_listing_contact, service role only. */
const MARKET_PUBLIC =
  "id, slug, name, about, address, city, province, postal_code, lat, lng, geofence_radius_m, website, tags, status, featured, created_at, updated_at, logo_url, review_count, rating_avg, instagram, tiktok, facebook";
const VENDOR_PUBLIC =
  "id, slug, name, about, website, tags, status, created_at, updated_at, logo_url, review_count, rating_avg, instagram, tiktok, facebook";
/** `research_notes` is sourcing detail for admin, not visitor copy — never selected here. */
const SCHEDULE_PUBLIC =
  "id, market_id, weekday, opens_at, closes_at, season_start, season_end, notes";
const POST_PUBLIC = "id, user_id, market_id, body, photos, flagged, created_at";
const REVIEW_PUBLIC = "id, user_id, market_id, vendor_id, rating, body, flagged, created_at";
const STALL_PUBLIC = "market_id, vendor_id, stall, days";

type DirectoryClient = NonNullable<ReturnType<typeof createServiceClient>>;
type PublishedMenuSelect = string;

function menuSelectMissingCategory(error: { message?: string; code?: string } | null | undefined) {
  if (!error) return false;
  const message = (error.message ?? "").toLowerCase();
  if (!message.includes("product_category") && !message.includes("product_slug")) return false;
  const code = (error.code ?? "").toUpperCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("schema cache") ||
    message.includes("could not find")
  );
}

let publishedMenuSelect: PublishedMenuSelect | null = null;
let publishedMenuSelectProbe: Promise<PublishedMenuSelect> | null = null;

async function probePublishedMenuSelect(supabase: DirectoryClient): Promise<PublishedMenuSelect | null> {
  try {
    const photo = await supabase.from("published_menus").select("image_url").limit(1);
    if (!photo.error) return MENU_PUBLIC_PHOTO;
    if (!publishedMenuSelectMissingPhoto(photo.error)) return null;
    const result = await supabase.from("published_menus").select("menu_section").limit(1);
    if (result.error && !publishedMenuSelectMissingSections(result.error)) return null;
    return publishedMenuSelectMissingSections(result.error) ? MENU_PUBLIC_FLAT : MENU_PUBLIC;
  } catch {
    return null;
  }
}

function resolvePublishedMenuSelect(supabase: DirectoryClient) {
  if (publishedMenuSelect) return Promise.resolve(publishedMenuSelect);
  if (!publishedMenuSelectProbe) {
    publishedMenuSelectProbe = probePublishedMenuSelect(supabase).then((columns) => {
      if (columns) {
        publishedMenuSelect = columns;
        return columns;
      }
      publishedMenuSelectProbe = null;
      return MENU_PUBLIC_PHOTO;
    });
  }
  return publishedMenuSelectProbe;
}

async function selectPublishedMenusForVendor(supabase: DirectoryClient, vendorId: string) {
  const columns = await resolvePublishedMenuSelect(supabase);
  const result = await supabase.from("published_menus").select(columns).eq("vendor_id", vendorId);
  if (result.error && columns === MENU_PUBLIC_PHOTO && publishedMenuSelectMissingPhoto(result.error)) {
    publishedMenuSelect = MENU_PUBLIC;
    return selectPublishedMenusForVendor(supabase, vendorId);
  }
  if (
    result.error &&
    columns === MENU_PUBLIC &&
    publishedMenuSelectMissingSections(result.error)
  ) {
    publishedMenuSelect = MENU_PUBLIC_FLAT;
    return selectPublishedMenusForVendor(supabase, vendorId);
  }
  if (result.error && (result.error.message ?? "").toLowerCase().includes("contains_alcohol")) {
    publishedMenuSelect = stripContainsAlcohol(columns);
    return selectPublishedMenusForVendor(supabase, vendorId);
  }
  if (result.error && menuSelectMissingCategory(result.error)) {
    publishedMenuSelect = stripMenuCategory(columns);
    return supabase.from("published_menus").select(publishedMenuSelect).eq("vendor_id", vendorId);
  }
  return result;
}

function asPublishedMenus(rows: unknown): MenuItem[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const item = row as MenuItem;
    return {
      ...item,
      menu_section: item.menu_section ?? null,
      menu_section_order:
        typeof item.menu_section_order === "number" && Number.isInteger(item.menu_section_order)
          ? item.menu_section_order
          : null,
      image_url: menuItemPhotoUrl(item.image_url, item.id),
    };
  });
}

/** Score, then the tag guesses that keep name-only roster shops inside the filters. */
function hydrateVendor(vendor: Vendor) {
  return withVendorProductTags(withVendorCountryTags(withListingStats(vendor)));
}

function directoryFailed(error: { message?: string } | null): never {
  throw new Error(error?.message || "Directory read failed");
}

/**
 * Newest notes for a hall and the stalls that work it.
 * One `.or(vendor_id.in.(…))` over the full history pages thousands of rows and
 * holds static generation past the 60s limit, which fails the export.
 */
async function newestListingReviews(
  visitor: NonNullable<ReturnType<typeof visitorDb>>,
  marketId: string,
  vendorIds: string[],
): Promise<Review[]> {
  const filters: Array<{ column: "market_id" | "vendor_id"; ids: string[] }> = [
    { column: "market_id", ids: [marketId] },
  ];
  if (vendorIds.length) filters.push({ column: "vendor_id", ids: vendorIds });

  const rows: Review[] = [];
  const seen = new Set<string>();
  for (const filter of filters) {
    for (let index = 0; index < filter.ids.length; index += REVIEW_ID_CHUNK) {
      const ids = filter.ids.slice(index, index + REVIEW_ID_CHUNK);
      const { data, error } = await visitor
        .from("reviews")
        .select(`${REVIEW_PUBLIC}, profiles(display_name)`)
        .eq("flagged", false)
        .in(filter.column, ids)
        .order("created_at", { ascending: false })
        .limit(LISTING_NOTE_CAP);
      if (error) directoryFailed(error);
      for (const row of (data ?? []) as Review[]) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(row);
      }
    }
  }
  return rows
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, LISTING_NOTE_CAP);
}

type PublishedDirectory = {
  markets: Market[];
  vendors: Vendor[];
  stalls: StallRef[];
  /** Published vendors with a stall row, including halls that are not public. */
  rosterVendorIds: string[];
  schedules: MarketSchedule[];
  menuVendorIds: string[];
};

type StallRow = {
  market_id: string;
  stall: string | null;
  days?: number[];
  vendors?: unknown;
  markets?: unknown;
};

function stallsFromRows(rows: StallRow[]): StallRef[] {
  return rows.flatMap((row) => {
    const vendor = publishedVendorFromStall(row);
    if (!vendor) return [];
    const market = marketFromStall(row);
    if (!market || market.status !== "published") return [];
    return [
      {
        id: vendor.id,
        name: vendor.name,
        slug: vendor.slug,
        market_id: row.market_id,
        stall: row.stall,
        days: Array.isArray(row.days) ? row.days : [],
      },
    ];
  });
}

/** Published shops keep a directory row even when their only hall is not public. */
function rosterVendorIdsFromRows(rows: StallRow[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    const vendor = publishedVendorFromStall(row);
    if (!vendor || !marketFromStall(row)) continue;
    ids.add(vendor.id);
  }
  return [...ids];
}

function publishedVendorFromStall(row: StallRow) {
  const raw = row.vendors;
  const vendor = Array.isArray(raw) ? raw[0] : raw;
  if (!vendor || typeof vendor !== "object") return null;
  const parsed = vendor as { id: string; name: string; slug: string; status: string };
  if (parsed.status !== "published") return null;
  return parsed;
}

function marketFromStall(row: StallRow) {
  const raw = row.markets;
  const market = Array.isArray(raw) ? raw[0] : raw;
  if (!market || typeof market !== "object") return null;
  return market as { city: string; status: string };
}

/**
 * Next's data cache rejects one entry over 2MB. Vendors alone are past that,
 * so one entry per list never stored and every page refetched it.
 * Each list is split into ranges under DIRECTORY_CACHE_BUDGET, still tagged `directory`.
 * A range that does not fit is not stored; the halves are cached instead.
 */
const DIRECTORY_CACHE = { revalidate: DIRECTORY_DATA_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] };
const PUBLISHED_ROWS_CACHE = { revalidate: PUBLISHED_ROWS_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] };
const DIRECTORY_VIEW_CACHE = { revalidate: DIRECTORY_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] };
const DIRECTORY_SAMPLE_ROWS = 50;

function requirePublicDb() {
  const supabase = publicDb();
  if (!supabase) directoryFailed(null);
  return supabase;
}

async function exactCount(
  supabase: DirectoryClient,
  table: "published_markets" | "published_vendors" | "published_stalls" | "published_schedules",
  column: string,
  publishedOnly: boolean,
) {
  let query = supabase.from(table).select(column, { count: "exact", head: true });
  if (publishedOnly) query = query.eq("status", "published");
  const { count, error } = await query;
  if (error || count == null) directoryFailed(error);
  return count;
}

function byName<T extends { id: string; name: string }>(rows: T[]) {
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function byId<T extends { id: string }>(rows: T[]) {
  return rows.sort((a, b) => a.id.localeCompare(b.id));
}

type CachedStallRow = {
  market_id: string;
  stall: string | null;
  days: number[];
  vendors: { id: string; name: string; slug: string; status: string };
  markets: { city: string; status: string };
};

function cacheStallRow(row: {
  market_id: string;
  stall: string | null;
  days: number[] | null;
  vendor_id: string;
  vendor_name: string;
  vendor_slug: string;
  vendor_status: string;
  market_city: string;
  market_status: string;
}): CachedStallRow {
  return {
    market_id: row.market_id,
    stall: row.stall,
    days: row.days ?? [],
    vendors: {
      id: row.vendor_id,
      name: row.vendor_name,
      slug: row.vendor_slug,
      status: row.vendor_status,
    },
    markets: { city: row.market_city, status: row.market_status },
  };
}

function byStall(rows: CachedStallRow[]) {
  return rows.sort(
    (a, b) =>
      a.market_id.localeCompare(b.market_id) ||
      a.vendors.id.localeCompare(b.vendors.id) ||
      (a.stall ?? "").localeCompare(b.stall ?? ""),
  );
}

/**
 * One published list, cached as parallel ranges.
 * Offsets use a stable id order. Callers sort back to the order the pages used to render.
 */
function publishedDirectoryRows<T>(options: {
  name: string;
  count: (supabase: DirectoryClient) => Promise<number>;
  fetchRange: (supabase: DirectoryClient, from: number, to: number) => Promise<T[]>;
  headId: (row: T) => string;
  sort: (rows: T[]) => T[];
}) {
  const loadManifest = unstable_cache(
    async () => {
      const supabase = requirePublicDb();
      const count = await options.count(supabase);
      const sampleTo = Math.min(DIRECTORY_SAMPLE_ROWS, count) - 1;
      const sample = sampleTo >= 0 ? await options.fetchRange(supabase, 0, sampleTo) : [];
      return { count, window: windowFromSample(sample) };
    },
    [`published-directory-${options.name}-manifest-v3`],
    PUBLISHED_ROWS_CACHE,
  );

  const loadRange = unstable_cache(
    async (from: number, to: number): Promise<BudgetedRange<T>> => {
      const supabase = requirePublicDb();
      const rows = await options.fetchRange(supabase, from, to);
      const result = budgetRangeResult(rows, from, to);
      return result;
    },
    [`published-directory-${options.name}-range-v3`],
    PUBLISHED_ROWS_CACHE,
  );

  async function readFresh() {
    const supabase = requirePublicDb();
    const count = await options.count(supabase);
    // A restored build cache may still be inside its hour. Listing pages used to
    // query live rows, so a deploy must not prerender from that older copy.
    if (count > DIRECTORY_FETCH_CAP) {
      throw new Error(`Published ${options.name} exceeded ${DIRECTORY_FETCH_CAP} rows`);
    }
    const sampleTo = Math.min(DIRECTORY_SAMPLE_ROWS, count) - 1;
    const sample = sampleTo >= 0 ? await options.fetchRange(supabase, 0, sampleTo) : [];
    const window = windowFromSample(sample);
    const ranges = rangesForCount(count, window);
    const pages = await Promise.all(
      ranges.map((range) =>
        loadBudgetedRange(
          range.from,
          range.to,
          async (from, to) => {
            const rows = await options.fetchRange(supabase, from, to);
            return budgetRangeResult(rows, from, to);
          },
          DIRECTORY_CACHE_BUDGET,
          options.name,
        ),
      ),
    );
    return options.sort(joinDirectoryPages(pages, options.headId));
  }

  const loadPublishedRows = cache(async function loadPublishedRows() {
    const { count, window } = await loadManifest();
    if (count > DIRECTORY_FETCH_CAP) console.error("published directory page cap", DIRECTORY_FETCH_CAP);
    const ranges = rangesForCount(count, window);
    const pages = await Promise.all(
      ranges.map((range) =>
        loadBudgetedRange(
          range.from,
          range.to,
          (from, to) => loadRange(from, to),
          DIRECTORY_CACHE_BUDGET,
          options.name,
        ),
      ),
    );
    return options.sort(joinDirectoryPages(pages, options.headId));
  });
  return Object.assign(loadPublishedRows, { fresh: readFresh });
}

const loadCachedMarkets = publishedDirectoryRows<Market>({
  name: "markets",
  count: (supabase) => exactCount(supabase, "published_markets", "id", true),
  fetchRange: async (supabase, from, to) => {
    const { data, error } = await supabase
      .from("published_markets")
      .select(MARKET_PUBLIC)
      .eq("status", "published")
      .order("id")
      .range(from, to);
    if (error) directoryFailed(error);
    return (data ?? []) as Market[];
  },
  headId: (market) => market.id,
  sort: byName,
});

const loadCachedVendors = publishedDirectoryRows<Vendor>({
  name: "vendors",
  count: (supabase) => exactCount(supabase, "published_vendors", "id", true),
  fetchRange: async (supabase, from, to) => {
    const { data, error } = await supabase
      .from("published_vendors")
      .select(VENDOR_PUBLIC)
      .eq("status", "published")
      .order("id")
      .range(from, to);
    if (error) directoryFailed(error);
    return (data ?? []) as Vendor[];
  },
  headId: (vendor) => vendor.id,
  sort: byName,
});

const loadCachedStallRows = publishedDirectoryRows<CachedStallRow>({
  name: "stalls",
  count: (supabase) => exactCount(supabase, "published_stalls", "market_id", false),
  fetchRange: async (supabase, from, to) => {
    const { data, error } = await supabase
      .from("published_stalls")
      .select(
        "market_id, stall, days, vendor_id, vendor_name, vendor_slug, vendor_status, market_city, market_status",
      )
      .order("market_id")
      .order("vendor_id")
      .range(from, to);
    if (error) directoryFailed(error);
    return (data ?? []).map((row) => cacheStallRow(row));
  },
  headId: (row) => `${row.market_id}:${row.vendors.id}`,
  sort: byStall,
});

async function fetchPublishedMenuRange(from: number, to: number): Promise<MenuItem[]> {
  const supabase = requirePublicDb();
  const columns = await resolvePublishedMenuSelect(supabase);
  const { data, error } = await supabase
    .from("published_menus")
    .select(columns)
    .order("vendor_id")
    .order("id")
    .range(from, to);
  if (error) directoryFailed(error);
  return asPublishedMenus(data);
}

const loadMenuRowManifest = unstable_cache(
  async () => {
    const supabase = requirePublicDb();
    const { count, error } = await supabase
      .from("published_menus")
      .select("id", { count: "exact", head: true });
    if (error || count == null) directoryFailed(error);
    const sampleTo = Math.min(DIRECTORY_SAMPLE_ROWS, count) - 1;
    const sample = sampleTo >= 0 ? await fetchPublishedMenuRange(0, sampleTo) : [];
    return { count, window: windowFromSample(sample) };
  },
  ["published-menus-manifest-v1"],
  PUBLISHED_ROWS_CACHE,
);

const loadMenuRowRange = unstable_cache(
  async (from: number, to: number) => {
    const rows = await fetchPublishedMenuRange(from, to);
    return budgetRangeResult(rows, from, to);
  },
  ["published-menus-range-v1"],
  PUBLISHED_ROWS_CACHE,
);

const loadMenuBounds = unstable_cache(
  async () => {
    const { count, window } = await loadMenuRowManifest();
    const bounds: { from: number; to: number; firstVendor: string; lastVendor: string }[] = [];
    for (const range of rangesForCount(count, window)) {
      const rows = await loadBudgetedRange(
        range.from,
        range.to,
        (from, to) => loadMenuRowRange(from, to),
        DIRECTORY_CACHE_BUDGET,
        "menus",
      );
      if (!rows.length) continue;
      bounds.push({
        from: range.from,
        to: range.to,
        firstVendor: rows[0]?.vendor_id ?? "",
        lastVendor: rows[rows.length - 1]?.vendor_id ?? "",
      });
    }
    return bounds;
  },
  ["published-menus-bounds-v1"],
  PUBLISHED_ROWS_CACHE,
);

/** Menus for these stalls from the shared directory ranges, not one query per stall. */
export async function cachedMenusForVendors(vendorIds: readonly string[]): Promise<MenuItem[]> {
  const wanted = [...new Set(vendorIds.filter(Boolean))];
  if (!wanted.length) return [];
  const wantedSet = new Set(wanted);
  const bounds = await readWithRetry("published menus", () => loadMenuBounds());
  const ranges = bounds.filter((bound) =>
    wanted.some((id) => id >= bound.firstVendor && id <= bound.lastVendor),
  );
  const pages = await Promise.all(
    ranges.map((range) =>
      loadBudgetedRange(
        range.from,
        range.to,
        (from, to) => loadMenuRowRange(from, to),
        DIRECTORY_CACHE_BUDGET,
        "menus",
      ),
    ),
  );
  const seen = new Set<string>();
  const rows: MenuItem[] = [];
  for (const row of pages.flat()) {
    if (!wantedSet.has(row.vendor_id) || seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(row);
  }
  return rows;
}

const loadCachedSchedules = publishedDirectoryRows<MarketSchedule>({
  name: "schedules",
  count: (supabase) => exactCount(supabase, "published_schedules", "id", false),
  fetchRange: async (supabase, from, to) => {
    const { data, error } = await supabase
      .from("published_schedules")
      .select(SCHEDULE_PUBLIC)
      .order("id")
      .range(from, to);
    if (error) directoryFailed(error);
    return (data ?? []) as MarketSchedule[];
  },
  headId: (row) => row.id,
  sort: byId,
});

async function fetchMenuVendorIds() {
  const supabase = requirePublicDb();
  const menuIds = await supabase.rpc("menu_vendor_ids");
  if (menuIds.error) directoryFailed(menuIds.error);
  if (!Array.isArray(menuIds.data)) directoryFailed({ message: "Menu vendor ids were not a list" });
  return menuIds.data.filter((id): id is string => typeof id === "string");
}

const readMenuVendorIds = cache(async function readMenuVendorIds() {
  return fetchMenuVendorIds();
});

const loadCachedMenuManifest = unstable_cache(
  async () => {
    const ids = await readMenuVendorIds();
    return { parts: chunkBySerializedSize(ids).length };
  },
  ["published-directory-menu-ids-manifest-v3"],
  PUBLISHED_ROWS_CACHE,
);

const loadCachedMenuPart = unstable_cache(
  async (part: number) => {
    const ids = await readMenuVendorIds();
    const chunk = chunkBySerializedSize(ids)[part] ?? [];
    const bytes = serializedBytes(chunk);
    if (bytes > DIRECTORY_CACHE_BUDGET) {
      console.warn("directory cache window over budget", { label: "menu-ids", part, bytes });
      if (chunk.length > 1) throw new Error("directory cache menu ids exceeded budget");
    }
    return chunk;
  },
  ["published-directory-menu-ids-part-v3"],
  PUBLISHED_ROWS_CACHE,
);

const loadCachedMenuVendorIds = cache(async function loadCachedMenuVendorIds() {
  const { parts } = await loadCachedMenuManifest();
  if (parts < 1) return [];
  const chunks = await Promise.all(
    Array.from({ length: parts }, (_, part) => loadCachedMenuPart(part)),
  );
  return chunks.flat();
});

async function loadPublishedDirectory(): Promise<PublishedDirectory> {
  const [markets, vendors, stallRows, schedules, menuVendorIds] = await Promise.all([
    loadCachedMarkets(),
    loadCachedVendors(),
    loadCachedStallRows(),
    loadCachedSchedules(),
    loadCachedMenuVendorIds(),
  ]);
  const folded = foldSeasonAliases(markets, schedules);
  return {
    markets: folded.markets,
    vendors,
    stalls: stallsFromRows(stallRows),
    rosterVendorIds: rosterVendorIdsFromRows(stallRows),
    schedules: folded.schedules,
    menuVendorIds,
  };
}

function directoryErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Directory read failed";
}

/** One blip retries that read. The second attempt uses `fresh` so a cached rejection is not reused. */
async function readWithRetry<T>(
  label: string,
  load: () => Promise<T>,
  fresh: () => Promise<T> = load,
): Promise<T> {
  try {
    return await load();
  } catch (first) {
    console.error(label, directoryErrorMessage(first));
    await new Promise((resolve) => setTimeout(resolve, 400));
    return fresh();
  }
}

async function loadPublishedDirectoryWithRetry(): Promise<PublishedDirectory> {
  return readWithRetry("published directory", loadPublishedDirectory);
}

function directoryFromSnapshot(snap: BuildSnapshot): PublishedDirectory {
  const records = snap.records();
  const folded = foldSeasonAliases(records.markets, records.schedules);
  return {
    markets: folded.markets,
    vendors: records.vendors,
    stalls: records.stalls,
    rosterVendorIds: records.rosterVendorIds,
    schedules: folded.schedules,
    menuVendorIds: records.menuVendorIds,
  };
}

const getPublishedDirectory = cache(async function getPublishedDirectory() {
  if (!publicDb()) directoryFailed(null);
  if (isProductionBuild()) {
    const snap = await requireBuildSnapshot();
    if (snap) return directoryFromSnapshot(snap);
  }
  return loadPublishedDirectoryWithRetry();
});

registerBuildDirectoryLoader(async () => {
  const [markets, vendors, stallRows, schedules, menuVendorIds] = await Promise.all([
    loadCachedMarkets.fresh(),
    loadCachedVendors.fresh(),
    loadCachedStallRows.fresh(),
    loadCachedSchedules.fresh(),
    readMenuVendorIds(),
  ]);
  return {
    markets,
    vendors,
    stalls: stallsFromRows(stallRows),
    rosterVendorIds: rosterVendorIdsFromRows(stallRows),
    schedules,
    menuVendorIds,
  };
});

/** One search card. The alias's Sunday hours still count on the host market. */
function foldSeasonAliases<T extends { id: string; slug: string }, S extends MarketSchedule>(
  markets: T[],
  schedules: S[],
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

export type DirectoryCensus = {
  markets: number;
  vendors: number;
  menus: number;
  talliedAt: string | null;
};

/**
 * Published directory totals for the homepage ticket. Kept in `directory_census`
 * and refreshed on listing writes — not a hardcoded city list.
 */
const loadCachedDirectoryCensus = unstable_cache(
  async (): Promise<DirectoryCensus> => {
    const supabase = requirePublicDb();
    const { data, error } = await supabase
      .from("directory_census")
      .select("markets, vendors, menus, tallied_at")
      .eq("id", DIRECTORY_CENSUS_ID)
      .maybeSingle();
    if (error || !data) directoryFailed(error);
    return {
      markets: data.markets,
      vendors: data.vendors,
      menus: data.menus ?? 0,
      talliedAt: data.tallied_at,
    };
  },
  ["directory-census-v2"],
  DIRECTORY_CACHE,
);

export async function getDirectoryCensus(): Promise<DirectoryCensus> {
  if (!publicDb()) {
    return {
      markets: localMarkets().length,
      vendors: localVendors().length,
      menus: localMenuCount(),
      talliedAt: null,
    };
  }
  return loadCachedDirectoryCensus();
}

export async function getCurrentProfile(): Promise<Profile | null> {
  const supabase = await db();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { profile, error } = await loadMyProfile(supabase);
  if (profile) {
    return {
      id: profile.id,
      display_name: profile.display_name,
      avatar_url: profile.avatar_url,
      role: profile.role,
      username: profile.username,
      favorite_market_slugs: profile.favorite_market_slugs ?? [],
      onboarded_at: profile.onboarded_at,
    };
  }
  // RPC failed: do not pretend this account still needs onboarding.
  if (error) {
    return {
      id: user.id,
      display_name: user.email?.split("@")[0] ?? "You",
      avatar_url: null,
      role: "user",
      username: null,
      favorite_market_slugs: [],
      onboarded_at: user.created_at ?? new Date().toISOString(),
    };
  }
  return {
    id: user.id,
    display_name: user.email?.split("@")[0] ?? "You",
    avatar_url: null,
    role: "user",
    username: null,
    favorite_market_slugs: [],
    onboarded_at: null,
  };
}

const loadVendorRows = cache(async function loadVendorRows() {
  if (isProductionBuild()) {
    const { vendors } = await getPublishedDirectory();
    return vendors;
  }
  return readWithRetry("published vendors", () => loadCachedVendors(), () => loadCachedVendors.fresh());
});

const loadStallListing = cache(async function loadStallListing() {
  if (isProductionBuild()) {
    const directory = await getPublishedDirectory();
    return { stalls: directory.stalls, rosterVendorIds: directory.rosterVendorIds };
  }
  return readWithRetry(
    "published stalls",
    async () => {
      const rows = await loadCachedStallRows();
      return { stalls: stallsFromRows(rows), rosterVendorIds: rosterVendorIdsFromRows(rows) };
    },
    async () => {
      const rows = await loadCachedStallRows.fresh();
      return { stalls: stallsFromRows(rows), rosterVendorIds: rosterVendorIdsFromRows(rows) };
    },
  );
});

export const listMarkets = cache(async function listMarkets(): Promise<Market[]> {
  if (!publicDb()) return localMarkets().filter((market) => !isSeasonAlias(market.slug));
  const { markets } = await listMarketHours();
  return markets.map(withListingStats);
});

export const listVendors = cache(async function listVendors(): Promise<Vendor[]> {
  if (!publicDb()) return localVendors();
  const [vendors, listing] = await Promise.all([loadVendorRows(), loadStallListing()]);
  const listed = new Set([...listing.stalls.map((stall) => stall.id), ...listing.rosterVendorIds]);
  return vendors
    .map(hydrateVendor)
    .filter((vendor) => listed.has(vendor.id) || UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug));
});

export const listMenuVendorIds = cache(async function listMenuVendorIds(): Promise<Set<string>> {
  if (!publicDb()) return localMenuVendorIds();
  if (isProductionBuild()) {
    const { menuVendorIds } = await getPublishedDirectory();
    return new Set(menuVendorIds);
  }
  const ids = await readWithRetry("menu vendor ids", () => loadCachedMenuVendorIds(), fetchMenuVendorIds);
  return new Set(ids);
});

export const listStalls = cache(async function listStalls(): Promise<StallRef[]> {
  if (!publicDb()) return localStalls();
  const { stalls } = await loadStallListing();
  return stalls;
});

async function hallsByVendorIds(vendorIds: string[]): Promise<Map<string, VendorHall[]>> {
  if (!vendorIds.length) return new Map();
  const supabase = publicDb();
  if (!supabase) return groupVendorHalls(localStalls(), localMarkets());

  const [data, listed] = await Promise.all([
    selectInChunks<{
      vendor_id: string;
      market_id: string;
      market_slug: string;
      market_name: string;
      market_city: string;
      market_status: string;
      days: number[] | null;
    }>(
      vendorIds,
      (slice) =>
        supabase
          .from("published_stalls")
          .select("vendor_id, market_id, market_slug, market_name, market_city, market_status, days")
          .in("vendor_id", slice),
      directoryFailed,
    ),
    listMarkets(),
  ]);
  if (!data.length) return new Map();
  const provinceById = new Map(listed.map((market) => [market.id, market.province]));

  const stalls: StallRef[] = [];
  const markets: Pick<Market, "id" | "slug" | "name" | "city" | "province">[] = [];
  const seenMarket = new Set<string>();
  for (const row of data as unknown as Array<{
    vendor_id: string;
    market_id: string;
    market_slug: string;
    market_name: string;
    market_city: string;
    market_status: string;
    days: number[] | null;
  }>) {
    if (row.market_status !== "published") continue;
    const market = {
      id: row.market_id,
      slug: row.market_slug,
      name: row.market_name,
      city: row.market_city,
      status: row.market_status,
      province: provinceById.get(row.market_id) ?? "ON",
    };
    const days = Array.isArray(row.days) ? row.days.filter((day) => typeof day === "number") : [];
    stalls.push({
      id: row.vendor_id,
      name: "",
      slug: "",
      market_id: market.id,
      stall: null,
      days,
    });
    if (!seenMarket.has(market.id)) {
      seenMarket.add(market.id);
      markets.push({
        id: market.id,
        slug: market.slug,
        name: market.name,
        city: market.city,
        province: market.province,
      });
    }
  }
  return groupVendorHalls(stalls, markets);
}

export type TablePeek = {
  vendorName: string;
  vendorSlug: string;
  item: string;
  priceCents: number | null;
  note: string | null;
};

export async function getTablePeek(vendorIds: string[]): Promise<TablePeek[]> {
  if (!vendorIds.length) return [];
  const supabase = publicDb();
  if (!supabase) return localTablePeek(vendorIds);
  const { data, error } = await supabase
    .from("published_menus")
    .select("name, price_cents, vendor_id")
    .in("vendor_id", vendorIds)
    .limit(12);
  if (error || !data?.length) return [];
  const menuRows = data as Array<{
    name: string;
    price_cents: number | null;
    vendor_id: string;
  }>;
  const { data: vendorRows, error: vendorError } = await supabase
    .from("published_vendors")
    .select("id, name, slug")
    .in("id", [...new Set(menuRows.map((row) => row.vendor_id))]);
  if (vendorError || !vendorRows?.length) return [];
  const vendorById = new Map(
    (vendorRows as Array<{ id: string; name: string; slug: string }>).map((vendor) => [vendor.id, vendor]),
  );

  const seen = new Set<string>();
  const lines: TablePeek[] = [];
  for (const row of menuRows) {
    if (seen.has(row.vendor_id)) continue;
    const vendor = vendorById.get(row.vendor_id);
    if (!vendor) continue;
    seen.add(row.vendor_id);
    lines.push({
      vendorName: vendor.name,
      vendorSlug: vendor.slug,
      item: row.name,
      priceCents: row.price_cents,
      note: null,
    });
    if (lines.length >= 3) break;
  }
  return lines;
}

function searchNeedle(raw: string) {
  return raw
    .replace(/[,()"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

type DirectorySnapshot = {
  expires: number;
  markets: Market[];
  vendors: Vendor[];
  stalls: StallRef[];
  schedulesByMarket: Map<string, MarketSchedule[]>;
  schedulesRecord: Record<string, MarketSchedule[]>;
  halls: Map<string, VendorHall[]>;
  marketsBySlug: Map<string, Market>;
  stallLinks: Array<{ market_id: string; vendor_id: string; days: number[] }>;
};

let directorySnapshotMemory: DirectorySnapshot | null = null;
let directorySnapshotTask: Promise<DirectorySnapshot> | null = null;
let directorySnapshotGeneration = 0;

const HEADER_SEARCH_CACHE_MS = 10_000;
const HEADER_SEARCH_CACHE_LIMIT = 50;

const headerSearchCache = new Map<string, { expires: number; value: unknown }>();
const headerSearchInflight = new Map<string, Promise<unknown>>();
let headerPlaceMemory: { expires: number; value: unknown } | null = null;
let headerPlaceTask: Promise<unknown> | null = null;

function rememberHeaderSearch(query: string, value: unknown, now: number) {
  for (const [key, entry] of headerSearchCache) {
    if (entry.expires <= now) headerSearchCache.delete(key);
  }
  headerSearchCache.delete(query);
  while (headerSearchCache.size >= HEADER_SEARCH_CACHE_LIMIT) {
    const oldest = headerSearchCache.keys().next().value;
    if (oldest === undefined) break;
    headerSearchCache.delete(oldest);
  }
  headerSearchCache.set(query, { expires: now + HEADER_SEARCH_CACHE_MS, value });
}

/**
 * Markets and schedules do not depend on the letters. One load per process,
 * shared by later header searches, until a publish clears the directory or
 * the directory snapshot's lifetime passes.
 */
export function shareHeaderPlaces<T>(load: () => Promise<T>): Promise<T> {
  if (headerPlaceMemory && headerPlaceMemory.expires <= Date.now()) headerPlaceMemory = null;
  if (headerPlaceMemory) return Promise.resolve(headerPlaceMemory.value as T);
  if (headerPlaceTask) return headerPlaceTask as Promise<T>;
  const generation = directorySnapshotGeneration;
  const task = load()
    .then((value) => {
      if (generation === directorySnapshotGeneration) {
        headerPlaceMemory = {
          expires: Date.now() + DIRECTORY_REVALIDATE_SECONDS * 1000,
          value,
        };
      }
      return value;
    })
    .finally(() => {
      if (headerPlaceTask === task) headerPlaceTask = null;
    });
  headerPlaceTask = task;
  return task;
}

/**
 * One header search at a time per query. A finished read stays for 10 seconds
 * so the next keystroke can recompute open and later from the same halls.
 * Expired reads are dropped, and only the 50 newest queries are kept.
 */
export function shareHeaderSearch<T>(query: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const cached = headerSearchCache.get(query);
  if (cached && cached.expires > now) {
    headerSearchCache.delete(query);
    headerSearchCache.set(query, cached);
    return Promise.resolve(cached.value as T);
  }
  if (cached) headerSearchCache.delete(query);
  const pending = headerSearchInflight.get(query);
  if (pending) return pending as Promise<T>;
  const generation = directorySnapshotGeneration;
  const promise = load()
    .then((value) => {
      if (generation === directorySnapshotGeneration) rememberHeaderSearch(query, value, Date.now());
      return value;
    })
    .finally(() => {
      if (headerSearchInflight.get(query) === promise) headerSearchInflight.delete(query);
    });
  headerSearchInflight.set(query, promise);
  return promise;
}

export type DirectorySnapshotPeek = {
  vendors: Vendor[];
  markets: Market[];
  halls: Map<string, VendorHall[]>;
  schedulesByMarket: Record<string, MarketSchedule[]>;
};

/** The directory already in this process. Does not start a load. */
export function peekDirectorySnapshot(): DirectorySnapshotPeek | null {
  if (!directorySnapshotMemory || directorySnapshotMemory.expires <= Date.now()) return null;
  return {
    vendors: directorySnapshotMemory.vendors,
    markets: directorySnapshotMemory.markets,
    halls: directorySnapshotMemory.halls,
    schedulesByMarket: directorySnapshotMemory.schedulesRecord,
  };
}

/** Drop the in-process directory copy after a publish. The data cache tag still expires on its own. */
export function clearDirectoryMemory() {
  directorySnapshotGeneration += 1;
  directorySnapshotMemory = null;
  directorySnapshotTask = null;
  headerSearchCache.clear();
  headerSearchInflight.clear();
  headerPlaceMemory = null;
  headerPlaceTask = null;
}

async function buildDirectorySnapshot(generation: number): Promise<DirectorySnapshot> {
  const [markets, vendors, stalls, scheduleRows] = await Promise.all([
    listMarkets(),
    listVendors(),
    listStalls(),
    listSchedules(),
  ]);
  const schedulesByMarket = new Map<string, MarketSchedule[]>();
  for (const row of scheduleRows) {
    const list = schedulesByMarket.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarket.set(row.market_id, list);
  }
  const snapshot: DirectorySnapshot = {
    expires: Date.now() + DIRECTORY_REVALIDATE_SECONDS * 1000,
    markets,
    vendors,
    stalls,
    schedulesByMarket,
    schedulesRecord: Object.fromEntries(schedulesByMarket),
    halls: groupVendorHalls(stalls, markets),
    marketsBySlug: new Map(markets.map((market) => [market.slug, market])),
    stallLinks: stalls.map((stall) => ({
      market_id: stall.market_id,
      vendor_id: stall.id,
      days: stall.days,
    })),
  };
  if (generation === directorySnapshotGeneration) directorySnapshotMemory = snapshot;
  return snapshot;
}

/** One hydrated directory per cache window, so a tag click does not reload every table. */
async function loadDirectorySnapshot(): Promise<DirectorySnapshot> {
  if (directorySnapshotMemory && directorySnapshotMemory.expires > Date.now()) {
    return directorySnapshotMemory;
  }
  if (!directorySnapshotTask) {
    const generation = directorySnapshotGeneration;
    directorySnapshotTask = buildDirectorySnapshot(generation).finally(() => {
      directorySnapshotTask = null;
    });
  }
  return directorySnapshotTask;
}

export async function searchDirectory(filters: SearchFilters, now = new Date()) {
  if (!publicDb()) return localSearch(filters, now);

  const raw = filters.q?.trim() ?? "";
  const queryTags = raw
    ? [...new Set([...productTagsFromQuery(raw), ...countryTagsFromQuery(raw)])]
    : [];
  const nounQuery = raw ? isProductNounQuery(raw) : false;
  const needle = searchNeedle(raw);
  const tagNeedles = queryTags.slice(0, 8);

  const snap = await loadDirectorySnapshot();
  const allMarkets = snap.markets;
  const allVendors = snap.vendors;
  const stalls = snap.stalls;
  const schedulesByMarket = snap.schedulesByMarket;
  const stallLinks = snap.stallLinks;

  let markets = allMarkets.filter((market) => {
    if (filters.province && market.province !== filters.province) return false;
    if (filters.city && market.city.toLowerCase() !== filters.city.toLowerCase()) return false;
    if (filters.setup && !(market.tags ?? []).includes(filters.setup)) return false;
    if (!needle) return true;
    return textListsName(raw, market.name, market.city);
  });
  let vendors = allVendors.filter((vendor) => {
    if (!needle && !tagNeedles.length) return true;
    const textHit = needle ? textListsName(raw, vendor.name) : false;
    const tagHit = tagNeedles.some((tag) => (vendor.tags ?? []).includes(tag));
    return textHit || tagHit;
  });
  if (raw) {
    const placeSlugs = new Set(slugsForPlaceQuery(raw));
    if (placeSlugs.size) {
      const seen = new Set(markets.map((market) => market.id));
      for (const market of allMarkets) {
        if (!placeSlugs.has(market.slug) || seen.has(market.id)) continue;
        markets.push(market);
        seen.add(market.id);
      }
      markets.sort((a, b) => a.name.localeCompare(b.name));
    }
    // Product/cuisine words must not dump a hall's whole roster. Place and hall-name
    // queries still should.
    const rosterHallIds = new Set<string>();
    if (placeSlugs.size) {
      for (const market of markets) {
        if (placeSlugs.has(market.slug)) rosterHallIds.add(market.id);
      }
    }
    if (!queryTags.length) {
      for (const market of markets) {
        if (queryNamesHall(raw, market.name)) rosterHallIds.add(market.id);
      }
    }
    if (rosterHallIds.size) {
      const wantIds = stalls
        .filter((stall) => rosterHallIds.has(stall.market_id))
        .map((stall) => stall.id);
      const have = new Set(vendors.map((vendor) => vendor.id));
      const missing = wantIds.filter((id) => !have.has(id));
      if (missing.length) {
        const byId = new Map(allVendors.map((vendor) => [vendor.id, vendor]));
        const extra = missing.flatMap((id) => {
          const vendor = byId.get(id);
          return vendor && !have.has(vendor.id) ? [vendor] : [];
        });
        vendors = [...vendors, ...extra];
        vendors.sort((a, b) => a.name.localeCompare(b.name));
      }
    }
    if (queryTags.length) {
      const tagged = applyDirectoryTags(
        allMarkets,
        allVendors,
        stalls.map((stall) => ({ market_id: stall.market_id, vendor_id: stall.id })),
        queryTags,
      );
      vendors = unionById(vendors, tagged.vendors);
      if (nounQuery) {
        const halls = hallsHostingNameHits(
          stalls.map((stall) => ({ market_id: stall.market_id, vendor_id: stall.id })),
          vendors,
          raw,
        );
        markets = unionById(
          markets,
          allMarkets.filter((market) => halls.has(market.id)),
        );
      } else {
        markets = unionById(markets, tagged.markets);
      }
      markets.sort((a, b) => a.name.localeCompare(b.name));
      vendors.sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  if (!raw && !tagNeedles.length) {
    const stalled = new Set(stalls.map((stall) => stall.id));
    vendors = vendors.filter((vendor) => stalled.has(vendor.id));
  }
  const days = filters.openNow ? [] : searchWeekdays(filters);
  if (days.length) {
    markets = markets.filter((m) =>
      days.some((day) =>
        isOpenOnWeekday(
          schedulesByMarket.get(m.id) ?? [],
          day,
          provinceTz(m.province),
          now,
        ),
      ),
    );
  }
  if (filters.openNow) {
    markets = markets.filter((m) =>
      isMarketOpen(schedulesByMarket.get(m.id) ?? [], m.province, now),
    );
  }
  if (filters.tags?.length) {
    const tagged = applyDirectoryTags(
      markets,
      vendors,
      stallLinks.filter((stall) => !days.length || stall.days.some((day) => days.includes(day))),
      filters.tags,
    );
    markets = tagged.markets;
    vendors = tagged.vendors;
  }
  markets = filterMarketsByAreas(markets, filters.areas ?? []);
  vendors = scopeVendorsToMarkets(markets, vendors, stallLinks, filters, days);
  const sort = parseDirectorySort(filters.sort, Boolean(filters.near));
  const halls = snap.halls;
  const marketsBySlug = snap.marketsBySlug;
  // Near-sort needs every hall to order the list. Other sorts attach halls
  // only to the page that is about to render.
  const rankedVendors =
    sort === "near"
      ? sortDirectoryVendors(withVendorHalls(vendors, halls), sort, {
          near: filters.near,
          marketsBySlug,
        })
      : sortDirectoryVendors(vendors, sort, {
          near: filters.near,
          marketsBySlug,
        });
  const orderedMarkets = sortDirectoryMarkets(markets, sort, {
    near: filters.near,
    schedulesFor: (id) => schedulesByMarket.get(id) ?? [],
    now,
  });
  const result = {
    markets: preferQueryNameHits(orderedMarkets, raw),
    vendors: preferQueryNameHits(rankedVendors, raw),
    schedulesByMarket: snap.schedulesRecord,
    halls,
  };
  return result;
}

export type BareMarketsDirectory = {
  /** Instant the cached first page was ordered. Later pages must reuse it. */
  sortedAt: string;
  directory: ReturnType<typeof directoryInitialProps>;
  places: ReturnType<typeof placeAreasForMarkets>;
  items: Array<{ name: string; path: string }>;
};

/** First page of unfiltered /markets. Small enough to store; the full vendor table is not. */
async function buildBareMarketsDirectory(): Promise<BareMarketsDirectory> {
  const now = new Date();
  const { markets, vendors, schedulesByMarket, halls } = await searchDirectory({}, now);
  return {
    sortedAt: now.toISOString(),
    directory: directoryInitialProps(markets, vendors, schedulesByMarket, halls),
    places: placeAreasForMarkets(markets),
    items: markets.map((market) => ({
      name: market.name,
      path: `/markets/${market.slug}`,
    })),
  };
}

const loadCachedBareMarketsDirectory = unstable_cache(
  buildBareMarketsDirectory,
  ["markets-page-bare-v5"],
  DIRECTORY_VIEW_CACHE,
);

export async function getBareMarketsDirectory(): Promise<BareMarketsDirectory> {
  if (!publicDb()) return buildBareMarketsDirectory();
  // Trust the cache. Rebuilding here skipped the cache and ran the full
  // directory on every request once the window elapsed.
  return loadCachedBareMarketsDirectory();
}

const EMPTY_CONTACT: ListingContactFields = { phone: null, email: null };

type MarketLink = { vendor_id: string; stall: string | null; days: number[] };
type VendorLink = { market_id: string; stall: string | null; days: number[] };
type ReviewRow = Review & { profiles?: { display_name: string | null } | null };
type MarketPostRow = Post & {
  profiles?: { display_name: string | null; avatar_url?: string | null } | null;
};
type VendorPostRow = Post & { profiles?: { display_name: string | null } | null };

function mapMarketDetail(input: {
  market: Market;
  schedules: MarketSchedule[] | null;
  links: MarketLink[] | null;
  posts: MarketPostRow[] | null;
  vendors: Vendor[];
  hallsMap: Map<string, VendorHall[]>;
  reviews: ReviewRow[] | null;
  extraVendors: Vendor[];
  extraMarkets: Array<{ id: string; name: string; slug: string }>;
  showRoster: boolean;
}): MarketDetail {
  const { market, links, posts, reviews, showRoster } = input;
  const vendorMap = new Map(input.vendors.map((vendor) => [vendor.id, hydrateVendor(vendor)]));
  for (const vendor of input.extraVendors) {
    if (!vendorMap.has(vendor.id)) vendorMap.set(vendor.id, hydrateVendor(vendor));
  }
  const vendorIds = new Set((links ?? []).map((link) => link.vendor_id));
  const reviewMarkets = new Map<string, { name: string; slug: string }>([
    [market.id, { name: market.name, slug: market.slug }],
  ]);
  for (const named of input.extraMarkets) {
    if (named.id !== market.id) reviewMarkets.set(named.id, { name: named.name, slug: named.slug });
  }

  const mappedReviews = (reviews ?? [])
    .filter((row) => row.market_id === market.id || (row.vendor_id && vendorIds.has(row.vendor_id)))
    .map((row) => {
      const stall = row.vendor_id ? vendorMap.get(row.vendor_id) : undefined;
      const hall = row.market_id ? reviewMarkets.get(row.market_id) : undefined;
      return {
        ...row,
        author_name: row.profiles?.display_name ?? "Regular",
        market_name: hall?.name ?? market.name,
        market_slug: hall?.slug ?? market.slug,
        vendor_name: stall?.name ?? null,
        vendor_slug: stall?.slug ?? null,
      };
    });

  const mappedPosts = (posts ?? []).map((post) => ({
    ...post,
    author_name: post.profiles?.display_name ?? "Regular",
    author_avatar: post.profiles?.avatar_url,
    market_name: market.name,
    market_slug: market.slug,
    market_city: market.city,
  }));

  const vendorList = (links ?? []).flatMap((link) => {
    const vendor = vendorMap.get(link.vendor_id);
    if (!vendor) return [];
    return [{ ...vendor, stall: link.stall, days: link.days, halls: input.hallsMap.get(vendor.id) ?? [] }];
  });

  return {
    ...withListingStats(market),
    schedules: input.schedules ?? [],
    vendors: showRoster ? vendorList : [],
    reviews: mappedReviews,
    posts: mappedPosts,
    feed: mergeReviews([
      ...mappedPosts.map((post) => reviewFromPost(post)),
      ...mappedReviews.map((row) => reviewFromReview(row)),
    ]),
  };
}

function mapVendorDetail(input: {
  slug: string;
  vendor: Vendor;
  menus: MenuItem[];
  links: VendorLink[] | null;
  markets: Market[] | null;
  posts: VendorPostRow[] | null;
  schedules: MarketSchedule[] | null;
  reviews: ReviewRow[] | null;
}): VendorDetail | null {
  const { slug, vendor, links, markets, posts, reviews } = input;
  const marketMap = new Map((markets ?? []).map((market) => [market.id, withListingStats(market)]));
  const schedulesByMarket = new Map<string, MarketSchedule[]>();
  for (const row of input.schedules ?? []) {
    const list = schedulesByMarket.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarket.set(row.market_id, list);
  }

  const vendorMarkets = (links ?? []).flatMap((link) => {
    const market = marketMap.get(link.market_id);
    if (!market) return [];
    return [{ ...market, stall: link.stall, days: link.days, schedules: schedulesByMarket.get(market.id) ?? [] }];
  });
  if (!vendorMarkets.length && !(links ?? []).length && !UNAFFILIATED_VENDOR_SLUGS.has(slug)) {
    return null;
  }

  const publishedMarketIds = new Set((markets ?? []).map((market) => market.id));
  const mappedReviews = (reviews ?? [])
    .filter((row) => !row.market_id || publishedMarketIds.has(row.market_id))
    .map((row) => {
      const hall = row.market_id ? marketMap.get(row.market_id) : undefined;
      return {
        ...row,
        author_name: row.profiles?.display_name ?? "Regular",
        market_name: hall?.name ?? null,
        market_slug: hall?.slug ?? null,
        vendor_name: vendor.name,
        vendor_slug: vendor.slug,
      };
    });

  const mappedPosts = (posts ?? [])
    .filter((post) => {
      if (post.market_id && !publishedMarketIds.has(post.market_id)) return false;
      const hall = post.market_id ? marketMap.get(post.market_id) : undefined;
      const decoded = reviewFromPost({
        ...post,
        author_name: post.profiles?.display_name ?? "Regular",
        market_name: hall?.name,
        market_slug: hall?.slug,
      });
      return decoded.vendor_slug === slug;
    })
    .map((post) => {
      const hall = post.market_id ? marketMap.get(post.market_id) : undefined;
      return {
        ...post,
        author_name: post.profiles?.display_name ?? "Regular",
        market_name: hall?.name,
        market_slug: hall?.slug,
        vendor_name: vendor.name,
        vendor_slug: vendor.slug,
      };
    });

  return {
    ...hydrateVendor(vendor),
    menus: input.menus,
    markets: vendorMarkets,
    reviews: mappedReviews,
    feed: mergeReviews([
      ...mappedPosts.map((post) => reviewFromPost(post)),
      ...mappedReviews.map((row) => reviewFromReview(row)),
    ]),
  };
}

function marketDetailFromSlice(slice: MarketBuildSlice): MarketDetail {
  return mapMarketDetail({
    market: slice.market,
    schedules: slice.schedules,
    links: slice.links,
    posts: slice.posts,
    vendors: slice.vendors,
    hallsMap: new Map(slice.halls.map((row) => [row.vendorId, row.halls])),
    reviews: slice.reviews,
    extraVendors: slice.extraVendors,
    extraMarkets: slice.extraMarkets,
    showRoster: slice.showRoster,
  });
}

/** One published listing's phone and email. Not used by directory lists. */
export const getListingContact = cache(async function getListingContact(
  kind: "market" | "vendor",
  slug: string,
): Promise<ListingContactFields> {
  const supabase = publicDb();
  if (!supabase) {
    if (kind === "market") {
      const market = localMarketBySlug(slug);
      return { phone: market?.phone ?? null, email: market?.email ?? null };
    }
    const vendor = localVendorBySlug(slug);
    return { phone: vendor?.phone ?? null, email: vendor?.email ?? null };
  }
  if (isProductionBuild()) {
    const slice =
      kind === "vendor" ? await readVendorBuildSlice(slug) : await readMarketBuildSlice(slug);
    return slice?.contact ?? EMPTY_CONTACT;
  }
  const { data, error } = await supabase.rpc("get_listing_contact", {
    p_kind: kind,
    p_slug: slug,
  });
  if (error || data == null) return EMPTY_CONTACT;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return EMPTY_CONTACT;
  const record = row as { phone?: unknown; email?: unknown };
  return {
    phone: typeof record.phone === "string" ? record.phone : null,
    email: typeof record.email === "string" ? record.email : null,
  };
});

export const getMarketBySlug = cache(async function getMarketBySlug(
  slug: string,
): Promise<MarketDetail | null> {
  const supabase = publicDb();
  if (!supabase) return localMarketBySlug(slug);
  if (isProductionBuild()) {
    const slice = await readMarketBuildSlice(slug);
    if (!slice) return null;
    return marketDetailFromSlice(slice);
  }

  const { data: market, error } = await supabase
    .from("published_markets")
    .select(MARKET_PUBLIC)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) directoryFailed(error);
  if (!market) return null;

  const visitor = visitorDb();
  const [schedulesRes, linksRes, postsRes] = await Promise.all([
    supabase
      .from("published_schedules")
      .select(SCHEDULE_PUBLIC)
      .eq("market_id", market.id)
      .order("id"),
    supabase
      .from("published_stalls")
      .select(STALL_PUBLIC)
      .eq("market_id", market.id)
      .order("vendor_id")
      .order("stall", { nullsFirst: true }),
    visitor
      ? visitor
          .from("posts")
          .select(`${POST_PUBLIC}, profiles(display_name, avatar_url)`)
          .eq("market_id", market.id)
          .eq("flagged", false)
          .order("created_at", { ascending: false })
          .limit(MARKET_POST_CAP)
      : Promise.resolve({ data: [] as MarketPostRow[], error: null }),
  ]);
  if (schedulesRes.error) directoryFailed(schedulesRes.error);
  if (linksRes.error) directoryFailed(linksRes.error);
  if (postsRes.error) directoryFailed(postsRes.error);
  const schedules = schedulesRes.data;
  const links = linksRes.data;
  const posts = postsRes.data;

  const vendorIdList = (links ?? []).map((link: { vendor_id: string }) => link.vendor_id);
  const showRoster = publishesVendorRoster(market.slug);
  const [vendors, hallsMap, reviews] = await Promise.all([
    showRoster && vendorIdList.length > 0
      ? selectInChunks<Vendor>(
          vendorIdList,
          (slice) => supabase.from("published_vendors").select(VENDOR_PUBLIC).in("id", slice),
          directoryFailed,
        )
      : Promise.resolve([] as Vendor[]),
    showRoster ? hallsByVendorIds(vendorIdList) : Promise.resolve(new Map<string, VendorHall[]>()),
    visitor
      ? newestListingReviews(visitor, market.id, vendorIdList)
      : Promise.resolve([] as ReviewRow[]),
  ]);

  const loadedIds = new Set(vendors.map((vendor) => vendor.id));
  const missingVendorIds = [
    ...new Set(
      (reviews ?? [])
        .map((row) => row.vendor_id)
        .filter((id): id is string => typeof id === "string" && !loadedIds.has(id)),
    ),
  ];
  let extraVendors: Vendor[] = [];
  if (missingVendorIds.length) {
    const { data: named, error: namedError } = await supabase
      .from("published_vendors")
      .select(VENDOR_PUBLIC)
      .in("id", missingVendorIds);
    if (namedError) directoryFailed(namedError);
    extraVendors = named ?? [];
  }
  const reviewMarketIds = [
    ...new Set(
      (reviews ?? [])
        .map((row) => row.market_id)
        .filter((id): id is string => typeof id === "string" && id !== market.id),
    ),
  ];
  let extraMarkets: Array<{ id: string; name: string; slug: string }> = [];
  if (reviewMarketIds.length) {
    const { data: namedMarkets, error: namedMarketError } = await supabase
      .from("published_markets")
      .select("id, name, slug")
      .in("id", reviewMarketIds);
    if (namedMarketError) directoryFailed(namedMarketError);
    extraMarkets = namedMarkets ?? [];
  }

  return mapMarketDetail({
    market: market as Market,
    schedules: (schedules ?? []) as MarketSchedule[],
    links: links ?? [],
    posts: (posts ?? []) as MarketPostRow[],
    vendors,
    hallsMap,
    reviews: (reviews ?? []) as ReviewRow[],
    extraVendors,
    extraMarkets,
    showRoster,
  });
});

export const getVendorBySlug = cache(async function getVendorBySlug(
  slug: string,
): Promise<VendorDetail | null> {
  const supabase = publicDb();
  if (!supabase) return localVendorBySlug(slug);
  if (isProductionBuild()) {
    const slice = await readVendorBuildSlice(slug);
    if (!slice) return null;
    return mapVendorDetail({
      slug,
      vendor: slice.vendor,
      menus: asPublishedMenus(slice.menus),
      links: slice.links,
      markets: slice.markets,
      posts: slice.posts,
      schedules: slice.schedules,
      reviews: slice.reviews,
    });
  }

  const { data: vendor, error } = await supabase
    .from("published_vendors")
    .select(VENDOR_PUBLIC)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) directoryFailed(error);
  if (!vendor) return null;

  const visitor = visitorDb();
  const [menus, linksRes, reviewsRes] = await Promise.all([
    cachedMenusForVendors([vendor.id]),
    supabase
      .from("published_stalls")
      .select(STALL_PUBLIC)
      .eq("vendor_id", vendor.id)
      .order("market_id")
      .order("stall", { nullsFirst: true }),
    visitor
      ? visitor
          .from("reviews")
          .select(`${REVIEW_PUBLIC}, profiles(display_name)`)
          .eq("vendor_id", vendor.id)
          .eq("flagged", false)
          .order("created_at", { ascending: false })
          .limit(LISTING_NOTE_CAP)
      : Promise.resolve({ data: [] as ReviewRow[], error: null }),
  ]);
  if (linksRes.error) directoryFailed(linksRes.error);
  if (reviewsRes.error) directoryFailed(reviewsRes.error);
  const links = linksRes.data;
  const reviews = reviewsRes.data;
  const marketIds = (links ?? []).map((link: { market_id: string }) => link.market_id);
  const [marketsRes, postsRes, scheduleRes] = await Promise.all([
    marketIds.length > 0
      ? supabase
          .from("published_markets")
          .select(MARKET_PUBLIC)
          .eq("status", "published")
          .in("id", marketIds)
      : Promise.resolve({ data: [] as Market[], error: null }),
    marketIds.length > 0 && visitor
      ? visitor
          .from("posts")
          .select(`${POST_PUBLIC}, profiles(display_name)`)
          .eq("flagged", false)
          .in("market_id", marketIds)
          .order("created_at", { ascending: false })
          .limit(VENDOR_POST_CAP)
      : Promise.resolve({ data: [] as VendorPostRow[], error: null }),
    marketIds.length > 0
      ? supabase
          .from("published_schedules")
          .select(SCHEDULE_PUBLIC)
          .in("market_id", marketIds)
          .order("id")
      : Promise.resolve({ data: [] as MarketSchedule[], error: null }),
  ]);
  if (marketsRes.error) directoryFailed(marketsRes.error);
  if (postsRes.error) directoryFailed(postsRes.error);
  if (scheduleRes.error) directoryFailed(scheduleRes.error);

  return mapVendorDetail({
    slug,
    vendor: vendor as Vendor,
    menus,
    links: links ?? [],
    markets: (marketsRes.data ?? []) as Market[],
    posts: (postsRes.data ?? []) as VendorPostRow[],
    schedules: (scheduleRes.data ?? []) as MarketSchedule[],
    reviews: (reviews ?? []) as ReviewRow[],
  });
});

export async function getLivePosts(limit = 20): Promise<Post[]> {
  const visitor = visitorDb();
  if (!visitor || !publicDb()) return [];
  const markets = await listMarkets();
  const marketById = new Map(markets.map((market) => [market.id, market]));
  if (!marketById.size) return [];
  const { data, error } = await visitor
    .from("posts")
    .select(`${POST_PUBLIC}, profiles(display_name, avatar_url)`)
    .eq("flagged", false)
    .in("market_id", [...marketById.keys()])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data?.length) return [];
  return (
    data as unknown as Array<
      Post & {
        profiles?: { display_name: string | null; avatar_url: string | null };
      }
    >
  ).flatMap((p) => {
    const hall = marketById.get(p.market_id);
    if (!hall) return [];
    return [{
      ...p,
      author_name: p.profiles?.display_name ?? "Regular",
      author_avatar: p.profiles?.avatar_url,
      market_name: hall.name,
      market_slug: hall.slug,
      market_city: hall.city,
    }];
  });
}

async function loadFloorTape(limit: number): Promise<FloorItem[]> {
  const visitor = visitorDb();
  if (!visitor || !publicDb()) return [];
  const [markets, vendors] = await Promise.all([listMarkets(), listVendors()]);
  const marketById = new Map(markets.map((market) => [market.id, market]));
  const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  if (!marketById.size) return [];

  const [{ data: posts, error: postError }, { data: reviews, error: reviewError }] =
    await Promise.all([
      visitor
        .from("posts")
        .select(`${POST_PUBLIC}, profiles(display_name)`)
        .eq("flagged", false)
        .in("market_id", [...marketById.keys()])
        .order("created_at", { ascending: false })
        .limit(limit),
      visitor
        .from("reviews")
        .select(`${REVIEW_PUBLIC}, profiles(display_name)`)
        .eq("flagged", false)
        .in("market_id", [...marketById.keys()])
        .order("created_at", { ascending: false })
        .limit(limit),
    ]);

  if (postError && reviewError) return [];

  const fromPosts = (
    (posts ?? []) as unknown as Array<
      Post & {
        profiles?: { display_name: string | null };
      }
    >
  ).flatMap((p) => {
    const hall = marketById.get(p.market_id);
    if (!hall) return [];
    return [
      reviewFromPost({
        ...p,
        author_name: p.profiles?.display_name ?? "Regular",
        market_name: hall.name,
        market_slug: hall.slug,
      }),
    ];
  });

  const fromReviews = (
    (reviews ?? []) as unknown as Array<
      Review & {
        profiles?: { display_name: string | null };
      }
    >
  ).flatMap((r) => {
    const hall = r.market_id ? marketById.get(r.market_id) : undefined;
    if (!hall) return [];
    const stall = r.vendor_id ? vendorById.get(r.vendor_id) : undefined;
    return [
      reviewFromReview({
        ...r,
        author_name: r.profiles?.display_name ?? "Regular",
        market_name: hall.name,
        market_slug: hall.slug,
        vendor_name: stall?.name ?? null,
        vendor_slug: stall?.slug ?? null,
      }),
    ];
  });

  const merged = mergeReviews([...fromPosts, ...fromReviews]);
  return merged.slice(0, limit);
}

const loadCachedFloorTape = unstable_cache(
  async (limit: number) => loadFloorTape(limit),
  ["floor-tape-v2"],
  { revalidate: DIRECTORY_DATA_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] },
);

export async function getFloorTape(limit = 24): Promise<FloorItem[]> {
  const size = Number.isFinite(limit) ? Math.trunc(limit) : 24;
  if (size < 1) return [];
  return loadCachedFloorTape(size);
}

export async function getFeaturedMarkets() {
  if (!publicDb()) return localFeatured();
  const markets = await listMarkets();
  return markets.filter((market) => market.featured);
}

export async function getOpenToday() {
  const [markets, schedules] = await Promise.all([listMarkets(), listSchedules()]);
  const byMarket = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = byMarket.get(row.market_id) ?? [];
    list.push(row);
    byMarket.set(row.market_id, list);
  }
  return markets.filter((m) => isMarketOpen(byMarket.get(m.id) ?? [], m.province));
}

export async function getCities() {
  const markets = await listMarkets();
  return [...new Set(markets.map((m) => m.city))].sort();
}

export const listSchedules = cache(async function listSchedules(): Promise<MarketSchedule[]> {
  if (!publicDb()) return localSchedules();
  const { schedules } = await listMarketHours();
  return schedules;
});

/**
 * Markets and their hours only. Naming the halls open today must not assemble
 * vendors, stalls, and menus.
 */
export const listMarketHours = cache(async function listMarketHours() {
  if (!publicDb()) return foldSeasonAliases(localMarkets(), localSchedules());
  if (isProductionBuild()) {
    const directory = await getPublishedDirectory();
    return { markets: directory.markets, schedules: directory.schedules };
  }
  return readWithRetry(
    "market hours",
    async () => {
      const [markets, schedules] = await Promise.all([loadCachedMarkets(), loadCachedSchedules()]);
      return foldSeasonAliases(markets, schedules);
    },
    async () => {
      const [markets, schedules] = await Promise.all([
        loadCachedMarkets.fresh(),
        loadCachedSchedules.fresh(),
      ]);
      return foldSeasonAliases(markets, schedules);
    },
  );
});

export async function getSchedules(marketId: string) {
  if (!publicDb()) {
    const m = localMarketBySlug(
      localMarkets().find((x) => x.id === marketId)?.slug ?? "",
    );
    return m?.schedules ?? [];
  }
  const schedules = await listSchedules();
  return schedules.filter((row) => row.market_id === marketId);
}
