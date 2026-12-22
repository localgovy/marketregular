"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { CaretLeftMark, CaretRightMark, WeekMark } from "@/components/marks";
import { SearchField } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import { SITE_NAME } from "@/lib/constants";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ChipFace,
  ProductCard,
  ProductGrid,
  QuickView,
  SampleSignIn,
  orderNotice,
} from "@/app/preview/_components/products-preview-card";
import {
  ActiveFilterChips,
  FiltersColumn,
  FiltersSheet,
  QuickFacets,
  ResultTools,
  SortSheet,
  filterCountOf,
} from "@/app/preview/_components/products-preview-filters";
import {
  FEATURED_CATEGORY_IDS,
  POPULAR_SEARCHES,
  PREVIEW_CENSUS,
  PREVIEW_PAGE_SIZE,
  PREVIEW_SNAPSHOT,
  PRODUCTS_PREVIEW_PATH,
  SAVED_STORAGE_KEY,
  categoryGuideLinks,
  categoryHref,
  categoryIntro,
  categoryKinds,
  categoryVendors,
  DAY_OPTIONS,
  clearFilters,
  encodeProductsPreviewQuery,
  exactTotal,
  formatCount,
  guideForQuery,
  hasActiveFilters,
  isBrowsing,
  knownCategoryId,
  landingGuides,
  landingRails,
  listedCategories,
  listedMarkets,
  marketHoursLabel,
  marketOpenToday,
  matchingVendors,
  parseProductsPreviewQuery,
  patchQuery,
  previewChipActiveClass,
  previewChipClass,
  previewHref,
  previewJumps,
  previewPrimaryButtonClass,
  previewResults,
  productById,
  relatedCategoryIds,
  sampleCards,
  searchFromQuery,
  searchHref,
  weekendHref,
  vendorOf,
  vendorExtras,
  type PreviewProduct,
  type ProductsPreviewQuery,
  type SortKey,
} from "@/app/preview/_lib/products-preview";

function textLinkClass() {
  return "inline-flex items-center gap-1 border-b border-current text-sm font-medium text-board hover:text-primary";
}

function searchHint() {
  if (typeof window === "undefined") return "Honey or candles";
  return window.matchMedia("(min-width: 640px)").matches ? "Honey, sourdough, candles" : "Honey or candles";
}

function subscribeHint(onStoreChange: () => void) {
  const media = window.matchMedia("(min-width: 640px)");
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function ProductSearch({
  query,
  onSearch,
  labelledBy,
}: {
  query: string;
  onSearch: (q: string) => void;
  labelledBy?: string;
}) {
  const placeholder = useSyncExternalStore(subscribeHint, searchHint, () => "Honey or candles");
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
      <SearchField
        name="q"
        key={query}
        defaultValue={query}
        size="page"
        joined
        aria-label="Search products or vendors"
        aria-labelledby={labelledBy}
        placeholder={placeholder}
      />
      <button type="submit" className="find-go stall-chip h-14 shrink-0 px-4 text-base font-medium text-receipt">
        Search
      </button>
    </form>
  );
}

