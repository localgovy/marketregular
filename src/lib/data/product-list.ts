import "server-only";

import { unstable_cache } from "next/cache";
import { listMarkets, listStalls, listVendors } from "@/lib/data/catalog";
import { searchProducts } from "@/lib/data/product-search";
import { requireBuildSnapshot } from "@/lib/data/build-snapshot";
import {
  DIRECTORY_REVALIDATE_SECONDS,
  DIRECTORY_TAG,
  MENU_PRICE_TAG,
} from "@/lib/directory-cache";
import { isInjectionProbe } from "@/lib/injection-probe";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import {
  MAX_PRODUCT_SEARCH_OFFSET,
  MIN_PRODUCT_SEARCH_CHARS,
  PRODUCT_PAGE,
  assertPublicSearchPayload,
} from "@/lib/product-hits";
import {
  offerForShop,
  productHref,
  visibleShopPrice,
  type ShopMarket,
  type ShopProduct,
} from "@/lib/products-shop";
import { UNAFFILIATED_VENDOR_SLUGS } from "@/lib/unaffiliated-vendors";
import { priceBounds, type ProductsShopQuery } from "@/lib/products-shop-query";
import { foldSearchText } from "@/lib/search-text";
import { saleOffer, VENDOR_SALES_OPEN } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";

type ListRow = {
  menu_id: string;
  item_name: string;
  product_category: string | null;
  product_slug: string | null;
  price_cents: number | null;
  vendor_name: string;
  vendor_slug: string;
  markets: Array<{ name?: string; slug?: string; days?: unknown; stall?: unknown }> | null;
  image_url: string | null;
  description: string | null;
  dietary: string[] | null;
  can_buy: boolean | null;
  contains_alcohol: boolean | null;
  total_count: number | null;
};

export type ProductListResult = {
  items: ShopProduct[];
  total: number;
  totalExact: boolean;
  timedOut: boolean;
};

function asDays(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((day): day is number => typeof day === "number" && day >= 0 && day <= 6);
}

function marketsOf(value: ListRow["markets"]): ShopMarket[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((market) => {
    if (!market || typeof market.slug !== "string" || typeof market.name !== "string") return [];
    return [{
      name: market.name,
      slug: market.slug,
      days: asDays(market.days),
      stall: typeof market.stall === "string" && market.stall.trim() ? market.stall.trim() : null,
    }];
  });
}

function listArgs(query: ProductsShopQuery, offset: number) {
  const bounds = priceBounds(query.price);
  const day =
    query.day === "today" || query.day === "weekend" || query.day === ""
      ? null
      : Number(query.day);
  return {
    q: query.q,
    open_today: query.openToday || query.day === "today",
    market_slug: query.market || null,
    day,
    lim: PRODUCT_PAGE,
    off: offset,
    p_category: query.aisle || null,
    p_weekend: query.day === "weekend",
    p_price_min: bounds.min,
    p_price_max: bounds.max,
    p_diet: query.diet.length ? query.diet : null,
    p_has_price: query.hasPrice || Boolean(query.price),
    p_has_photo: query.hasPhoto,
    p_pickup: query.pickup,
    p_sold: query.sold,
    p_kind: query.kind || null,
    p_sort: query.sort,
  };
}

async function readListRows(query: ProductsShopQuery, offset: number): Promise<ListRow[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .rpc("list_products", listArgs(query, offset))
    .abortSignal(AbortSignal.timeout(8000));
  if (error) {
    const message = error.message ?? "";
    if (error.code === "20" || /abort|timeout/i.test(message)) {
      const timeout = new Error("search timed out");
      timeout.name = "SearchTimeout";
      throw timeout;
    }
    throw new Error("Could not list products");
  }
  assertPublicSearchPayload(data);
  return (data ?? []) as ListRow[];
}

