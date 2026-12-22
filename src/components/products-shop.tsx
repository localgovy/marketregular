"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { listShopProducts } from "@/app/actions/products";
import { BackButton } from "@/components/back-button";
import { CaretRightMark, WeekMark } from "@/components/marks";
import { SearchField } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import { useSaves } from "@/components/save-button";
import {
  ChipFace,
  ProductGrid,
  QuickView,
  shopChipClass,
  shopPrimaryButtonClass,
} from "@/components/products-shop-card";
import {
  ActiveFilterChips,
  FiltersColumn,
  FiltersSheet,
  QuickFacets,
  ResultTools,
  SortSheet,
} from "@/components/products-shop-filters";
import { SITE_NAME } from "@/lib/constants";
import { openSignInSlip } from "@/lib/signin-slip";
import { stashPendingSave } from "@/lib/pending-save";
import { documentHasAuthCookie } from "@/lib/supabase/auth-cookie";
import { toggleProduct } from "@/lib/saves";
import { persistProductSave } from "@/app/actions/saves";
import { productDetailJson } from "@/lib/product-saves";
import {
  holidaySeason,
  resultSummary,
  savedProductFromShop,
  type ShopCategoryCount,
  type ShopMarketTile,
  type ShopProduct,
} from "@/lib/products-shop";
import {
  clearShopFilters,
  emptyShopQuery,
  encodeShopQuery,
  isShopBrowse,
  parseShopQuery,
  patchShopQuery,
  shopHref,
  type ProductsShopQuery,
  type ShopSort,
} from "@/lib/products-shop-query";
import { PRODUCT_PAGE } from "@/lib/product-hits";
import { formatCensus } from "@/lib/stall-plate";
import { cn } from "@/lib/utils";
import type { DirectoryCensus } from "@/lib/data/catalog";
import { liveFindPages } from "@/lib/product-catalogue";

const OVERLAY_MARK = "mrProductsOverlay";
const FEATURED = [
  "bread-and-bakery",
  "honey",
  "gifts-and-sets",
  "candles-and-crafts",
  "jewellery-and-accessories",
  "body-care",
  "pies-and-sweets",
  "cheese-and-dairy",
  "preserves-and-sauces",
  "coffee-and-tea",
  "home-and-kitchen",
  "art-and-stationery",
];

function overlayOpenedHere() {
  const state = window.history.state;
  return Boolean(state && typeof state === "object" && OVERLAY_MARK in state && state[OVERLAY_MARK]);
}