function TryRow({ onSearch }: { onSearch: (q: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium text-muted-foreground">Try</span>
      {POPULAR_SEARCHES.map(([label, term]) => (
        <button key={term} type="button" className={previewChipClass} onClick={() => onSearch(term)}>
          <ChipFace>{label}</ChipFace>
        </button>
      ))}
    </div>
  );
}

function FeatureCard({
  item,
  title,
  subtitle,
  href,
}: {
  item: PreviewProduct;
  title: string;
  subtitle: string;
  href: string;
}) {
  const price = formatPrice(item.price);
  return (
    <Link href={href} prefetch={false} className="relative block bg-card text-left ring-1 ring-border">
      <span className="relative block aspect-[3/4] overflow-hidden bg-secondary">
        {item.photo ? (
          <img
            src={item.photo}
            alt=""
            width={480}
            height={640}
            decoding="async"
            fetchPriority="high"
            className="size-full object-cover"
          />
        ) : null}
        {price ? (
          <span className="type-nums absolute top-2.5 left-2.5 -rotate-2 border border-foreground bg-chalk px-2 py-0.5 text-xl">
            {price}
          </span>
        ) : null}
      </span>
      <span className="grid gap-0.5 bg-board px-3 py-2.5 text-chalk">
        <span className="inline-flex items-center gap-1 text-base font-medium">
          {title}
          <CaretRightMark size="chip" />
        </span>
        <span className="text-sm text-chalk/85">{subtitle}</span>
      </span>
    </Link>
  );
}

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-9">
      <div className="mb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2>{title}</h2>
          {description ? <p className="mt-1 max-w-2xl text-base text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ProductRail({
  id,
  title,
  description,
  items,
  action,
  query,
  ordering,
  savedIds,
  onQuick,
  onSave,
  onOrder,
}: {
  id: string;
  title: string;
  description: string;
  items: PreviewProduct[];
  action: ReactNode;
  query: ProductsPreviewQuery;
  ordering: boolean;
  savedIds: ReadonlySet<string>;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  const scroller = useRef<HTMLUListElement>(null);
  function scroll(direction: number) {
    const node = scroller.current;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollBy({ left: direction * node.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" });
  }
  return (
    <Section
      title={title}
      description={description}
      action={
        <div className="flex items-center gap-2">
          {action}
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
      }
    >
      <ul
        id={`rail-${id}`}
        ref={scroller}
        aria-label={title}
        className="grid snap-x snap-mandatory auto-cols-[minmax(168px,180px)] grid-flow-col gap-2.5 overflow-x-auto py-1 sm:auto-cols-[minmax(210px,224px)] sm:gap-3.5"
      >
        {items.map((item, index) => (
          <ProductCard
            key={item.id}
            item={item}
            query={query}
            ordering={ordering}
            preferWeekend={id === "weekend"}
            saved={savedIds.has(item.id)}
            priority={id === "weekend" && index < 2}
            className="snap-start"
            onQuick={onQuick}
            onSave={onSave}
            onOrder={onOrder}
          />
        ))}
      </ul>
    </Section>
  );
}

function CategoryTiles({ ids, sample }: { ids: readonly string[]; sample: boolean }) {
  const tiles = listedCategories(ids);
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
      {tiles.map((category) => (
        <li key={category.id}>
          <Link href={categoryHref(category.id, sample)} prefetch={false} className="flex h-full w-full flex-col bg-card text-left ring-1 ring-border hover:ring-primary">
            {category.photo ? (
              <span className="block aspect-[16/10] overflow-hidden bg-secondary">
                <img src={category.photo} alt="" width={640} height={400} loading="lazy" decoding="async" className="size-full object-cover" />
              </span>
            ) : null}
            <span className="flex items-center justify-between gap-2 p-3">
              <span>
                <span className="block text-base font-medium">{category.name}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {formatCount(category.count)} items · {formatCount(category.vendors)} vendors
                </span>
              </span>
              <CaretRightMark size="chip" className="shrink-0" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function MarketTiles({ ids }: { ids?: readonly string[] }) {
  const tiles = listedMarkets(ids);
  return (
    <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
      {tiles.map((market) => (
        <li key={market.id}>
          <Link href={`/markets/${market.id}`} prefetch={false} className="flex h-full gap-3 bg-card p-3 ring-1 ring-border hover:ring-primary">
            <StallEmblem src={market.logo} name={market.short} kind="market" size="lg" tone="paper" />
            <span className="grid min-w-0 gap-1">
              <span className="text-base font-medium">{market.short}</span>
              <span className="text-sm text-muted-foreground">
                {market.city} · {formatCount(market.vendors)} vendors
              </span>
              <span className="stall-chip-sm inline-flex w-max max-w-full items-center gap-1 bg-[#e5eee9] px-2 py-0.5 text-sm font-medium text-board">
                <WeekMark size="chip" />
                {marketOpenToday(market) ? "Open today" : market.label}
              </span>
              <span className="type-nums text-sm text-muted-foreground">{marketHoursLabel(market)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SellStrip() {
  const steps = [
    ["1. Customize your profile", "Logo, market days, stall numbers and product photos."],
    ["2. Take Pickup and Preorder orders", "Shoppers pay online and collect at your stall."],
    ["3. See market opportunities", "Spot open vendor calls at markets near you."],
  ];
  return (
    <section className="mt-9 grid gap-6 bg-board p-5 text-chalk sm:p-7 lg:grid-cols-[1fr_1.4fr] lg:items-center">
      <div className="grid gap-3">
        <h2 className="text-chalk">Sell on {SITE_NAME}. Free for vendors.</h2>
        <p className="text-chalk/90">
          Join the {formatCount(PREVIEW_CENSUS.vendors)} vendors already listed. Set up your page at no cost, then
          take Pickup and Preorder orders when you are ready.
        </p>
        <Link href="/vendor" prefetch={false} className="stall-chip inline-flex h-11 w-max items-center gap-1.5 bg-chalk px-3.5 text-sm font-medium text-board lg:h-10">
          Claim your stall
          <CaretRightMark size="chip" />
        </Link>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map(([title, line]) => (
          <li key={title} className="border-t-2 border-dashed border-[#8fb2a5] pt-2.5">
            <p className="type-column text-chalk">{title}</p>
            <p className="mt-1 text-sm text-chalk/85">{line}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CensusTiles() {
  const tiles = [
    [PREVIEW_CENSUS.menus, "menu items"],
    [PREVIEW_CENSUS.vendors, "vendors"],
    [PREVIEW_CENSUS.markets, "markets"],
  ] as const;
  return (
    <div className="mt-8 grid gap-3 sm:grid-cols-3" aria-label={`${SITE_NAME} directory counts`}>
      {tiles.map(([count, label]) => (
        <div key={label} className="flex items-baseline gap-2 bg-chalk px-4 py-3 ring-1 ring-border">
          <p className="type-census text-3xl leading-none text-board sm:text-4xl">{formatCount(count)}</p>
          <p className="text-base text-muted-foreground">{label}</p>
        </div>
      ))}
    </div>
  );
}

function GuideBlock() {
  return (
    <section className="mt-9 grid gap-4 bg-card p-5 ring-1 ring-border lg:grid-cols-[1fr_1.4fr] lg:items-center">
      <div>
        <h2>Find a product in Toronto</h2>
        <p className="mt-1 text-base text-muted-foreground">
          Guides list the vendors who sell local favourites. Vendor and item counts on each guide come from the
          directory.
        </p>
      </div>
      <nav aria-label="Toronto product guides" className="flex flex-wrap gap-2">
        {landingGuides.map((guide) => (
          <Link key={guide.id} href={`/find/${guide.id}-toronto`} prefetch={false} className={previewChipClass}>
            <ChipFace>
              {guide.label}
              <CaretRightMark size="chip" />
            </ChipFace>
          </Link>
        ))}
      </nav>
    </section>
  );
}

function VendorStrip({
  label,
  vendors,
}: {
  label: string;
  vendors: Array<{ id: string; name: string; logo: string; rating: number | null; count?: number }>;
}) {
  if (!vendors.length) return null;
  return (
    <nav aria-label={label} className="mb-4 grid gap-2 bg-card p-3 ring-1 ring-border">
      <span className="text-base font-medium text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-wrap gap-2">
        {vendors.map((vendor) => (
          <Link
            key={vendor.id}
            href={`/vendors/${vendor.id}#menu`}
            prefetch={false}
            className="stall-chip-sm relative inline-flex min-h-11 shrink-0 items-center bg-border py-1 pr-3 pl-1 text-sm font-medium hover:bg-foreground/25 lg:min-h-9"
          >
            <ChipFace fillClass="bg-background">
              <StallEmblem src={vendor.logo} name={vendor.name} kind="vendor" size="xs" tone="paper" />
              <span>{vendor.name}</span>
              {vendor.rating != null ? (
                <span className="type-nums text-stamp">{vendor.rating.toFixed(1)}</span>
              ) : null}
              {vendor.count != null ? (
                <span className="text-muted-foreground">{vendor.count} in preview</span>
              ) : null}
            </ChipFace>
          </Link>
        ))}
      </div>
    </nav>
  );
}

function SkeletonGrid() {
  return (
    <>
      <p className="sr-only" role="status">
        Loading products
      </p>
      <ul className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3" aria-hidden>
        {Array.from({ length: 6 }, (_, index) => (
          <li key={index} className="bg-card ring-1 ring-border">
            <div className="aspect-square animate-pulse bg-secondary motion-reduce:animate-none" />
            <div className="grid gap-2 p-3">
              <div className="h-4 animate-pulse bg-secondary motion-reduce:animate-none" />
              <div className="h-4 w-2/3 animate-pulse bg-secondary motion-reduce:animate-none" />
              <div className="h-10 animate-pulse bg-secondary motion-reduce:animate-none" />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const EMPTY_SAVED: string[] = [];
const SAVED_EVENT = "mr-preview-saved";
let savedCache = EMPTY_SAVED;
let savedRaw = "";

function readSavedIds() {
  if (typeof window === "undefined") return EMPTY_SAVED;
  let raw = "[]";
  try {
    raw = window.localStorage.getItem(SAVED_STORAGE_KEY) ?? "[]";
  } catch {
    return savedCache;
  }
  if (raw === savedRaw) return savedCache;
  savedRaw = raw;
  try {
    const stored = JSON.parse(raw);
    savedCache = Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === "string" && productById.has(id))
      : EMPTY_SAVED;
  } catch {
    savedCache = EMPTY_SAVED;
  }
  return savedCache;
}

function subscribeSaved(onStoreChange: () => void) {
  window.addEventListener(SAVED_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(SAVED_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function writeSaved(ids: string[]) {
  savedCache = ids;
  savedRaw = JSON.stringify(ids);
  try {
    window.localStorage.setItem(SAVED_STORAGE_KEY, savedRaw);
  } catch {
    /* Storage can be blocked. The list still lasts for this visit. */
  }
  window.dispatchEvent(new Event(SAVED_EVENT));
}

function cardHandlers(
  savedIds: ReadonlySet<string>,
  onQuick: (item: PreviewProduct) => void,
  onSave: (item: PreviewProduct) => void,
  onOrder: (item: PreviewProduct) => void,
) {
  return { savedIds, onQuick, onSave, onOrder };
}

const OVERLAY_MARK = "mrProductsOverlay";

function overlayOpenedHere() {
  const state = window.history.state;
  return Boolean(state && typeof state === "object" && OVERLAY_MARK in state && state[OVERLAY_MARK]);
}

export function ProductsPreview() {
  const searchParams = useSearchParams();
  const query = parseProductsPreviewQuery(new URLSearchParams(searchParams.toString()));
  const saved = useSyncExternalStore(subscribeSaved, readSavedIds, () => EMPTY_SAVED);
  const [signedIn, setSignedIn] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);
  const [signInItem, setSignInItem] = useState<PreviewProduct | null>(null);
  const [feedback, setFeedback] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState("");
  const [openedOrdering, setOpenedOrdering] = useState<{ id: string; ordering: boolean } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const context = encodeProductsPreviewQuery(patchQuery(query, { page: 1, open: "" }));
  const [expanded, setExpanded] = useState<{ context: string; ids: string[] }>({ context, ids: [] });
  const expandedIds = expanded.context === context ? expanded.ids : [];
  const focusIndex = useRef<number | null>(null);
  const savedIds = new Set(saved);

  useEffect(() => {
    const index = focusIndex.current;
    if (index == null) return;
    focusIndex.current = null;
    document.querySelector<HTMLElement>(`[data-result-index="${index}"]`)?.focus();
  }, [query.page, context]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2800);
    return () => window.clearTimeout(timer);
  }, [notice, noticeTick]);

  if (feedbackOpen !== query.open) {
    setFeedbackOpen(query.open);
    setFeedback("");
  }

  function go(
    next: ProductsPreviewQuery,
    options?: { scroll?: boolean; replace?: boolean; overlay?: boolean },
  ) {
    const href = previewHref(next);
    const state = options?.overlay ? { [OVERLAY_MARK]: true } : {};
    if (options?.replace) window.history.replaceState(state, "", href);
    else window.history.pushState(state, "", href);
    if (options?.scroll) window.scrollTo(0, 0);
  }

  function announce(message: string) {
    setNotice(message);
    setNoticeTick((tick) => tick + 1);
  }

  function search(q: string) {
    setFeedback("");
    go(searchFromQuery(q, query.sample), { scroll: true });
  }

  function openQuick(item: PreviewProduct, ordering?: boolean) {
    setOpenedOrdering(ordering == null ? null : { id: item.id, ordering });
    setFeedback("");
    go(patchQuery(query, { open: `quick:${item.id}` }), { overlay: true });
  }

  function closeOverlay() {
    setFeedback("");
    if (overlayOpenedHere()) {
      window.history.back();
      return;
    }
    go(patchQuery(query, { open: "" }), { replace: true });
  }

  function openSheet(kind: "filters" | "sort") {
    go(patchQuery(query, { open: kind }), { overlay: true });
  }

  function toggleSave(item: PreviewProduct) {
    const current = readSavedIds();
    const next = current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id];
    writeSaved(next);
    announce(next.includes(item.id) ? "Saved to your list." : "Removed from your list.");
  }

  function confirmOrder(item: PreviewProduct) {
    const message = orderNotice(item, query);
    const quickId = query.open.startsWith("quick:") ? query.open.slice("quick:".length) : "";
    if (quickId === item.id) setFeedback(message);
    announce(message);
  }

  function askOrder(item: PreviewProduct) {
    if (signedIn) confirmOrder(item);
    else setSignInItem(item);
  }

  const quickId = query.open.startsWith("quick:") ? query.open.slice("quick:".length) : "";
  const quickItem = quickId ? productById.get(quickId) ?? null : null;
  const actions = cardHandlers(savedIds, openQuick, toggleSave, askOrder);

  let body: ReactNode;
  if (query.view === "samples") body = <SamplesView query={query} {...actions} />;
  else if (query.view === "saved") body = <SavedView saved={saved} query={query} {...actions} onSearch={search} />;
  else if (query.category && !knownCategoryId(query.category)) {
    body = (
      <section className="bg-card p-6 ring-1 ring-border">
        <BackButton href={PRODUCTS_PREVIEW_PATH} />
        <h1 className="mt-3">That category is not in this preview</h1>
        <p className="mt-2 text-base text-muted-foreground">Choose a category from the product page.</p>
      </section>
    );
  } else if (!isBrowsing(query) && !query.view) {
    body = (
      <Landing
        query={query}
        onSearch={search}
        {...actions}
      />
    );
  } else {
    body = (
      <ResultsView
        query={query}
        filtersOpen={filtersOpen}
        expandedIds={expandedIds}
        onToggleExpanded={(id) => {
          setExpanded((current) => {
            const ids = current.context === context ? current.ids : [];
            return {
              context,
              ids: ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id],
            };
          });
        }}
        onShowMore={() => {
          focusIndex.current = PREVIEW_PAGE_SIZE * query.page;
          go(patchQuery(query, { page: query.page + 1 }));
        }}
        onSearch={search}
        onApply={(next) => go(next)}
        onSort={(sort: SortKey) => go(patchQuery(query, { sort, page: 1, open: "" }))}
        onToggleFilters={() => setFiltersOpen((open) => !open)}
        onOpenFilters={() => openSheet("filters")}
        onOpenSort={() => openSheet("sort")}
        {...actions}
      />
    );
  }

  const jumpKey = encodeProductsPreviewQuery(query);
  const knownJump = previewJumps.some((jump) => jump.key === jumpKey);

  return (
    <>
      <div className="border-b-2 border-board bg-board text-chalk">
        <div className="mx-auto flex max-w-[1320px] items-center gap-2 px-4 py-2 sm:flex-wrap sm:px-6">
          <p className="hidden min-w-48 flex-1 text-sm sm:block">
            Products preview. Snapshot {PREVIEW_SNAPSHOT}. Nothing here is saved to an account.
          </p>
          <p className="shrink-0 text-sm sm:hidden">Preview</p>
          <label className="min-w-0 flex-1 text-sm font-medium sm:flex-none">
            <span className="sr-only">Jump to a view</span>
            <select
              className="h-9 w-full max-w-full bg-chalk px-2 text-sm font-medium text-foreground sm:w-auto"
              value={knownJump ? previewJumps.find((jump) => jump.key === jumpKey)?.href ?? previewHref(query) : previewHref(query)}
              onChange={(event) => {
                window.history.pushState({}, "", event.target.value);
                window.scrollTo(0, 0);
              }}
            >
              {knownJump ? null : <option value={previewHref(query)}>This view</option>}
              {previewJumps.map((jump) => (
                <option key={jump.label} value={jump.href}>
                  {jump.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-pressed={query.sample}
            className={cn(
              "stall-chip-sm inline-flex h-11 shrink-0 items-center px-3 text-sm font-medium lg:h-9",
              query.sample ? "bg-stamp text-chalk" : "bg-chalk text-foreground",
            )}
            onClick={() => go(patchQuery(query, { sample: !query.sample }))}
          >
            <span className="sm:hidden">{query.sample ? "Ordering on" : "Ordering off"}</span>
            <span className="hidden sm:inline">{query.sample ? "Sample ordering: on" : "Sample ordering: off"}</span>
          </button>
        </div>
      </div>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6">{body}</div>
      <QuickView
        item={quickItem}
        query={query}
        ordering={
          query.view === "samples" && openedOrdering && openedOrdering.id === quickItem?.id
            ? openedOrdering.ordering
            : query.sample
        }
        saved={quickItem ? savedIds.has(quickItem.id) : false}
        signedIn={signedIn}
        feedback={feedback}
        onClose={closeOverlay}
        onSave={toggleSave}
        onOrder={askOrder}
      />
      <SampleSignIn
        item={signInItem}
        onClose={() => setSignInItem(null)}
        onContinue={(item) => {
          setSignedIn(true);
          setSignInItem(null);
          confirmOrder(item);
        }}
      />
      <FiltersSheet
        query={query}
        open={query.open === "filters"}
        onApply={(next) => {
          go(next, { replace: true });
        }}
        onClose={closeOverlay}
        onClear={() => {
          go(clearFilters(query), { replace: true });
        }}
      />
      <SortSheet
        query={query}
        open={query.open === "sort"}
        onClose={closeOverlay}
        onSort={(sort) => {
          go(patchQuery(query, { sort, page: 1, open: "" }), { replace: true });
        }}
      />
      <p className="sr-only" role="status">
        {notice}
      </p>
      {notice ? (
        <div className="fixed bottom-5 left-1/2 z-50 flex max-w-[min(36rem,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 bg-foreground px-4 py-2.5 text-sm text-background">
          <p>{notice}</p>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              setNotice("");
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </>
  );
}

function Landing({
  query,
  onSearch,
  savedIds,
  onQuick,
  onSave,
  onOrder,
}: {
  query: ProductsPreviewQuery;
  onSearch: (q: string) => void;
  savedIds: ReadonlySet<string>;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  const bakery = productById.get("sourdough-bread-50-whole-wheat-1-loaf");
  const gifts = productById.get("festive-flavours-gift-box");
  const shared = { query, ordering: query.sample, savedIds, onQuick, onSave, onOrder };
  return (
    <>
      <section className="grid items-center gap-6 lg:grid-cols-[1.1fr_1fr] lg:gap-8">
        <div className="grid gap-4">
          <h1>Products from Toronto markets.</h1>
          <p className="type-lede max-w-xl text-muted-foreground">
            Find fresh food, handmade goods and gifts from Toronto and GTA market vendors.
          </p>
          <ProductSearch query={query.q} onSearch={onSearch} />
          <TryRow onSearch={onSearch} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {bakery ? (
            <FeatureCard
              item={bakery}
              title="Bread and bakery"
              subtitle="Sourdough from Sosnicki Organics"
              href={categoryHref("bread-and-bakery", query.sample)}
            />
          ) : null}
          {gifts ? (
            <FeatureCard
              item={gifts}
              title="Holiday gifts"
              subtitle="ChocoSol Traders gift box"
              href={searchHref("gifts", query.sample)}
            />
          ) : null}
        </div>
      </section>
      <aside className="mt-6 flex gap-3 bg-card p-4 ring-1 ring-border" aria-label="Online ordering status">
        <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-stamp" />
        <p>
          <span className="font-medium">Online Pickup and Preorder are not switched on yet.</span> Today every
          product here is sold at the stall.
        </p>
      </aside>
      <ProductRail
        id="weekend"
        title="At the markets this weekend"
        description="Sat Dec 19 and Sun Dec 20 · Toronto and the GTA"
        items={landingRails.weekend}
        action={
          <Link href={weekendHref(query.sample)} prefetch={false} className={textLinkClass()}>
            See all
            <CaretRightMark size="chip" />
          </Link>
        }
        {...shared}
      />
      <ProductRail
        id="gifts"
        title="Holiday gifts from market stalls"
        description="Gift boxes, tasting sets and seasonal sweets from different vendors."
        items={landingRails.holiday}
        action={
          <Link href={searchHref("gifts", query.sample)} prefetch={false} className={textLinkClass()}>
            See gifts
            <CaretRightMark size="chip" />
          </Link>
        }
        {...shared}
      />
      <ProductRail
        id="handmade"
        title="Handmade finds"
        description="Candles, soap, jewellery and ornaments made by market vendors."
        items={landingRails.handmade}
        action={
          <Link href={categoryHref("candles-and-crafts", query.sample)} prefetch={false} className={textLinkClass()}>
            See candles
            <CaretRightMark size="chip" />
          </Link>
        }
        {...shared}
      />
      <Section title="Shop by category" description="Food and handmade goods, with item and vendor counts from this snapshot.">
        <CategoryTiles ids={FEATURED_CATEGORY_IDS} sample={query.sample} />
      </Section>
      <Section
        title="Shop by market"
        description="Some of these markets are open today. Weekend dates are Sat Dec 19 and Sun Dec 20. Check the vendor menu for stall details."
        action={
          <Link href="/markets" prefetch={false} className={textLinkClass()}>
            All markets
            <CaretRightMark size="chip" />
          </Link>
        }
      >
        <MarketTiles />
      </Section>
      <GuideBlock />
      <CensusTiles />
      <SellStrip />
    </>
  );
}

function ResultsView({
  query,
  filtersOpen,
  expandedIds,
  savedIds,
  onToggleExpanded,
  onShowMore,
  onSearch,
  onApply,
  onSort,
  onToggleFilters,
  onOpenFilters,
  onOpenSort,
  onQuick,
  onSave,
  onOrder,
}: {
  query: ProductsPreviewQuery;
  filtersOpen: boolean;
  expandedIds: string[];
  savedIds: ReadonlySet<string>;
  onToggleExpanded: (id: string) => void;
  onShowMore: () => void;
  onSearch: (q: string) => void;
  onApply: (next: ProductsPreviewQuery) => void;
  onSort: (sort: SortKey) => void;
  onToggleFilters: () => void;
  onOpenFilters: () => void;
  onOpenSort: () => void;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  const pending = query.view === "loading";
  const unavailable = query.view === "unavailable";
  const category = knownCategoryId(query.category) ? listedCategories([query.category])[0] ?? null : null;
  const results = previewResults(query);
  const extras = vendorExtras(query, results);
  const guide = query.q ? guideForQuery(query.q) : null;
  const exact = exactTotal(query);
  const columns = filtersOpen ? "results" as const : "four" as const;
  const title = query.q
    ? `Results for “${query.q}”`
    : query.day === "weekend"
      ? "Products this weekend"
      : "Browse Toronto market products";
  const lede = query.q
    ? "See what vendors sell and where to find their stalls."
    : query.day === "weekend"
      ? "Sat Dec 19 and Sun Dec 20 at Toronto and GTA markets."
      : "Browse vendor menus across Toronto and the GTA.";
  const vendors = category && !query.q
    ? categoryVendors(category.id).map((vendor) => ({ ...vendor, count: undefined }))
    : matchingVendors(query.q).map(({ vendor, count }) => ({ ...vendor, count }));
  const vendorLabel = category && !query.q ? `Vendors with ${category.name.toLowerCase()}` : "Matching vendors";

  return (
    <>
      {category ? (
        <>
          <BackButton href={PRODUCTS_PREVIEW_PATH} />
          <section className="mt-3 grid bg-board text-chalk lg:grid-cols-[1.2fr_1fr]">
            <div className="grid content-center gap-3 p-5 sm:p-7">
              <h1 className="text-chalk">{category.name}</h1>
              <p className="max-w-xl text-base text-chalk/90">{categoryIntro(category)}</p>
              <p className="text-base font-medium text-chalk">
                {formatCount(category.count)} items from {formatCount(category.vendors)} vendors
              </p>
              <ProductSearch query={query.q} onSearch={onSearch} />
            </div>
            {category.photo ? (
              <img src={category.photo} alt="" width={800} height={450} decoding="async" className="h-44 w-full object-cover lg:h-full lg:min-h-56" />
            ) : null}
          </section>
          <nav aria-label="Kinds and guides" className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {categoryKinds(category.id).map((kind) => {
              const active = query.kind === kind.term;
              return (
                <button
                  key={kind.term}
                  type="button"
                  aria-pressed={active}
                  className={cn("shrink-0", active ? previewChipActiveClass : previewChipClass)}
                  onClick={() => onApply(patchQuery(query, { kind: active ? "" : kind.term, page: 1 }))}
                >
                  {active ? kind.label : <ChipFace>{kind.label}</ChipFace>}
                </button>
              );
            })}
            {categoryGuideLinks(category.id).map((item) => (
              <Link key={item.id} href={`/find/${item.id}-toronto`} prefetch={false} className={cn(previewChipClass, "shrink-0")}>
                <ChipFace>
                  {item.label} guide
                  <CaretRightMark size="chip" />
                </ChipFace>
              </Link>
            ))}
          </nav>
        </>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1>{title}</h1>
            <p className="mt-2 text-base text-muted-foreground">{lede}</p>
          </div>
          <div className="w-full max-w-xl flex-1">
            <ProductSearch query={query.q} onSearch={onSearch} />
          </div>
        </div>
      )}

      {query.sample ? (
        <p className="mt-3 border border-dashed border-stamp bg-[#f6e6e1] px-3 py-2 text-sm text-stamp">
          <span className="font-medium">Sample state.</span> Ordering is switched on for a few listings so you can
          see the controls. Nothing here is orderable today.
        </p>
      ) : null}

      {unavailable ? null : (
        <div className="mt-3 grid gap-3">
          <QuickFacets query={query} onApply={onApply} />
          <ActiveFilterChips query={query} onApply={onApply} />
        </div>
      )}

      <div className={cn(!unavailable && "mt-3")}>
        {unavailable ? null : (
          <ResultTools
            query={query}
            matched={results.all.length}
            visible={results.visible.length}
            pending={pending}
            filtersOpen={filtersOpen}
            filterCount={filterCountOf(query)}
            onSort={onSort}
            onToggleFilters={onToggleFilters}
            onOpenFilters={onOpenFilters}
            onOpenSort={onOpenSort}
          />
        )}

        <div className={cn("mt-4", !unavailable && filtersOpen && "lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-7")}>
          {unavailable ? null : (
            <FiltersColumn
              query={query}
              open={filtersOpen}
              onApply={onApply}
              onClear={() => onApply(clearFilters(query))}
            />
          )}
          <section aria-label="Products" aria-busy={pending}>
            {unavailable ? (
              <UnavailableNote onRetry={() => onApply(patchQuery(query, { view: "" }))} sample={query.sample} />
            ) : pending ? (
              <SkeletonGrid />
            ) : results.all.length === 0 ? (
              <EmptyResults
                query={query}
                savedIds={savedIds}
                onApply={onApply}
                onSearch={onSearch}
                onQuick={onQuick}
                onSave={onSave}
                onOrder={onOrder}
              />
            ) : (
              <>
                <VendorStrip label={vendorLabel} vendors={vendors} />
                <ProductGrid
                  items={results.visible}
                  query={query}
                  ordering={query.sample}
                  savedIds={savedIds}
                  columns={columns}
                  onQuick={onQuick}
                  onSave={onSave}
                  onOrder={onOrder}
                />
              {extras.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {extras.map(([id, items]) => (
                    <button
                      key={id}
                      type="button"
                      className={previewChipClass}
                      aria-expanded={expandedIds.includes(id)}
                      onClick={() => onToggleExpanded(id)}
                    >
                      <ChipFace>More from {vendorNameFor(items[0]!)}</ChipFace>
                    </button>
                  ))}
                </div>
              ) : null}
              {extras.filter(([id]) => expandedIds.includes(id)).map(([id, items]) => (
                <div key={id} className="mt-6">
                  <h2>More from {vendorNameFor(items[0]!)}</h2>
                  <div className="mt-3">
                    <ProductGrid
                      items={items}
                      query={query}
                      ordering={query.sample}
                      savedIds={savedIds}
                      columns={columns}
                      onQuick={onQuick}
                      onSave={onSave}
                      onOrder={onOrder}
                    />
                  </div>
                </div>
              ))}
              {results.remaining.length ? (
                <div className="mt-6 flex justify-center">
                  <button type="button" className={previewChipClass} onClick={onShowMore}>
                    <ChipFace>
                      Show more
                      <CaretRightMark size="chip" />
                    </ChipFace>
                  </button>
                </div>
              ) : exact != null && exact > results.all.length ? (
                <p className="mt-6 text-sm text-muted-foreground">
                  End of this preview’s {formatCount(results.all.length)} listings. The live page would load 40 at a
                  time, up to 200, and then ask you to narrow the search.
                </p>
              ) : null}
              {guide ? (
                <p className="mt-5">
                  <Link href={`/find/${guide.id}-toronto`} prefetch={false} className={textLinkClass()}>
                    Read the Toronto {guide.label.toLowerCase()} guide
                    <CaretRightMark size="chip" />
                  </Link>
                </p>
              ) : null}
            </>
          )}
        </section>
      </div>
      </div>

      {!pending && !unavailable && results.all.length ? (
        <Section title="Related categories">
          <CategoryTiles
            ids={category ? relatedCategoryIds(category.id) : ["honey", "bread-and-bakery", "candles-and-crafts", "gifts-and-sets"]}
            sample={query.sample}
          />
        </Section>
      ) : null}
      {!pending && !unavailable && category ? <SellStrip /> : null}
    </>
  );
}

function vendorNameFor(item: PreviewProduct) {
  return vendorOf(item).name;
}

function UnavailableNote({ onRetry, sample }: { onRetry: () => void; sample: boolean }) {
  return (
    <div className="grid gap-4">
      <section className="grid gap-3 bg-card p-6 ring-1 ring-border">
        <h2>Search is temporarily unavailable</h2>
        <p className="max-w-2xl text-base text-muted-foreground">
          Try again in a moment. You can still browse categories and markets.
        </p>
        <button type="button" className={cn(previewPrimaryButtonClass, "w-max")} onClick={onRetry}>
          Try again
        </button>
      </section>
      <CategoryTiles ids={["bread-and-bakery", "honey", "candles-and-crafts", "gifts-and-sets"]} sample={sample} />
    </div>
  );
}

function EmptyResults({
  query,
  savedIds,
  onApply,
  onSearch,
  onQuick,
  onSave,
  onOrder,
}: {
  query: ProductsPreviewQuery;
  savedIds: ReadonlySet<string>;
  onApply: (next: ProductsPreviewQuery) => void;
  onSearch: (q: string) => void;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  if (query.pickup) {
    const stallDay = query.day || "weekend";
    const dayLabel = DAY_OPTIONS.find((day) => day.id === stallDay)?.label ?? "This weekend";
    const stallQuery = patchQuery(query, { pickup: false, day: stallDay, page: 1 });
    const stallItems = previewResults(stallQuery).all.slice(0, 4);
    const stallHeading = query.day ? `Sold at the stall · ${dayLabel}` : "Sold at the stall this weekend";
    const stallWhen = query.day ? dayLabel.toLowerCase() : "this weekend";
    return (
      <div>
        <section className="grid gap-3 bg-card p-6 ring-1 ring-border">
          <h2>No online pickup items yet{query.q ? ` for “${query.q}”` : ""}</h2>
          <p className="max-w-3xl text-base text-muted-foreground">
            Vendors have not turned on online Pickup or Preorder for these products. Below are matching items sold
            at the stall {stallWhen}. Save any item to keep it on your list for the market visit.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={previewPrimaryButtonClass}
              onClick={() => onApply(patchQuery(query, { pickup: false, sold: true, day: stallDay, page: 1 }))}
            >
              Browse items sold at the stall
              <CaretRightMark size="chip" />
            </button>
            <button
              type="button"
              className={previewChipClass}
              onClick={() => onApply(patchQuery(query, { pickup: false, page: 1 }))}
            >
              <ChipFace>Clear Pickup filter</ChipFace>
            </button>
            <button
              type="button"
              className={previewChipClass}
              onClick={() => onApply(patchQuery(searchFromQuery("", query.sample), { view: "saved" }))}
            >
              <ChipFace>View saved products</ChipFace>
            </button>
          </div>
        </section>
        {stallItems.length ? (
          <Section title={stallHeading} description="Real listings that match your search and other filters.">
            <ProductGrid
              items={stallItems}
              query={stallQuery}
              ordering={false}
              preferWeekend={!query.day}
              savedIds={savedIds}
              columns="four"
              onQuick={onQuick}
              onSave={onSave}
              onOrder={onOrder}
            />
          </Section>
        ) : null}
      </div>
    );
  }

  const filtered = hasActiveFilters(query);
  return (
    <div>
      <section className="grid gap-3 bg-card p-6 ring-1 ring-border">
        <h2>{filtered ? "No products match these filters" : query.q ? `No products found for “${query.q}”` : "No products to show here"}</h2>
        <p className="max-w-2xl text-base text-muted-foreground">
          {filtered
            ? "Clear some filters to see more stalls. You can also try a broader search."
            : query.q
              ? "Check the spelling or try a broader term, such as honey or candles."
              : "Try a related category, or see what is at the markets this weekend."}
        </p>
        {filtered ? (
          <button type="button" className={cn(previewPrimaryButtonClass, "w-max")} onClick={() => onApply(clearFilters(query))}>
            Reset all filters
          </button>
        ) : null}
      </section>
      <div className="mt-6 grid gap-2">
        <h2>Try another search</h2>
        <TryRow onSearch={onSearch} />
        {query.q && guideForQuery(query.q) ? (
          <Link href={`/find/${guideForQuery(query.q)!.id}-toronto`} prefetch={false} className={cn(textLinkClass(), "mt-2 w-max")}>
            Read the Toronto {guideForQuery(query.q)!.label.toLowerCase()} guide
            <CaretRightMark size="chip" />
          </Link>
        ) : null}
      </div>
      <Section title="Browse by category">
        <CategoryTiles ids={["bread-and-bakery", "honey", "candles-and-crafts", "gifts-and-sets"]} sample={query.sample} />
      </Section>
      <Section title="Markets this weekend" description="Some of these markets are open today. Weekend dates are Sat Dec 19 and Sun Dec 20.">
        <MarketTiles ids={[
          "toronto-botanical-garden-holiday-ecomarket",
          "evergreen-brick-works-saturday-farmers-market",
          "st-lawrence-market",
          "leslieville-farmers-market-east-end-food-hub",
        ]} />
      </Section>
      <SellStrip />
    </div>
  );
}

function SamplesView({
  query,
  savedIds,
  onQuick,
  onSave,
  onOrder,
}: {
  query: ProductsPreviewQuery;
  savedIds: ReadonlySet<string>;
  onQuick: (item: PreviewProduct, ordering?: boolean) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  return (
    <>
      <h1>Product card states</h1>
      <p className="mt-2 max-w-3xl text-base text-muted-foreground">
        Four cards show what shoppers see today: every listing is sold at the stall. The next row is a sample state
        that shows how the same cards look once a vendor switches on online ordering.
      </p>
      <Section
        title="Today: nothing orderable yet"
        description="See stall is the default. No photo uses a vendor plate. No price shows Market price. Alcohol never shows a price."
      >
        <ProductGrid
          items={sampleCards.today}
          query={query}
          ordering={false}
          savedIds={savedIds}
          columns="four"
          onQuick={(item) => onQuick(item, false)}
          onSave={onSave}
          onOrder={onOrder}
        />
      </Section>
      <Section
        title="Sample state: ordering on"
        description="Buy and Preorder collect at the stall. Reserve is for alcohol: pay and show ID at the stall. Orders here are simulated."
      >
        <ProductGrid
          items={sampleCards.ordering}
          query={query}
          ordering
          preferWeekend
          savedIds={savedIds}
          columns="four"
          onQuick={(item) => onQuick(item, true)}
          onSave={onSave}
          onOrder={onOrder}
        />
      </Section>
    </>
  );
}

function SavedView({
  saved,
  query,
  savedIds,
  onQuick,
  onSave,
  onOrder,
  onSearch,
}: {
  saved: string[];
  query: ProductsPreviewQuery;
  savedIds: ReadonlySet<string>;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
  onSearch: (q: string) => void;
}) {
  const items = saved.flatMap((id) => {
    const item = productById.get(id);
    return item ? [item] : [];
  });
  return (
    <>
      <h1>Saved products</h1>
      <p className="mt-2 max-w-2xl text-base text-muted-foreground">
        Keep a list of what you would like to look for at the market. This list stays in this browser only.
      </p>
      {items.length ? (
        <div className="mt-6">
          <ProductGrid
            items={items}
            query={query}
            ordering={query.sample}
            savedIds={savedIds}
            columns="four"
            onQuick={onQuick}
            onSave={onSave}
            onOrder={onOrder}
          />
        </div>
      ) : (
        <section className="mt-6 grid gap-3 bg-card p-6 ring-1 ring-border">
          <h2>No saved products yet</h2>
          <p className="text-base text-muted-foreground">Use Save on a product to keep it here.</p>
          <button type="button" className={cn(previewPrimaryButtonClass, "w-max")} onClick={() => onSearch("")}>
            Browse products
            <CaretRightMark size="chip" />
          </button>
        </section>
      )}
    </>
  );
}