async function mapRows(rows: ListRow[]): Promise<ShopProduct[]> {
  const vendors = await listVendors();
  const vendorBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const cardOpen = VENDOR_SALES_OPEN && stripeChargesConfigured();
  return rows.flatMap((row) => {
    if (!row.menu_id || !row.item_name || !row.vendor_slug) return [];
    const vendor = vendorBySlug.get(row.vendor_slug);
    const alcohol = row.contains_alcohol === true || row.product_category === "alcohol";
    const priceCents = visibleShopPrice(row.product_category, row.price_cents, alcohol);
    return [{
      id: row.menu_id,
      name: row.item_name,
      category: row.product_category,
      productSlug: row.product_slug,
      priceCents,
      vendorName: row.vendor_name,
      vendorSlug: row.vendor_slug,
      logoUrl: vendor?.logo_url ?? null,
      ratingAvg: vendor?.rating_avg ?? null,
      reviewCount: vendor?.review_count ?? 0,
      markets: marketsOf(row.markets),
      imageUrl: menuItemPhotoUrl(row.image_url, row.menu_id),
      description: row.description?.trim() ?? "",
      dietary: Array.isArray(row.dietary) ? row.dietary.filter((tag) => typeof tag === "string") : [],
      canBuy: row.can_buy === true,
      containsAlcohol: alcohol,
      saleOffer: offerForShop({
        id: row.menu_id,
        vendorSlug: row.vendor_slug,
        canBuy: row.can_buy === true,
        category: row.product_category,
        containsAlcohol: alcohol,
        priceCents: row.price_cents,
        cardSalesOpen: cardOpen,
      }),
      href: productHref(row.product_slug, row.item_name),
    }];
  });
}

export async function listProducts(
  query: ProductsShopQuery,
  offset = 0,
): Promise<ProductListResult> {
  if (
    isInjectionProbe(query.q) ||
    isInjectionProbe(query.market) ||
    isInjectionProbe(query.aisle) ||
    isInjectionProbe(query.kind)
  ) {
    return { items: [], total: 0, totalExact: true, timedOut: false };
  }
  if (query.q && foldSearchText(query.q).length < MIN_PRODUCT_SEARCH_CHARS) {
    return { items: [], total: 0, totalExact: true, timedOut: false };
  }
  const safeOffset = Math.max(0, Math.min(Math.trunc(offset), MAX_PRODUCT_SEARCH_OFFSET));
  const filteredSearch = Boolean(
    query.aisle ||
      query.market ||
      query.day ||
      query.openToday ||
      query.pickup ||
      query.sold ||
      query.price ||
      query.diet.length ||
      query.hasPrice ||
      query.hasPhoto ||
      query.kind ||
      query.sort !== "match",
  );
  try {
    if (query.q && !filteredSearch) {
      const outcome = { timedOut: false };
      const hits = await searchProducts({ q: query.q, offset: safeOffset, outcome });
      if (outcome.timedOut) return { items: [], total: 0, totalExact: true, timedOut: true };
      const items = await enrichSearchHits(hits);
      const exact = hits.length < PRODUCT_PAGE;
      const total = exact ? safeOffset + hits.length : Math.min(200, safeOffset + hits.length + PRODUCT_PAGE);
      return { items, total, totalExact: exact, timedOut: false };
    }
    const rows = await readListRows(query, safeOffset);
    const items = await mapRows(rows);
    return { items, total: rows[0]?.total_count ?? items.length, totalExact: true, timedOut: false };
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "SearchTimeout" || error.name === "AbortError" || /timed out|abort/i.test(error.message));
    if (!timedOut) throw error;
    return { items: [], total: 0, totalExact: true, timedOut: true };
  }
}

