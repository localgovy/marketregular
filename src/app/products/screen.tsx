import { cookies, headers } from "next/headers";
import { permanentRedirect } from "next/navigation";
import { after } from "next/server";
import type { Metadata } from "next";
import { ProductsShop } from "@/components/products-shop";
import { listMarkets, listStalls } from "@/lib/data/catalog";
import { productPhoto } from "@/lib/data/product-photos";
import {
  loadCachedCategoryListings,
  loadCategoryCounts,
  loadLandingRails,
  listProducts,
} from "@/lib/data/product-list";
import { copyText, siteCopy } from "@/content/site-copy";
import { isPrefetchRequest, LISTING_AUDIENCE_COOKIE } from "@/lib/listing-audience";
import { recordProductSearch } from "@/lib/record-product-search";
import { takeCatalogSlot } from "@/lib/mail-limit";
import { parseCatalogueSort, type CatalogueSort } from "@/lib/product-browse-href";
import { canonicalProductPath, liveFindPages, parseAisle } from "@/lib/product-catalogue";
import { categoryName, type ShopCategoryCount, type ShopMarketClock, type ShopMarketTile } from "@/lib/products-shop";
import { SHOP_MARKET_PRIORITY } from "@/lib/products-shop-categories";
import {
  isCachedCategoryQuery,
  isShopBrowse,
  parseShopQuery,
} from "@/lib/products-shop-query";
import { loadProductsHubContext } from "@/lib/products-atlas-data";
import { tryAcquireSearchSlot } from "@/lib/search-concurrency";
import { pageMeta } from "@/lib/seo";
import { listingMarkSrc } from "@/lib/format";
import { isMarketOpen } from "@/lib/schedule";

export type ProductQuery = Record<string, string | string[] | undefined>;

function paramsFromRecord(record: ProductQuery | undefined) {
  const params = new URLSearchParams();
  if (!record) return params;
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value) && value[0]) params.set(key, value[0]);
  }
  return params;
}

export function readProductQuery(params: ProductQuery) {
  const query = parseShopQuery(paramsFromRecord(params));
  return {
    q: query.q,
    openRaw: query.openToday ? "1" : "",
    openToday: query.openToday,
    market: query.market,
    dayRaw: query.day,
    day: query.day && query.day !== "today" && query.day !== "weekend" ? Number(query.day) : null,
    aisle: query.aisle,
    sort: query.sort === "name" ? "name" : "",
    shop: query,
  };
}

export async function productsMetadata(input: {
  q?: string;
  filtered: boolean;
  path: string;
}): Promise<Metadata> {
  return pageMeta({
    title: input.q
      ? copyText(siteCopy["/products"].searchTitle, { query: input.q })
      : siteCopy["/products"].title,
    description: copyText(siteCopy["/products"].description),
    path: input.path,
    index: !input.filtered,
  });
}

