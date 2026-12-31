"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { listShopProducts } from "@/app/actions/products";
import { BackButton } from "@/components/back-button";
import { CaretLeftMark, CaretRightMark, WeekMark } from "@/components/marks";
import { headerSuggestionRows, SearchCombobox } from "@/components/search-combobox";
import type { HeaderSearchSuggestions } from "@/lib/header-search-rank";
import { headerQueryWords } from "@/lib/header-match";
import { useSuggestions } from "@/lib/use-suggestions";
import { StallEmblem } from "@/components/stall-emblem";
import { useSaves } from "@/components/save-button";
import {
  ChipFace,
  ProductCard,
  ProductGrid,
  QuickView,
  shopChipActiveClass,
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
import { getSaves, restoreSaves, toggleProduct, type Saves } from "@/lib/saves";
import { persistProductSave } from "@/app/actions/saves";
import { formatHours, isMarketOpen, sessionOnWeekday } from "@/lib/schedule";
import {
  categoryIntro,
  categoryKinds,
  relatedCategoryIds,
  SHOP_MARKET_PRIORITY,
} from "@/lib/products-shop-categories";
import { useNow } from "@/lib/use-now";
import { productDetailJson } from "@/lib/product-saves";
import {
  holidaySeason,
  priceSticker,
  resultSummary,
  savedProductFromShop,
  torontoWeekdayNow,
  weekendDateLabel,
  type ShopCategoryCount,
  type ShopMarketClock,
  type ShopMarketTile,
  type ShopProduct,
} from "@/lib/products-shop";
import {
  clearShopFilters,
  emptyShopQuery,
  encodeShopQuery,
  isCachedCategoryQuery,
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

function copySaves(): Saves {
  const current = getSaves();
  return {
    markets: [...current.markets],
    vendors: [...current.vendors],
    blogs: [...current.blogs],
    listings: current.listings.map((row) => ({ ...row })),
    products: current.products.map((row) => ({ ...row })),
  };
}

function resultKey(query: ProductsShopQuery) {
  return encodeShopQuery(patchShopQuery(query, { open: "", page: 1 }));
}

export function ProductsShop({
  initialQuery,
  initialItems,
  initialTotal,
  initialTotalExact = true,
  categories,
  markets,
  rails,
  features,
  census,
  guides,
  renderedAt,
  clocks,
  rateLimited = false,
  unavailable = false,
}: {
  initialQuery: ProductsShopQuery;
  initialItems: ShopProduct[];
  initialTotal: number;
  initialTotalExact?: boolean;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  rails: { weekend: ShopProduct[]; gifts: ShopProduct[]; handmade: ShopProduct[] };
  features?: { bakery: ShopProduct | null; gifts: ShopProduct | null };
  census: DirectoryCensus;
  guides: Array<{ slug: string; term: string }>;
  renderedAt: number;
  clocks: ShopMarketClock[];
  rateLimited?: boolean;
  unavailable?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [totalExact, setTotalExact] = useState(initialTotalExact);
  const [busy, setBusy] = useState(false);
  const [limitNote, setLimitNote] = useState(rateLimited ? "Too many searches from this connection right now. Try again in a few minutes." : "");
  const [failed, setFailed] = useState(unavailable);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [notice, setNotice] = useState("");
  const saves = useSaves();
  const savedIds = useMemo(() => new Set((saves.products ?? []).map((row) => row.slug)), [saves.products]);
  const cache = useRef(new Map<string, { items: ShopProduct[]; total: number; totalExact: boolean }>());
  const focusIndex = useRef<number | null>(null);
  const requestId = useRef(0);
  const cachedFirstPage = useRef(isCachedCategoryQuery(initialQuery));
  const quickOpener = useRef<HTMLElement | null>(null);
  const nowMs = useNow(renderedAt);

  useEffect(() => {
    cache.current.set(resultKey(initialQuery), {
      items: initialItems,
      total: initialTotal,
      totalExact: initialTotalExact,
    });
  }, [initialItems, initialQuery, initialTotal, initialTotalExact]);

  async function syncFromUrl(next: ProductsShopQuery) {
    setQuery(next);
    if (!isShopBrowse(next)) return;
    const id = ++requestId.current;
    const key = resultKey(next);
    const hit = cache.current.get(key);
    if (hit && next.page === 1) {
      setItems(hit.items);
      setTotal(hit.total);
      setTotalExact(hit.totalExact);
      setFailed(false);
      setLimitNote("");
      return;
    }
    setBusy(true);
    try {
      let loaded = hit?.items ?? [];
      let loadedTotal = hit?.total ?? 0;
      let exact = hit?.totalExact ?? true;
      if (!hit || loaded.length < Math.min(loadedTotal || PRODUCT_PAGE, PRODUCT_PAGE)) {
        const first = await listShopProducts({ query: next, offset: 0 });
        if (id !== requestId.current) return;
        if (first.rateLimited) {
          setLimitNote("Too many searches from this connection right now. The listings already shown are still here. Try again in a few minutes.");
          return;
        }
        if (first.timedOut) {
          setFailed(true);
          return;
        }
        loaded = first.items;
        loadedTotal = first.total;
        exact = first.totalExact;
      }
      while (loaded.length < Math.min(loadedTotal, PRODUCT_PAGE * next.page) && loaded.length < 200) {
        const more = await listShopProducts({ query: next, offset: loaded.length });
        if (id !== requestId.current) return;
        if (more.rateLimited || more.timedOut || more.items.length === 0) break;
        loaded = [...loaded, ...more.items.filter((item) => !loaded.some((row) => row.id === item.id))];
        loadedTotal = more.total;
        exact = more.totalExact;
      }
      setItems(loaded);
      setTotal(loadedTotal);
      setTotalExact(exact);
      setFailed(false);
      setLimitNote("");
      cache.current.set(key, { items: loaded, total: loadedTotal, totalExact: exact });
    } catch {
      if (id === requestId.current) setFailed(true);
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  useEffect(() => {
    const next = parseShopQuery(new URLSearchParams(window.location.search));
    const same =
      resultKey(next) === resultKey(initialQuery) &&
      next.page === initialQuery.page &&
      next.open === initialQuery.open;
    const shortPage = next.page > 1 && initialItems.length < Math.min(initialTotal, PRODUCT_PAGE * next.page);
    const timer = !same || shortPage ? window.setTimeout(() => void syncFromUrl(next), 0) : 0;
    function onPop() {
      const next = parseShopQuery(new URLSearchParams(window.location.search));
      void syncFromUrl(next);
      if (!next.open.startsWith("quick:")) {
        const opener = quickOpener.current;
        quickOpener.current = null;
        window.setTimeout(() => {
          if (opener && document.contains(opener)) opener.focus();
        }, 0);
      }
    }
    window.addEventListener("popstate", onPop);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
    };
    // First load restores the address bar. Later changes go through apply and Back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const id = ++requestId.current;
    const key = resultKey(next);
    if (!append && next.page === 1) {
      const hit = cache.current.get(key);
      if (hit && hit.items.length >= Math.min(hit.total, PRODUCT_PAGE)) {
        setItems(hit.items);
        setTotal(hit.total);
        setTotalExact(hit.totalExact);
        setFailed(false);
        setLimitNote("");
        return;
      }
    }
    setBusy(true);
    try {
      if (append && cachedFirstPage.current) {
        const first = await listShopProducts({ query: next, offset: 0 });
        if (id !== requestId.current) return;
        if (first.rateLimited) {
          setLimitNote("Too many searches from this connection right now. The listings already shown are still here. Try again in a few minutes.");
          return;
        }
        if (first.timedOut) {
          setLimitNote("More listings could not be loaded. The listings already shown are still here.");
          return;
        }
        const second = await listShopProducts({ query: next, offset: PRODUCT_PAGE });
        if (id !== requestId.current) return;
        if (second.rateLimited || second.timedOut) {
          setLimitNote(second.rateLimited
            ? "Too many searches from this connection right now. The listings already shown are still here. Try again in a few minutes."
            : "More listings could not be loaded. The listings already shown are still here.");
          return;
        }
        const merged = [...items];
        for (const item of [...first.items, ...second.items]) {
          if (!merged.some((row) => row.id === item.id)) merged.push(item);
        }
        setItems(merged);
        setTotal(second.total || first.total);
        setTotalExact(true);
        setFailed(false);
        setLimitNote("");
        cachedFirstPage.current = false;
        cache.current.set(key, { items: merged, total: second.total || first.total, totalExact: true });
        return;
      }
      const result = await listShopProducts({ query: next, offset: append ? items.length : 0 });
      if (id !== requestId.current) return;
      if (result.rateLimited) {
        setLimitNote("Too many searches from this connection right now. The listings already shown are still here. Try again in a few minutes.");
        return;
      }
      if (result.timedOut) {
        if (append && items.length) {
          setLimitNote("More listings could not be loaded. The listings already shown are still here.");
          return;
        }
        setFailed(true);
        return;
      }
      const merged = append ? [...items, ...result.items.filter((item) => !items.some((row) => row.id === item.id))] : result.items;
      setItems(merged);
      setTotal(result.total);
      setTotalExact(result.totalExact);
      setFailed(false);
      setLimitNote("");
      if (!append) {
        cachedFirstPage.current = isCachedCategoryQuery(next);
        cache.current.set(key, { items: merged, total: result.total, totalExact: result.totalExact });
      }
    } catch {
      if (id !== requestId.current) return;
      if (append && items.length) setLimitNote("More listings could not be loaded. The listings already shown are still here.");
      else setFailed(true);
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  function apply(next: ProductsShopQuery, scroll = false) {
    const overlay = next.open === "filters" || next.open === "sort" ? next.open : "";
    const clean = patchShopQuery(next, { open: overlay, page: next.page || 1 });
    go(clean, { scroll });
    if (!isShopBrowse(clean)) return;
    void load(patchShopQuery(clean, { open: "" }));
  }

  function openQuick(item: ShopProduct) {
    quickOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    go(patchShopQuery(query, { open: `quick:${item.id}` }), { overlay: true });
  }

  function closeOverlay() {
    const opener = quickOpener.current;
    quickOpener.current = null;
    if (overlayOpenedHere()) {
      window.history.back();
      window.setTimeout(() => {
        if (opener && document.contains(opener)) opener.focus();
      }, 0);
      return;
    }
    go(patchShopQuery(query, { open: "" }), { replace: true });
    window.setTimeout(() => {
      if (opener && document.contains(opener)) opener.focus();
    }, 0);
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
    const before = copySaves();
    toggleProduct(product);
    void persistProductSave(productDetailJson(product), nextSaved)
      .then((canonical) => {
        if (!canonical) {
          restoreSaves(before);
          setNotice("Could not update your saved list.");
          return;
        }
        setNotice(nextSaved ? "Saved to your list." : "Removed from your list.");
      })
      .catch(() => {
        restoreSaves(before);
        setNotice("Could not update your saved list.");
      });
  }

  const quickId = query.open.startsWith("quick:") ? query.open.slice(6) : "";
  const quickItem = items.find((item) => item.id === quickId) ?? rails.weekend.find((item) => item.id === quickId) ?? rails.gifts.find((item) => item.id === quickId) ?? rails.handmade.find((item) => item.id === quickId) ?? null;
  const shown = items.slice(0, PRODUCT_PAGE * query.page);
  const summary = resultSummary(total, items.length, shown.length, totalExact);
  const category = query.aisle ? categories.find((item) => item.id === query.aisle) ?? null : null;

  return (
    <div id="products-shop" className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6">
      {!isShopBrowse(query) ? (
        <Landing
          categories={categories}
          markets={markets}
          clocks={clocks}
          rails={rails}
          features={features ?? { bakery: null, gifts: null }}
          census={census}
          guides={guides}
          savedIds={savedIds}
          nowMs={nowMs}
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
          totalExact={totalExact}
          nowMs={nowMs}
          rateLimited={Boolean(limitNote) && items.length === 0}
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
        nowMs={nowMs}
        saved={quickItem ? savedIds.has(savedProductFromShop(quickItem)?.slug ?? "") : false}
        onClose={closeOverlay}
        onSave={saveItem}
      />
      <FiltersSheet
        query={query}
        open={query.open === "filters"}
        categories={categories}
        markets={markets}
        onApply={(next) => apply(patchShopQuery(next, { open: "filters" }))}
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

const EMPTY_SUGGESTIONS: HeaderSearchSuggestions = {
  guides: [],
  products: [],
  vendors: [],
  markets: [],
  productsFirst: false,
};

function SearchBox({
  query,
  onSearch,
  placeholder = "Honey or candles",
}: {
  query: string;
  onSearch: (q: string) => void;
  placeholder?: string;
}) {
  const [value, setValue] = useState(query);
  const [seen, setSeen] = useState(query);
  if (query !== seen) {
    setSeen(query);
    setValue(query);
  }
  const suggestions = useSuggestions("/api/suggest", value, EMPTY_SUGGESTIONS);
  const rows = useMemo(
    () =>
      suggestions.status === "ready"
        ? headerSuggestionRows(suggestions.data, value.trim(), {
            markets: false,
            seeAllHref: `/products?q=${encodeURIComponent(value.trim())}`,
          }).map((row) =>
            row.kind === "all" ? { ...row, onPick: () => onSearch(value.trim()) } : row,
          )
        : [],
    [onSearch, suggestions.data, suggestions.status, value],
  );
  return (
    <SearchCombobox
      className="max-w-xl"
      fieldClassName="rounded-[2px] border border-foreground bg-receipt focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
      value={value}
      onChange={setValue}
      rows={rows}
      status={suggestions.status}
      onRetry={suggestions.retry}
      onSubmit={onSearch}
      placeholder={placeholder}
      label="Search products or vendors"
      size="page"
      joined
      submitLabel="Search"
      submitClassName="find-go stall-chip h-14 shrink-0 px-4 text-base font-medium text-receipt"
    />
  );
}

function CloseMatches({ query }: { query: string }) {
  const suggestions = useSuggestions("/api/suggest", query, EMPTY_SUGGESTIONS);
  const rows = suggestions.status === "ready"
    ? headerSuggestionRows(suggestions.data, query.trim(), { markets: false, seeAllHref: null }).filter((row) => row.kind !== "all")
    : [];
  if (headerQueryWords(query).length < 2 || rows.length === 0) return null;
  return (
    <div className="mt-4">
      <h3>Close matches</h3>
      <ul className="mt-2 divide-y divide-border border-t border-border">
        {rows.map((row) => (
          <li key={`${row.kind}-${row.href}-${row.name}`}>
            <Link href={row.href} prefetch={false} className="block py-2 font-medium hover:underline">
              {row.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Landing({
  categories,
  markets,
  clocks,
  rails,
  features,
  census,
  guides,
  savedIds,
  nowMs,
  onSearch,
  onQuick,
  onSave,
}: {
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  clocks: ShopMarketClock[];
  rails: { weekend: ShopProduct[]; gifts: ShopProduct[]; handmade: ShopProduct[] };
  features: { bakery: ShopProduct | null; gifts: ShopProduct | null };
  census: DirectoryCensus;
  guides: Array<{ slug: string; term: string }>;
  savedIds: ReadonlySet<string>;
  nowMs: number;
  onSearch: (q: string) => void;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  const tiles = FEATURED.flatMap((id) => categories.filter((category) => category.id === id));
  const query = emptyShopQuery();
  const now = new Date(nowMs);
  const clockBySlug = new Map(clocks.map((clock) => [clock[0], clock]));
  const marketTiles = markets
    .map((market) => {
      const clock = clockBySlug.get(market.slug);
      const schedules = clock?.[2].map(([weekday, opens_at, closes_at, season_start, season_end]) => ({
        weekday,
        opens_at,
        closes_at,
        season_start,
        season_end,
      })) ?? [];
      const today = torontoWeekdayNow(now);
      const todaySession = clock ? sessionOnWeekday(schedules, today, clock[1], now) : null;
      let hours = todaySession ? formatHours(todaySession.opens_at, todaySession.closes_at) : "";
      if (!hours && clock) {
        for (let offset = 1; offset < 7; offset += 1) {
          const session = sessionOnWeekday(schedules, (today + offset) % 7, clock[1], now);
          if (session) {
            hours = formatHours(session.opens_at, session.closes_at);
            break;
          }
        }
      }
      return {
        ...market,
        hours,
        openToday: clock ? isMarketOpen(schedules, clock[1], now) : false,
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
  return (
    <>
      <section className="grid items-center gap-6 lg:grid-cols-[1.1fr_1fr] lg:gap-8">
        <div className="grid gap-4">
          <h1>Products from Toronto markets.</h1>
          <p className="type-lede max-w-xl text-muted-foreground">
            Find fresh food, handmade goods and gifts from Toronto and GTA market vendors.
          </p>
          <SearchBox query="" onSearch={onSearch} placeholder="Honey, sourdough, candles" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">Try</span>
            {[
              ["Honey", "honey"],
              ["Sourdough", "sourdough"],
              ["Gluten-free", "gluten-free"],
              ["Cheese", "cheese"],
              ["Holiday gifts", "gifts"],
              ["Candles", "candles"],
              ["Soap", "soap"],
            ].map(([label, term]) => (
              <button key={term} type="button" className={shopChipClass} onClick={() => onSearch(term)}>
                <ChipFace>{label}</ChipFace>
              </button>
            ))}
          </div>
        </div>
        {features.bakery || features.gifts ? (
          <div className="grid grid-cols-2 gap-3">
            {features.bakery ? (
              <FeatureCard item={features.bakery} title="Bread and bakery" href="/products?aisle=bread-and-bakery" />
            ) : null}
            {features.gifts ? (
              <FeatureCard item={features.gifts} title="Holiday gifts" href="/products?aisle=gifts-and-sets" />
            ) : null}
          </div>
        ) : null}
      </section>
      <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3" aria-label={`${SITE_NAME} directory counts`}>
        {[
          [census.menus, "menu items"],
          [census.vendors, "vendors"],
          [census.markets, "markets"],
        ].map(([count, label]) => (
          <div key={String(label)} className="grid gap-1 bg-chalk px-2.5 py-2.5 ring-1 ring-border sm:px-4 sm:py-3">
            <p className="type-census text-2xl leading-none text-board sm:text-3xl">{formatCensus(Number(count))}</p>
            <p className="text-sm text-muted-foreground sm:text-base">{label}</p>
          </div>
        ))}
      </div>
      <Rail
        title="At the markets this weekend"
        description={`${weekendDateLabel(now)} · Toronto and the GTA`}
        items={rails.weekend}
        query={query}
        savedIds={savedIds}
        nowMs={nowMs}
        onQuick={onQuick}
        onSave={onSave}
        href="/products?day=weekend"
        weekend
      />
      {holidaySeason(now) ? (
        <Rail
          title="Holiday gifts from market stalls"
          description="Gift boxes, tasting sets and seasonal sweets from different vendors."
          items={rails.gifts}
          query={query}
          savedIds={savedIds}
          nowMs={nowMs}
          onQuick={onQuick}
          onSave={onSave}
          href="/products?aisle=gifts-and-sets"
        />
      ) : null}
      <Rail
        title="Handmade finds"
        description="Candles, soap, jewellery and ornaments made by market vendors."
        items={rails.handmade}
        query={query}
        savedIds={savedIds}
        nowMs={nowMs}
        onQuick={onQuick}
        onSave={onSave}
        href="/products?aisle=candles-and-crafts"
      />
      <section className="mt-9">
        <div className="mb-3.5">
          <h2>Shop by category</h2>
          <p className="mt-1 max-w-2xl text-base text-muted-foreground">
            Food and handmade goods, with item and vendor counts from the directory.
          </p>
        </div>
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
        <div className="mb-3.5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2>Shop by market</h2>
            <p className="mt-1 max-w-2xl text-base text-muted-foreground">
              Some of these markets are open today. Weekend dates are {weekendDateLabel(now)}. Check the vendor
              menu for stall details.
            </p>
          </div>
          <Link href="/markets" prefetch={false} className="inline-flex items-center gap-1 border-b border-current text-sm font-medium text-board">
            All markets
            <CaretRightMark size="chip" />
          </Link>
        </div>
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {marketTiles.slice(0, 8).map((market) => (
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
      <section className="mt-9 grid gap-4 bg-card p-5 ring-1 ring-border lg:grid-cols-[1fr_1.4fr] lg:items-center">
        <div>
          <h2>Find a product in Toronto</h2>
          <p className="mt-1 text-base text-muted-foreground">
            Guides list the vendors who sell local favourites. Vendor and item counts on each guide come from the
            directory.
          </p>
        </div>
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
    </>
  );
}

function FeatureCard({ item, title, href }: { item: ShopProduct; title: string; href: string }) {
  const sticker = priceSticker(item);
  return (
    <Link href={href} prefetch={false} className="relative block bg-card text-left ring-1 ring-border">
      <span className="relative block aspect-[3/4] overflow-hidden bg-secondary">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt="" width={480} height={640} decoding="async" fetchPriority="high" className="size-full object-cover" />
        ) : null}
        {sticker?.kind === "price" ? (
          <span className="type-nums absolute top-2.5 left-2.5 -rotate-2 border border-foreground bg-chalk px-2 py-0.5 text-xl">
            {sticker.text}
          </span>
        ) : null}
      </span>
      <span className="grid gap-0.5 bg-board px-3 py-2.5 text-chalk">
        <span className="inline-flex items-center gap-1 text-base font-medium">
          {title}
          <CaretRightMark size="chip" />
        </span>
        <span className="text-sm text-chalk/85">{item.name}</span>
      </span>
    </Link>
  );
}

function Rail({
  title,
  description,
  items,
  query,
  savedIds,
  href,
  nowMs,
  weekend = false,
  onQuick,
  onSave,
}: {
  title: string;
  description: string;
  items: ShopProduct[];
  query: ProductsShopQuery;
  savedIds: ReadonlySet<string>;
  href: string;
  nowMs: number;
  weekend?: boolean;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  const scroller = useRef<HTMLUListElement>(null);
  const cardQuery = weekend ? { ...query, day: "weekend" as const } : query;
  if (!items.length) return null;
  function scroll(direction: number) {
    const node = scroller.current;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollBy({ left: direction * node.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" });
  }
  return (
    <section className="mt-9">
      <div className="mb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2>{title}</h2>
          <p className="mt-1 max-w-2xl text-base text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={href} prefetch={false} className="inline-flex items-center gap-1 border-b border-current text-sm font-medium text-board">
            See all
            <CaretRightMark size="chip" />
          </Link>
          <button
            type="button"
            className="hidden size-10 place-items-center bg-card ring-1 ring-border hover:bg-secondary lg:grid"
            aria-label={`Previous products in ${title}`}
            onClick={() => scroll(-1)}
          >
            <CaretLeftMark size="row" />
          </button>
          <button
            type="button"
            className="hidden size-10 place-items-center bg-card ring-1 ring-border hover:bg-secondary lg:grid"
            aria-label={`Next products in ${title}`}
            onClick={() => scroll(1)}
          >
            <CaretRightMark size="row" />
          </button>
        </div>
      </div>
      <ul ref={scroller} className="grid snap-x snap-mandatory auto-cols-[minmax(168px,180px)] grid-flow-col gap-2.5 overflow-x-auto py-1 sm:auto-cols-[minmax(210px,224px)] sm:gap-3.5">
        {items.map((item, index) => (
          <ProductCard
            key={item.id}
            item={item}
            query={cardQuery}
            saved={savedIds.has(savedProductFromShop(item)?.slug ?? item.id)}
            priority={index < 2}
            nowMs={nowMs}
            className="snap-start"
            onQuick={onQuick}
            onSave={onSave}
          />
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
  totalExact,
  nowMs,
  rateLimited,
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
  totalExact: boolean;
  nowMs: number;
  rateLimited: boolean;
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
  const categoryPage = Boolean(category && !query.q);
  const kinds = category ? categoryKinds(category.id) : [];
  const guides = category
    ? liveFindPages()
        .filter((page) => page.category === category.id)
        .slice(0, 4)
    : [];
  const vendors = [...new Map(items.map((item) => [item.vendorSlug, item])).values()].slice(0, 8);
  const related = category
    ? relatedCategoryIds(category.id).flatMap((id) => categories.filter((item) => item.id === id))
    : [];
  return (
    <>
      {categoryPage ? <BackButton href="/products" /> : null}
      {categoryPage && category ? (
        <>
          <section className="mt-3 grid bg-board text-chalk lg:grid-cols-[1.2fr_1fr]">
            <div className="grid content-center gap-3 p-5 sm:p-7">
              <h1 className="text-chalk">{category.name}</h1>
              <p className="max-w-xl text-base text-chalk/90">{categoryIntro(category.id, category.name)}</p>
              <p className="text-base font-medium text-chalk">
                {formatCensus(category.count)} items from {formatCensus(category.vendors)} vendors
              </p>
              <SearchBox query={query.q} onSearch={onSearch} />
            </div>
            {category.photo ? (
              <img src={category.photo} alt="" width={800} height={450} decoding="async" className="h-44 w-full object-cover lg:h-full lg:min-h-56" />
            ) : null}
          </section>
          {kinds.length || guides.length ? (
            <nav aria-label="Kinds and guides" className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {kinds.map((kind) => {
                const active = query.kind === kind.term;
                return (
                  <button
                    key={kind.term}
                    type="button"
                    aria-pressed={active}
                    className={cn("shrink-0", active ? shopChipActiveClass : shopChipClass)}
                    onClick={() => onApply(patchShopQuery(query, { kind: active ? "" : kind.term, page: 1 }))}
                  >
                    {active ? kind.label : <ChipFace>{kind.label}</ChipFace>}
                  </button>
                );
              })}
              {guides.map((guide) => (
                <Link key={guide.slug} href={`/find/${guide.slug}`} prefetch={false} className={cn(shopChipClass, "shrink-0")}>
                  <ChipFace>
                    {guide.term.replace(/^General\s+/i, "")} guide
                    <CaretRightMark size="chip" />
                  </ChipFace>
                </Link>
              ))}
            </nav>
          ) : null}
        </>
      ) : (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1>{title}</h1>
            <p className="mt-2 text-base text-muted-foreground">See what vendors sell and where to find their stalls.</p>
          </div>
          <div className="w-full max-w-xl flex-1">
            <SearchBox query={query.q} onSearch={onSearch} />
          </div>
        </div>
      )}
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
            {categoryPage && vendors.length ? (
              <nav aria-label={`Vendors with ${category?.name.toLowerCase() ?? "these products"}`} className="mb-4 grid gap-2 bg-card p-3 ring-1 ring-border">
                <span className="text-base font-medium text-muted-foreground">
                  Vendors with {category?.name.toLowerCase()}
                </span>
                <div className="flex min-w-0 flex-wrap gap-2">
                  {vendors.map((vendor) => (
                    <Link
                      key={vendor.vendorSlug}
                      href={`/vendors/${vendor.vendorSlug}#menu`}
                      prefetch={false}
                      className="stall-chip-sm relative inline-flex min-h-11 shrink-0 items-center bg-border py-1 pr-3 pl-1 text-sm font-medium hover:bg-foreground/25 lg:min-h-9"
                    >
                      <ChipFace fillClass="bg-background">
                        <StallEmblem src={vendor.logoUrl} name={vendor.vendorName} kind="vendor" size="xs" tone="paper" />
                        <span>{vendor.vendorName}</span>
                      </ChipFace>
                    </Link>
                  ))}
                </div>
              </nav>
            ) : null}
            {failed ? (
              <div className="bg-card p-6 ring-1 ring-border">
                <h2>Search is temporarily unavailable</h2>
                <p className="mt-2 text-base text-muted-foreground">Try again in a moment. You can still browse categories.</p>
              </div>
            ) : items.length === 0 && !busy && !rateLimited ? (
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
                <CloseMatches query={query.q} />
              </div>
            ) : (
              <>
                <ProductGrid items={items} query={query} savedIds={savedIds} nowMs={nowMs} columns={filtersOpen ? "results" : "four"} onQuick={onQuick} onSave={onSave} />
                {(totalExact ? items.length < total : items.length >= PRODUCT_PAGE && items.length % PRODUCT_PAGE === 0) && items.length < 200 ? (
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
      {categoryPage && related.length ? (
        <section className="mt-9">
          <h2>Related categories</h2>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {related.map((item) => (
              <li key={item.id}>
                <Link href={`/products?aisle=${item.id}`} prefetch={false} className="flex h-full flex-col bg-card ring-1 ring-border hover:ring-primary">
                  {item.photo ? (
                    <span className="block aspect-[16/10] overflow-hidden bg-secondary">
                      <img src={item.photo} alt="" width={640} height={400} loading="lazy" decoding="async" className="size-full object-cover" />
                    </span>
                  ) : null}
                  <span className="flex items-center justify-between gap-2 p-3">
                    <span>
                      <span className="block text-base font-medium">{item.name}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {formatCensus(item.count)} items · {formatCensus(item.vendors)} vendors
                      </span>
                    </span>
                    <CaretRightMark size="chip" className="shrink-0" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export { liveFindPages };