async function enrichSearchHits(hits: Awaited<ReturnType<typeof searchProducts>>): Promise<ShopProduct[]> {
  const supabase = createServiceClient();
  const [vendors, stalls, markets] = await Promise.all([listVendors(), listStalls(), listMarkets()]);
  const vendorBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const marketById = new Map(markets.map((market) => [market.id, market]));
  const stallByVendorMarket = new Map<string, string>();
  for (const stall of stalls) {
    const market = marketById.get(stall.market_id);
    if (!market || !stall.stall?.trim()) continue;
    stallByVendorMarket.set(`${stall.id}\0${market.slug}`, stall.stall.trim());
  }
  const details = new Map<string, { id: string; description: string; dietary: string[]; canBuy: boolean; alcohol: boolean }>();
  if (supabase && hits.length) {
    const slugs = [...new Set(hits.map((hit) => hit.vendorSlug))];
    const ids = slugs.flatMap((slug) => {
      const vendor = vendorBySlug.get(slug);
      return vendor ? [vendor.id] : [];
    });
    const names = [...new Set(hits.map((hit) => hit.itemName))];
    if (ids.length) {
      const { data } = await supabase
        .from("published_menus")
        .select("id, vendor_id, name, description, dietary, can_buy, contains_alcohol, product_category")
        .in("vendor_id", ids)
        .in("name", names);
      for (const row of data ?? []) {
        if (typeof row.id !== "string" || typeof row.vendor_id !== "string" || typeof row.name !== "string") continue;
        details.set(`${row.vendor_id}\0${row.name}`, {
          id: row.id,
          description: typeof row.description === "string" ? row.description.slice(0, 280) : "",
          dietary: Array.isArray(row.dietary) ? row.dietary.filter((tag): tag is string => typeof tag === "string") : [],
          canBuy: row.can_buy === true,
          alcohol: row.contains_alcohol === true || row.product_category === "alcohol",
        });
      }
    }
  }
  return hits.flatMap((hit) => {
    const vendor = vendorBySlug.get(hit.vendorSlug);
    const detail = vendor ? details.get(`${vendor.id}\0${hit.itemName}`) : undefined;
    const id = detail?.id ?? `${hit.vendorSlug}:${hit.itemName}`;
    return [{
      id,
      name: hit.itemName,
      category: hit.category,
      productSlug: hit.productSlug,
      priceCents: hit.priceCents,
      vendorName: hit.vendorName,
      vendorSlug: hit.vendorSlug,
      logoUrl: hit.logoUrl,
      ratingAvg: hit.ratingAvg,
      reviewCount: hit.reviewCount,
      markets: hit.markets.map((market) => ({
        name: market.name,
        slug: market.slug,
        days: market.days,
        stall: stallByVendorMarket.get(`${vendor?.id ?? ""}\0${market.slug}`) ?? null,
      })),
      imageUrl: hit.imageUrl,
      description: detail?.description ?? "",
      dietary: detail?.dietary ?? [],
      canBuy: detail?.canBuy ?? false,
      containsAlcohol: detail?.alcohol ?? hit.category === "alcohol",
      saleOffer: hit.saleOffer,
      href: hit.href,
    }];
  });
}

const LIST_CACHE = {
  revalidate: DIRECTORY_REVALIDATE_SECONDS,
  tags: [DIRECTORY_TAG, MENU_PRICE_TAG],
};

async function cachedCategoryPage(category: string, sort: string) {
  const query = {
    q: "",
    aisle: category,
    market: "",
    day: "" as const,
    openToday: false,
    pickup: false,
    sold: false,
    price: "",
    diet: [] as string[],
    hasPrice: false,
    hasPhoto: false,
    kind: "",
    sort: sort === "name" ? "name" as const : "match" as const,
    page: 1,
    open: "",
  };
  return listProducts(query, 0);
}

export async function loadCachedCategoryListings(category: string, sort: "match" | "name") {
  const snap = await requireBuildSnapshot();
  if (snap) return categoryFromSnapshot(snap, category, sort);
  const load = unstable_cache(
    () => cachedCategoryPage(category, sort),
    ["products-category-v1", category, sort],
    LIST_CACHE,
  );
  return load();
}