async function categoryTiles(
  photos: Awaited<ReturnType<typeof loadProductsHubContext>>["photos"],
): Promise<ShopCategoryCount[]> {
  const counts = await loadCategoryCounts();
  return [...counts.entries()]
    .flatMap(([id, row]) => {
      const name = categoryName(id);
      if (!name) return [];
      return [{
        id,
        name,
        count: row.count,
        vendors: row.vendors.size,
        photo: photos.aisle[id]?.url ?? productPhoto(photos, id, id)?.url ?? null,
      }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-CA"));
}

async function marketTiles(): Promise<ShopMarketTile[]> {
  const hub = await loadProductsHubContext(null);
  const stalls = await listStalls();
  const vendorsByMarket = new Map<string, Set<string>>();
  for (const stall of stalls) {
    const set = vendorsByMarket.get(stall.market_id) ?? new Set<string>();
    set.add(stall.id);
    vendorsByMarket.set(stall.market_id, set);
  }
  const now = new Date();
  return hub.markets
    .map((market) => {
      const clock = hub.marketClocks.find((item) => item.slug === market.slug);
      const openToday = clock ? isMarketOpen(clock.schedules, market.province, now) : false;
      return {
        slug: market.slug,
        name: market.name,
        city: market.city,
        vendors: vendorsByMarket.get(market.id)?.size ?? 0,
        logo: listingMarkSrc(market.logo_url),
        hours: "",
        openToday,
      };
    })
    .filter((market) => market.vendors > 0)
    .sort((a, b) => {
      const aPriority = SHOP_MARKET_PRIORITY.indexOf(a.slug as (typeof SHOP_MARKET_PRIORITY)[number]);
      const bPriority = SHOP_MARKET_PRIORITY.indexOf(b.slug as (typeof SHOP_MARKET_PRIORITY)[number]);
      const aRank = aPriority === -1 ? SHOP_MARKET_PRIORITY.length : aPriority;
      const bRank = bPriority === -1 ? SHOP_MARKET_PRIORITY.length : bPriority;
      return aRank - bRank || Number(b.openToday) - Number(a.openToday) || a.name.localeCompare(b.name, "en-CA");
    });
}

export async function ProductsScreen({
  query,
  aisle,
  sort,
}: {
  query?: ProductQuery;
  aisle: string | null;
  sort: CatalogueSort;
}) {
  const shop = query
    ? parseShopQuery(paramsFromRecord(query))
    : parseShopQuery(
        new URLSearchParams(
          [aisle ? `aisle=${encodeURIComponent(aisle)}` : "", sort === "name" ? "sort=name" : ""].filter(Boolean).join("&"),
        ),
      );

  const knownMarkets = shop.market ? await listMarkets() : [];
  if (shop.market && !knownMarkets.some((item) => item.slug === shop.market)) {
    permanentRedirect("/products");
  }

  const hub = await loadProductsHubContext(shop.aisle || aisle);
  const categories = await categoryTiles(hub.photos);
  const markets = await marketTiles();
  const clocks = hub.marketClocks.map((clock) => [
    clock.slug,
    clock.province,
    clock.schedules.map((row) => [row.weekday, row.opens_at, row.closes_at, row.season_start, row.season_end]),
  ] as ShopMarketClock);
  const guides = liveFindPages()
    .filter((page) => ["honey-toronto", "sourdough-toronto", "butter-tarts-toronto", "cheese-toronto", "tea-toronto", "coffee-toronto", "gift-sets-toronto"].includes(page.slug))
    .map((page) => ({ slug: page.slug, term: page.term }));

  let items = [] as Awaited<ReturnType<typeof listProducts>>["items"];
  let total = 0;
  let totalExact = true;
  let rateLimited = false;
  let unavailable = false;
  const searchOutcome = { timedOut: false };

  const browsing = isShopBrowse(shop);
  const cachedCategory = isCachedCategoryQuery(shop) || (!query && Boolean(aisle) && shop.sort === (sort === "name" ? "name" : "match") && !shop.q);

  if (!browsing && !cachedCategory) {
    const rails = await loadLandingRails();
    return (
      <ProductsShop
        initialQuery={shop}
        initialItems={[]}
        initialTotal={0}
        categories={categories}
        markets={markets}
        rails={rails}
        features={rails.features}
        census={hub.census}
        guides={guides}
        renderedAt={hub.renderedAt}
        clocks={clocks}
      />
    );
  }

  if (cachedCategory && shop.aisle) {
    const listed = await loadCachedCategoryListings(shop.aisle, shop.sort === "name" ? "name" : "match");
    items = listed.items;
    total = listed.total;
  } else {
    const release = tryAcquireSearchSlot();
    try {
      const allowed = release !== null && (await takeCatalogSlot());
      rateLimited = !allowed;
      if (allowed) {
        const listed = await listProducts(shop, 0);
        items = listed.items;
        total = listed.total;
        totalExact = listed.totalExact;
        searchOutcome.timedOut = listed.timedOut;
        unavailable = listed.timedOut;
      }
    } finally {
      release?.();
    }
    if (shop.q && !rateLimited && !searchOutcome.timedOut) {
      const headerList = await headers();
      const visitorId = (await cookies()).get(LISTING_AUDIENCE_COOKIE)?.value ?? "";
      after(() =>
        recordProductSearch({
          phrase: shop.q,
          marketSlug: shop.market || null,
          vendorSlugs: [...new Set(items.map((item) => item.vendorSlug))],
          empty: items.length === 0,
          visitorId,
          userAgent: headerList.get("user-agent"),
          prefetch: isPrefetchRequest(headerList),
        }),
      );
    }
  }

  const rails = { weekend: [], gifts: [], handmade: [] };
  return (
    <ProductsShop
      initialQuery={shop}
      initialItems={items}
      initialTotal={total}
      initialTotalExact={totalExact}
      categories={categories}
      markets={markets}
      rails={rails}
      census={hub.census}
      guides={guides}
      renderedAt={hub.renderedAt}
      clocks={[]}
      rateLimited={rateLimited}
      unavailable={unavailable}
    />
  );
}

export { parseCatalogueSort, parseAisle, canonicalProductPath };