export function ProductsShop({
  initialQuery,
  initialItems,
  initialTotal,
  categories,
  markets,
  rails,
  census,
  guides,
  rateLimited = false,
  unavailable = false,
}: {
  initialQuery: ProductsShopQuery;
  initialItems: ShopProduct[];
  initialTotal: number;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  rails: { weekend: ShopProduct[]; gifts: ShopProduct[]; handmade: ShopProduct[] };
  census: DirectoryCensus;
  guides: Array<{ slug: string; term: string }>;
  rateLimited?: boolean;
  unavailable?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [busy, setBusy] = useState(false);
  const [limitNote, setLimitNote] = useState(rateLimited ? "Too many searches from this connection right now. Try again in a few minutes." : "");
  const [failed, setFailed] = useState(unavailable);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [notice, setNotice] = useState("");
  const saves = useSaves();
  const savedIds = useMemo(() => new Set((saves.products ?? []).map((row) => row.slug)), [saves.products]);
  const cache = useRef(new Map<string, { items: ShopProduct[]; total: number }>());
  const focusIndex = useRef<number | null>(null);

  useEffect(() => {
    cache.current.set(encodeShopQuery(patchShopQuery(initialQuery, { open: "", page: 1 })), {
      items: initialItems,
      total: initialTotal,
    });
  }, [initialItems, initialQuery, initialTotal]);

  useEffect(() => {
    function onPop() {
      const next = parseShopQuery(new URLSearchParams(window.location.search));
      setQuery(next);
      const key = encodeShopQuery(patchShopQuery(next, { open: "", page: 1 }));
      const hit = cache.current.get(key);
      if (hit && next.page === 1) {
        setItems(hit.items);
        setTotal(hit.total);
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const index = focusIndex.current;
    if (index == null) return;
    focusIndex.current = null;
    document.querySelector<HTMLElement>(`[data-result-index="${index}"]`)?.focus();
  }, [items.length, query.page]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function go(next: ProductsShopQuery, options?: { replace?: boolean; overlay?: boolean; scroll?: boolean }) {
    const href = shopHref(next);
    const state = options?.overlay ? { [OVERLAY_MARK]: true } : {};
    if (options?.replace) window.history.replaceState(state, "", href);
    else window.history.pushState(state, "", href);
    setQuery(next);
    if (options?.scroll) window.scrollTo(0, 0);
  }

  async function load(next: ProductsShopQuery, append = false) {
    const key = encodeShopQuery(patchShopQuery(next, { open: "", page: 1 }));
    if (!append && next.page === 1) {
      const hit = cache.current.get(key);
      if (hit && hit.items.length >= Math.min(hit.total, PRODUCT_PAGE)) {
        setItems(hit.items);
        setTotal(hit.total);
        setFailed(false);
        return;
      }
    }
    setBusy(true);
    try {
      const result = await listShopProducts({ query: next, offset: append ? items.length : 0 });
      if (result.rateLimited) {
        setLimitNote("Too many searches from this connection right now. The listings already shown are still here. Try again in a few minutes.");
        return;
      }
      if (result.timedOut) {
        setFailed(true);
        return;
      }
      const merged = append ? [...items, ...result.items.filter((item) => !items.some((row) => row.id === item.id))] : result.items;
      setItems(merged);
      setTotal(result.total);
      setFailed(false);
      setLimitNote("");
      if (!append) cache.current.set(key, { items: merged, total: result.total });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function apply(next: ProductsShopQuery, scroll = false) {
    const clean = patchShopQuery(next, { open: "", page: next.page || 1 });
    go(clean, { scroll });
    if (!isShopBrowse(clean)) return;
    void load(clean);
  }

  function openQuick(item: ShopProduct) {
    go(patchShopQuery(query, { open: `quick:${item.id}` }), { overlay: true });
  }

  function closeOverlay() {
    if (overlayOpenedHere()) {
      window.history.back();
      return;
    }
    go(patchShopQuery(query, { open: "" }), { replace: true });
  }

  function saveItem(item: ShopProduct) {
    const product = savedProductFromShop(item);
    if (!product) return;
    const next = `${window.location.pathname}${window.location.search}`;
    if (!documentHasAuthCookie()) {
      stashPendingSave({ kind: "product", product });
      openSignInSlip({ next, name: item.name });
      return;
    }
    const nextSaved = !savedIds.has(product.slug);
    toggleProduct(product);
    void persistProductSave(productDetailJson(product), nextSaved);
    setNotice(nextSaved ? "Saved to your list." : "Removed from your list.");
  }

  const quickId = query.open.startsWith("quick:") ? query.open.slice(6) : "";
  const quickItem = items.find((item) => item.id === quickId) ?? rails.weekend.find((item) => item.id === quickId) ?? rails.gifts.find((item) => item.id === quickId) ?? rails.handmade.find((item) => item.id === quickId) ?? null;
  const shown = items.slice(0, PRODUCT_PAGE * query.page);
  const summary = resultSummary(total, items.length, shown.length);
  const category = query.aisle ? categories.find((item) => item.id === query.aisle) ?? null : null;

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6">
      {!isShopBrowse(query) ? (
        <Landing
          categories={categories}
          markets={markets}
          rails={rails}
          census={census}
          guides={guides}
          savedIds={savedIds}
          onSearch={(q) => apply(patchShopQuery(emptyShopQuery(), { q }), true)}
          onQuick={openQuick}
          onSave={saveItem}
        />
      ) : (
        <Results
          query={query}
          items={shown}
          category={category}
          categories={categories}
          markets={markets}
          summary={summary}
          busy={busy}
          failed={failed}
          limitNote={limitNote}
          filtersOpen={filtersOpen}
          savedIds={savedIds}
          total={total}
          onApply={(next) => apply(next)}
          onSearch={(q) => apply(patchShopQuery(query, { q, page: 1 }), true)}
          onSort={(sort: ShopSort) => apply(patchShopQuery(query, { sort, page: 1 }))}
          onToggleFilters={() => setFiltersOpen((open) => !open)}
          onOpenFilters={() => go(patchShopQuery(query, { open: "filters" }), { overlay: true })}
          onOpenSort={() => go(patchShopQuery(query, { open: "sort" }), { overlay: true })}
          onShowMore={() => {
            const nextPage = query.page + 1;
            focusIndex.current = PRODUCT_PAGE * query.page;
            const next = patchShopQuery(query, { page: nextPage });
            go(next);
            if (items.length < Math.min(total, PRODUCT_PAGE * nextPage) && items.length < 200) void load(next, true);
          }}
          onQuick={openQuick}
          onSave={saveItem}
        />
      )}
      <QuickView
        item={quickItem}
        query={query}
        saved={quickItem ? savedIds.has(savedProductFromShop(quickItem)?.slug ?? "") : false}
        onClose={closeOverlay}
        onSave={saveItem}
      />
      <FiltersSheet
        query={query}
        open={query.open === "filters"}
        categories={categories}
        markets={markets}
        onApply={(next) => apply(patchShopQuery(next, { open: "" }))}
        onClose={closeOverlay}
      />
      <SortSheet
        query={query}
        open={query.open === "sort"}
        onClose={closeOverlay}
        onSort={(sort) => apply(patchShopQuery(query, { sort, page: 1, open: "" }))}
      />
      <p className="sr-only" role="status">{notice}</p>
      {notice ? (
        <div className="fixed bottom-5 left-1/2 z-50 flex max-w-[min(36rem,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 bg-foreground px-4 py-2.5 text-sm text-background">
          <p>{notice}</p>
          <button type="button" className="font-medium underline" onClick={() => setNotice("")}>Dismiss</button>
        </div>
      ) : null}
    </div>
  );
}

function SearchBox({ query, onSearch }: { query: string; onSearch: (q: string) => void }) {
  return (
    <form
      role="search"
      className="flex max-w-xl items-stretch rounded-[2px] border border-foreground bg-receipt focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("q");
        onSearch(typeof value === "string" ? value : "");
      }}
    >
      <SearchField name="q" key={query} defaultValue={query} size="page" joined aria-label="Search products or vendors" placeholder="Honey or candles" />
      <button type="submit" className="find-go stall-chip h-14 shrink-0 px-4 text-base font-medium text-receipt">Search</button>
    </form>
  );
}

function Landing({
  categories,
  markets,
  rails,
  census,
  guides,
  savedIds,
  onSearch,
  onQuick,
  onSave,
}: {
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  rails: { weekend: ShopProduct[]; gifts: ShopProduct[]; handmade: ShopProduct[] };
  census: DirectoryCensus;
  guides: Array<{ slug: string; term: string }>;
  savedIds: ReadonlySet<string>;
  onSearch: (q: string) => void;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  const tiles = FEATURED.flatMap((id) => categories.filter((category) => category.id === id));
  const query = emptyShopQuery();
  return (
    <>
      <section className="grid gap-4">
        <h1>Products from Toronto markets.</h1>
        <p className="type-lede max-w-xl text-muted-foreground">
          Find fresh food, handmade goods and gifts from Toronto and GTA market vendors.
        </p>
        <SearchBox query="" onSearch={onSearch} />
      </section>
      <Rail title="At the markets this weekend" items={rails.weekend} query={query} savedIds={savedIds} onQuick={onQuick} onSave={onSave} href="/products?day=weekend" />
      {holidaySeason() ? (
        <Rail title="Holiday gifts from market stalls" items={rails.gifts} query={query} savedIds={savedIds} onQuick={onQuick} onSave={onSave} href="/products?aisle=gifts-and-sets" />
      ) : null}
      <Rail title="Handmade finds" items={rails.handmade} query={query} savedIds={savedIds} onQuick={onQuick} onSave={onSave} href="/products?aisle=candles-and-crafts" />
      <section className="mt-9">
        <h2>Shop by category</h2>
        <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {tiles.map((category) => (
            <li key={category.id}>
              <Link href={`/products?aisle=${category.id}`} prefetch={false} className="flex h-full flex-col bg-card ring-1 ring-border hover:ring-primary">
                {category.photo ? (
                  <span className="block aspect-[16/10] overflow-hidden bg-secondary">
                    <img src={category.photo} alt="" width={640} height={400} loading="lazy" decoding="async" className="size-full object-cover" />
                  </span>
                ) : null}
                <span className="flex items-center justify-between gap-2 p-3">
                  <span>
                    <span className="block text-base font-medium">{category.name}</span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">
                      {formatCensus(category.count)} items · {formatCensus(category.vendors)} vendors
                    </span>
                  </span>
                  <CaretRightMark size="chip" className="shrink-0" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-9">
        <h2>Shop by market</h2>
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {markets.slice(0, 8).map((market) => (
            <li key={market.slug}>
              <Link href={`/markets/${market.slug}`} prefetch={false} className="flex h-full gap-3 bg-card p-3 ring-1 ring-border hover:ring-primary">
                <StallEmblem src={market.logo} name={market.name} kind="market" size="lg" tone="paper" />
                <span className="grid min-w-0 gap-1">
                  <span className="text-base font-medium">{market.name}</span>
                  <span className="text-sm text-muted-foreground">{market.city} · {formatCensus(market.vendors)} vendors</span>
                  <span className="stall-chip-sm inline-flex w-max items-center gap-1 bg-[#e5eee9] px-2 py-0.5 text-sm font-medium text-board">
                    <WeekMark size="chip" />
                    {market.openToday ? "Open today" : "Market"}
                  </span>
                  {market.hours ? <span className="type-nums text-sm text-muted-foreground">{market.hours}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-9 grid gap-4 bg-card p-5 ring-1 ring-border">
        <h2>Find a product in Toronto</h2>
        <nav aria-label="Toronto product guides" className="flex flex-wrap gap-2">
          {guides.map((guide) => (
            <Link key={guide.slug} href={`/find/${guide.slug}`} prefetch={false} className={shopChipClass}>
              <ChipFace>
                {guide.term.replace(/^General\s+/i, "")}
                <CaretRightMark size="chip" />
              </ChipFace>
            </Link>
          ))}
        </nav>
      </section>
      <div className="mt-8 grid gap-3 sm:grid-cols-3" aria-label={`${SITE_NAME} directory counts`}>
        {[
          [census.menus, "menu items"],
          [census.vendors, "vendors"],
          [census.markets, "markets"],
        ].map(([count, label]) => (
          <div key={String(label)} className="flex items-baseline gap-2 bg-chalk px-4 py-3 ring-1 ring-border">
            <p className="type-census text-3xl leading-none text-board">{formatCensus(Number(count))}</p>
            <p className="text-base text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
    </>
  );
}

function Rail({
  title,
  items,
  query,
  savedIds,
  href,
  onQuick,
  onSave,
}: {
  title: string;
  items: ShopProduct[];
  query: ProductsShopQuery;
  savedIds: ReadonlySet<string>;
  href: string;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  if (!items.length) return null;
  return (
    <section className="mt-9">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2>{title}</h2>
        <Link href={href} prefetch={false} className="inline-flex items-center gap-1 border-b border-current text-sm font-medium text-board">
          See all
          <CaretRightMark size="chip" />
        </Link>
      </div>
      <ul className="grid snap-x snap-mandatory auto-cols-[minmax(168px,180px)] grid-flow-col gap-2.5 overflow-x-auto py-1 sm:auto-cols-[minmax(210px,224px)]">
        {items.map((item, index) => (
          <li key={item.id} className="min-w-0 snap-start">
            <ul>
              <ProductGrid items={[item]} query={query} savedIds={savedIds} eagerCount={index < 2 ? 1 : 0} columns="four" onQuick={onQuick} onSave={onSave} />
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Results({
  query,
  items,
  category,
  categories,
  markets,
  summary,
  busy,
  failed,
  limitNote,
  filtersOpen,
  savedIds,
  total,
  onApply,
  onSearch,
  onSort,
  onToggleFilters,
  onOpenFilters,
  onOpenSort,
  onShowMore,
  onQuick,
  onSave,
}: {
  query: ProductsShopQuery;
  items: ShopProduct[];
  category: ShopCategoryCount | null;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  summary: { title: string; detail: string };
  busy: boolean;
  failed: boolean;
  limitNote: string;
  filtersOpen: boolean;
  savedIds: ReadonlySet<string>;
  total: number;
  onApply: (next: ProductsShopQuery) => void;
  onSearch: (q: string) => void;
  onSort: (sort: ShopSort) => void;
  onToggleFilters: () => void;
  onOpenFilters: () => void;
  onOpenSort: () => void;
  onShowMore: () => void;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  const title = query.q ? `Results for “${query.q}”` : category ? category.name : query.day === "weekend" ? "Products this weekend" : "Browse Toronto market products";
  return (
    <>
      {category && !query.q ? <BackButton href="/products" /> : null}
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1>{title}</h1>
          <p className="mt-2 text-base text-muted-foreground">See what vendors sell and where to find their stalls.</p>
        </div>
        <div className="w-full max-w-xl flex-1">
          <SearchBox query={query.q} onSearch={onSearch} />
        </div>
      </div>
      <div className="mt-3 grid gap-3">
        <QuickFacets query={query} onApply={onApply} />
        <ActiveFilterChips query={query} markets={markets} onApply={onApply} />
      </div>
      <div className="mt-3">
        <ResultTools
          title={busy ? "Loading products…" : summary.title}
          detail={summary.detail}
          query={query}
          filtersOpen={filtersOpen}
          onSort={onSort}
          onToggleFilters={onToggleFilters}
          onOpenFilters={onOpenFilters}
          onOpenSort={onOpenSort}
        />
        <div className={cn("mt-4", filtersOpen && "lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-7")}>
          <FiltersColumn query={query} open={filtersOpen} categories={categories} markets={markets} onApply={onApply} />
          <section aria-label="Products" aria-busy={busy}>
            {limitNote ? <p className="mb-3 bg-card p-4 text-base ring-1 ring-border">{limitNote}</p> : null}
            {failed ? (
              <div className="bg-card p-6 ring-1 ring-border">
                <h2>Search is temporarily unavailable</h2>
                <p className="mt-2 text-base text-muted-foreground">Try again in a moment. You can still browse categories.</p>
              </div>
            ) : items.length === 0 && !busy ? (
              <div className="bg-card p-6 ring-1 ring-border">
                <h2>{query.pickup ? "No online pickup items yet" : "No products match these filters"}</h2>
                <p className="mt-2 text-base text-muted-foreground">
                  {query.pickup
                    ? "Vendors have not turned on online Pickup for these products. Clear the Pickup filter to see items sold at the stall."
                    : "Clear some filters, or try a broader search."}
                </p>
                <button type="button" className={cn(shopPrimaryButtonClass, "mt-3")} onClick={() => onApply(clearShopFilters(query))}>
                  Reset all filters
                </button>
              </div>
            ) : (
              <>
                <ProductGrid items={items} query={query} savedIds={savedIds} columns={filtersOpen ? "results" : "four"} onQuick={onQuick} onSave={onSave} />
                {items.length < total && items.length < 200 ? (
                  <div className="mt-6 flex justify-center">
                    <button type="button" className={shopChipClass} onClick={onShowMore} disabled={busy}>
                      <ChipFace>
                        Show more
                        <CaretRightMark size="chip" />
                      </ChipFace>
                    </button>
                  </div>
                ) : items.length >= 200 && total > 200 ? (
                  <p className="mt-6 text-sm text-muted-foreground">
                    Showing the first 200 listings. Narrow by category, market, or day to see a smaller set.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

export { liveFindPages };