async function categoryFromSnapshot(
  snap: NonNullable<Awaited<ReturnType<typeof requireBuildSnapshot>>>,
  category: string,
  sort: "match" | "name",
): Promise<ProductListResult> {
  const vendors = new Map(snap.records().vendors.map((vendor) => [vendor.id, vendor]));
  const markets = new Map(snap.records().markets.map((market) => [market.id, market]));
  const visible = snap.menus().filter((menu) => {
    if (menu.product_category !== category) return false;
    const vendor = vendors.get(menu.vendor_id);
    if (!vendor) return false;
    const halls = snap.linksForVendor(vendor.id).some((link) => markets.get(link.market_id)?.status === "published");
    return halls || UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug);
  });
  const ranked = [...visible].sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name, "en-CA");
    const quality = (menu: (typeof visible)[number]) =>
      (("image_url" in menu && menu.image_url) ? 0 : 2) + (menu.price_cents != null ? 0 : 1);
    return quality(a) - quality(b) || a.name.localeCompare(b.name, "en-CA");
  });
  const cardOpen = VENDOR_SALES_OPEN && stripeChargesConfigured();
  const items = ranked.slice(0, PRODUCT_PAGE).flatMap((menu) => {
    const vendor = vendors.get(menu.vendor_id);
    if (!vendor) return [];
    const halls = snap.linksForVendor(vendor.id).flatMap((link) => {
      const market = markets.get(link.market_id);
      if (!market || market.status !== "published") return [];
      return [{ name: market.name, slug: market.slug, days: link.days, stall: link.stall }];
    });
    if (!halls.length && !UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug)) return [];
    const alcohol = menu.contains_alcohol === true || menu.product_category === "alcohol";
    return [{
      id: menu.id,
      name: menu.name,
      category: menu.product_category ?? null,
      productSlug: menu.product_slug ?? null,
      priceCents: visibleShopPrice(menu.product_category ?? null, menu.price_cents, alcohol),
      vendorName: vendor.name,
      vendorSlug: vendor.slug,
      logoUrl: vendor.logo_url ?? null,
      ratingAvg: vendor.rating_avg ?? null,
      reviewCount: vendor.review_count ?? 0,
      markets: halls,
      imageUrl: menuItemPhotoUrl("image_url" in menu ? menu.image_url : null, menu.id),
      description: menu.description?.trim().slice(0, 280) ?? "",
      dietary: menu.dietary ?? [],
      canBuy: menu.can_buy === true,
      containsAlcohol: alcohol,
      saleOffer: saleOffer({
        id: menu.id,
        vendorSlug: vendor.slug,
        canBuy: menu.can_buy === true,
        category: menu.product_category ?? null,
        containsAlcohol: alcohol,
        priceCents: menu.price_cents,
        cardSalesOpen: cardOpen,
      }),
      href: productHref(menu.product_slug ?? null, menu.name),
    }];
  });
  return { items, total: visible.length, totalExact: true, timedOut: false };
}

function railQuery(patch: Partial<ProductsShopQuery>): ProductsShopQuery {
  return {
    q: "",
    aisle: "",
    market: "",
    day: "",
    openToday: false,
    pickup: false,
    sold: false,
    price: "",
    diet: [],
    hasPrice: false,
    hasPhoto: true,
    kind: "",
    sort: "match",
    page: 1,
    open: "",
    ...patch,
  };
}

const WEEKEND_RAIL_AISLES = [
  "bread-and-bakery",
  "honey",
  "pies-and-sweets",
  "cheese-and-dairy",
  "preserves-and-sauces",
  "meat-and-turkey",
  "vegetables",
  "prepared-foods",
] as const;

function photoListings(items: ShopProduct[]) {
  return items.filter((item) => item.imageUrl && !item.containsAlcohol);
}

function pickRail(items: ShopProduct[], prefer: RegExp, count = 8) {
  const photo = photoListings(items);
  const preferred = photo.filter((item) => prefer.test(item.name));
  const seen = new Set<string>();
  const picked: ShopProduct[] = [];
  for (const item of [...preferred, ...photo]) {
    if (seen.has(item.vendorSlug) || seen.has(item.id)) continue;
    seen.add(item.vendorSlug);
    seen.add(item.id);
    picked.push(item);
    if (picked.length === count) break;
  }
  return picked;
}

function featuredListing(items: ShopProduct[], prefer?: RegExp) {
  const photo = photoListings(items);
  return (
    (prefer ? photo.find((item) => prefer.test(item.name) && item.priceCents != null) : null) ??
    photo.find((item) => item.priceCents != null) ??
    photo[0] ??
    null
  );
}

async function loadLandingRailsUncached() {
  const [weekendPages, gifts, handmade, bakery] = await Promise.all([
    Promise.all(WEEKEND_RAIL_AISLES.map((aisle) => listProducts(railQuery({ day: "weekend", aisle })))),
    listProducts(railQuery({ aisle: "gifts-and-sets" })),
    listProducts(railQuery({ aisle: "candles-and-crafts" })),
    loadCachedCategoryListings("bread-and-bakery", "match"),
  ]);
  const weekend: ShopProduct[] = [];
  const weekendSeen = new Set<string>();
  for (const page of weekendPages) {
    const item = photoListings(page.items).find((row) => !weekendSeen.has(row.vendorSlug));
    if (!item) continue;
    weekend.push(item);
    weekendSeen.add(item.vendorSlug);
    weekendSeen.add(item.id);
  }
  if (weekend.length < 8) {
    for (const item of weekendPages.flatMap((page) => photoListings(page.items))) {
      if (weekendSeen.has(item.id)) continue;
      weekend.push(item);
      weekendSeen.add(item.id);
      if (weekend.length === 8) break;
    }
  }
  const giftItems = pickRail(gifts.items, /gift|box|set|bundle|hamper|basket/i);
  return {
    weekend: weekend.slice(0, 8),
    gifts: giftItems,
    handmade: pickRail(handmade.items, /candle|soap|jewel|ornament|earring|tote/i),
    features: {
      bakery: featuredListing(bakery.items, /sourdough|\bloaf\b|croissant/i),
      gifts: featuredListing(giftItems, /gift|box|set/i),
    },
  };
}

export async function loadLandingRails() {
  const snap = await requireBuildSnapshot();
  if (snap) return loadLandingRailsUncached();
  return unstable_cache(loadLandingRailsUncached, ["products-landing-rails-v3"], LIST_CACHE)();
}

export async function loadCategoryCounts() {
  const snap = await requireBuildSnapshot();
  const counts = new Map<string, { count: number; vendors: Set<string> }>();
  const add = (category: string | null | undefined, vendorId: string) => {
    if (!category) return;
    const row = counts.get(category) ?? { count: 0, vendors: new Set<string>() };
    row.count += 1;
    row.vendors.add(vendorId);
    counts.set(category, row);
  };
  if (snap) {
    const vendors = new Map(snap.records().vendors.map((vendor) => [vendor.id, vendor]));
    const markets = new Map(snap.records().markets.map((market) => [market.id, market]));
    for (const menu of snap.menus()) {
      const vendor = vendors.get(menu.vendor_id);
      if (!vendor) continue;
      const halls = snap.linksForVendor(vendor.id).some((link) => markets.get(link.market_id)?.status === "published");
      if (!halls && !UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug)) continue;
      add(menu.product_category, menu.vendor_id);
    }
  } else {
    const load = unstable_cache(
      async () => {
        const supabase = createServiceClient();
        const tallies: Array<{ category: string; count: number; vendors: string[] }> = [];
        if (!supabase) return tallies;
        const [vendorRows, stallRows, marketRows] = await Promise.all([listVendors(), listStalls(), listMarkets()]);
        const publishedMarkets = new Set(marketRows.filter((market) => market.status === "published").map((market) => market.id));
        const linked = new Set(stallRows.filter((stall) => publishedMarkets.has(stall.market_id)).map((stall) => stall.id));
        const showable = new Set(
          vendorRows.filter((vendor) => linked.has(vendor.id) || UNAFFILIATED_VENDOR_SLUGS.has(vendor.slug)).map((vendor) => vendor.id),
        );
        const counts = new Map<string, { count: number; vendors: Set<string> }>();
        for (let from = 0; from < 80_000; from += 1000) {
          const { data, error } = await supabase
            .from("published_menus")
            .select("product_category, vendor_id")
            .order("id")
            .range(from, from + 999);
          if (error) throw new Error("Could not count product categories");
          const chunk = (data ?? []) as Array<{ product_category: string | null; vendor_id: string }>;
          for (const row of chunk) {
            if (!row.product_category || !showable.has(row.vendor_id)) continue;
            const tally = counts.get(row.product_category) ?? { count: 0, vendors: new Set<string>() };
            tally.count += 1;
            tally.vendors.add(row.vendor_id);
            counts.set(row.product_category, tally);
          }
          if (chunk.length < 1000) break;
        }
        for (const [category, tally] of counts) {
          tallies.push({ category, count: tally.count, vendors: [...tally.vendors] });
        }
        return tallies;
      },
      ["products-category-counts-v3"],
      LIST_CACHE,
    );
    for (const row of await load()) {
      counts.set(row.category, { count: row.count, vendors: new Set(row.vendors) });
    }
  }
  return counts;
}
