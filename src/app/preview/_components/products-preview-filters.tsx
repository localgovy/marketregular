"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CaretDownMark, CloseMark, GlyphMark } from "@/components/marks";
import { ChipFace } from "@/app/preview/_components/products-preview-card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DAY_OPTIONS,
  DIET_OPTIONS,
  SORT_OPTIONS,
  categories,
  cleanText,
  clearFilters,
  encodeProductsPreviewQuery,
  facetCount,
  formatCount,
  hasActiveFilters,
  itemOnDay,
  listedMarkets,
  marketOpenToday,
  markets,
  matchingProducts,
  normalizePrice,
  packPrice,
  patchQuery,
  previewChipActiveClass,
  previewChipClass,
  previewPrimaryButtonClass,
  priceFieldError,
  resultSummary,
  sortedCategoryOptions,
  unpackPrice,
  type DayKey,
  type ProductsPreviewQuery,
  type SortKey,
} from "@/app/preview/_lib/products-preview";
import { cn } from "@/lib/utils";

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-border py-3 first:border-t-0 first:pt-1">
      <legend className="mb-2 w-full text-base font-medium">{title}</legend>
      {children}
    </fieldset>
  );
}

function OutlineChip({
  active,
  className,
  children,
  ...props
}: {
  active?: boolean;
  className?: string;
  children: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cn(active ? previewChipActiveClass : previewChipClass, className)} {...props}>
      {active ? children : <ChipFace>{children}</ChipFace>}
    </button>
  );
}

function Option({
  checked,
  label,
  count,
  onSelect,
}: {
  checked: boolean;
  label: string;
  count: number | null;
  onSelect: () => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 py-1 text-sm lg:min-h-0">
      <input
        type="radio"
        checked={checked}
        onChange={onSelect}
        className="size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 flex-1">{label}</span>
      {count != null ? (
        <span className="type-nums text-sm text-muted-foreground">{formatCount(count)}</span>
      ) : null}
    </label>
  );
}

function CheckOption({
  checked,
  label,
  count,
  onChange,
}: {
  checked: boolean;
  label: string;
  count: number | null;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 py-1 text-sm lg:min-h-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 flex-1">{label}</span>
      {count != null ? (
        <span className="type-nums text-sm text-muted-foreground">{formatCount(count)}</span>
      ) : null}
    </label>
  );
}

function FilterFields({
  model,
  idPrefix,
  min,
  max,
  priceError,
  onModel,
  onPrice,
}: {
  model: ProductsPreviewQuery;
  idPrefix: string;
  min: string;
  max: string;
  priceError: string;
  onModel: (next: ProductsPreviewQuery) => void;
  onPrice: (min: string, max: string) => void;
}) {
  const ordering = model.sample;
  const dayBase = facetCount(model, "day");
  const categoryBase = facetCount(model, "aisle");
  const marketBase = facetCount(model, "market");
  const dietBase = facetCount(model, "diet");
  const pickupCount = facetCount(model, "pickup").filter((item) => ordering && item.sample).length;
  const soldCount = facetCount(model, "sold").filter((item) => !(ordering && item.sample)).length;
  const [marketQuery, setMarketQuery] = useState("");
  const marketTerm = cleanText(marketQuery);
  const marketList = listedMarkets().filter((market) => {
    if (!marketTerm) return true;
    return cleanText(`${market.name} ${market.short} ${market.city}`).includes(marketTerm);
  });
  const categoryOptions = sortedCategoryOptions().flatMap((category) => {
    const count = categoryBase.filter((item) => item.category === category.id).length;
    if (!count && model.aisle !== category.id) return [];
    return [{ category, count }];
  });

  function setDay(day: DayKey | "") {
    onModel(patchQuery(model, { day, page: 1 }));
  }

  return (
    <div>
      <FilterGroup title="Availability">
        <Option
          checked={!model.pickup && !model.sold}
          label="All listings"
          count={null}
          onSelect={() => onModel(patchQuery(model, { pickup: false, sold: false, page: 1 }))}
        />
        <Option
          checked={model.pickup}
          label="Pickup available"
          count={pickupCount}
          onSelect={() => onModel(patchQuery(model, { pickup: true, sold: false, page: 1 }))}
        />
        <Option
          checked={model.sold}
          label="Sold at the stall"
          count={soldCount}
          onSelect={() => onModel(patchQuery(model, { pickup: false, sold: true, page: 1 }))}
        />
        {ordering ? null : (
          <p className="mt-1 text-sm text-muted-foreground">
            Online Pickup is not switched on for any vendor yet, so this shows 0.
          </p>
        )}
      </FilterGroup>

      <FilterGroup title="Market day">
        <div className="mt-1 flex flex-wrap gap-1.5">
          <OutlineChip active={!model.day} aria-pressed={!model.day} onClick={() => setDay("")}>
            Any day
          </OutlineChip>
          {DAY_OPTIONS.map((day) => {
            const market = Object.hasOwn(markets, model.market) ? model.market : "";
            const count = dayBase.filter((item) => itemOnDay(item, day.id, market)).length;
            const active = model.day === day.id;
            return (
              <OutlineChip
                key={day.id}
                active={active}
                aria-pressed={active}
                onClick={() => setDay(active ? "" : day.id)}
              >
                {day.label}
                <span className={cn("type-nums", active ? "text-chalk/80" : "text-muted-foreground")}>{count}</span>
              </OutlineChip>
            );
          })}
        </div>
      </FilterGroup>

      <FilterGroup title="Market">
        <label htmlFor={`${idPrefix}-market`} className="sr-only">
          Find a GTA market
        </label>
        <input
          id={`${idPrefix}-market`}
          type="search"
          value={marketQuery}
          onChange={(event) => setMarketQuery(event.target.value)}
          placeholder="Find a GTA market"
          className="mb-2 h-11 w-full border border-border bg-card px-2.5 text-base lg:h-10"
        />
        <Option
          checked={!model.market}
          label="All markets"
          count={null}
          onSelect={() => onModel(patchQuery(model, { market: "", page: 1 }))}
        />
        <p className="mt-2 text-sm font-medium text-muted-foreground">In season now</p>
        {marketList.length ? (
          marketList.map((market) => (
            <Option
              key={market.id}
              checked={model.market === market.id}
              label={`${market.short}${marketOpenToday(market) ? " · open today" : ""}`}
              count={marketBase.filter((item) => item.locs.some((loc) => loc.m === market.id)).length}
              onSelect={() => onModel(patchQuery(model, { market: market.id, page: 1 }))}
            />
          ))
        ) : (
          <p className="text-sm text-muted-foreground">No in-season GTA market matches that name.</p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          Markets that are closed for the season, or outside the GTA, are not listed.
        </p>
      </FilterGroup>

      {!model.category && categoryOptions.length ? (
        <FilterGroup title="Category">
          <Option
            checked={!model.aisle}
            label="All categories"
            count={null}
            onSelect={() => onModel(patchQuery(model, { aisle: "", page: 1 }))}
          />
          {categoryOptions.map(({ category, count }) => (
            <Option
              key={category.id}
              checked={model.aisle === category.id}
              label={category.name}
              count={count}
              onSelect={() => onModel(patchQuery(model, { aisle: category.id, page: 1 }))}
            />
          ))}
        </FilterGroup>
      ) : null}

      <FilterGroup title="Price">
        <p className="text-sm text-muted-foreground">For listings with a price. Canadian dollars.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-sm">
            Min
            <input
              inputMode="decimal"
              value={min}
              onChange={(event) => onPrice(event.target.value, max)}
              className="h-11 border border-border bg-card px-2 text-base lg:h-10"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Max
            <input
              inputMode="decimal"
              value={max}
              onChange={(event) => onPrice(min, event.target.value)}
              className="h-11 border border-border bg-card px-2 text-base lg:h-10"
            />
          </label>
        </div>
        {priceError ? <p className="mt-1 text-sm text-stamp">{priceError}</p> : null}
      </FilterGroup>

      <DietFields model={model} dietBase={dietBase} onModel={onModel} />

      <FilterGroup title="Listing details">
        <CheckOption
          checked={model.hasPrice}
          label="Has price"
          count={facetCount(model, "hasPrice").filter((item) => item.price != null && !item.alcohol).length}
          onChange={(checked) => onModel(patchQuery(model, { hasPrice: checked, page: 1 }))}
        />
        <CheckOption
          checked={model.hasPhoto}
          label="Has photo"
          count={facetCount(model, "hasPhoto").filter((item) => Boolean(item.photo)).length}
          onChange={(checked) => onModel(patchQuery(model, { hasPhoto: checked, page: 1 }))}
        />
      </FilterGroup>
    </div>
  );
}

function DietFields({
  model,
  dietBase,
  onModel,
}: {
  model: ProductsPreviewQuery;
  dietBase: ReturnType<typeof facetCount>;
  onModel: (next: ProductsPreviewQuery) => void;
}) {
  const options = DIET_OPTIONS.flatMap((diet) => {
    const count = dietBase.filter((item) => item.tags.includes(diet.id)).length;
    const checked = model.diet.includes(diet.id);
    if (!count && !checked) return [];
    return [{ ...diet, count, checked }];
  });
  if (!options.length) return null;
  return (
    <FilterGroup title="Dietary tags">
      <p className="text-sm text-muted-foreground">
        Only about 2% of items carry a dietary tag, so counts here are small.
      </p>
      {options.map((diet) => (
        <CheckOption
          key={diet.id}
          checked={diet.checked}
          label={diet.label}
          count={diet.count}
          onChange={(checked) => {
            const next = checked
              ? [...model.diet, diet.id]
              : model.diet.filter((tag) => tag !== diet.id);
            onModel(patchQuery(model, { diet: next, page: 1 }));
          }}
        />
      ))}
    </FilterGroup>
  );
}

export function FilterEditor({
  query,
  live,
  idPrefix,
  onApply,
}: {
  query: ProductsPreviewQuery;
  live: boolean;
  idPrefix: string;
  onApply: (next: ProductsPreviewQuery) => void;
}) {
  const queryKey = encodeProductsPreviewQuery(query);
  const [draft, setDraft] = useState(query);
  const [seenKey, setSeenKey] = useState(queryKey);
  if (seenKey !== queryKey) {
    setSeenKey(queryKey);
    setDraft(query);
  }
  const [min, setMin] = useState(() => unpackPrice(query.price)[0]);
  const [max, setMax] = useState(() => unpackPrice(query.price)[1]);
  const [priceSeen, setPriceSeen] = useState(query.price);
  if (priceSeen !== query.price) {
    setPriceSeen(query.price);
    const [nextMin, nextMax] = unpackPrice(query.price);
    setMin(nextMin);
    setMax(nextMax);
  }
  const model = live || seenKey !== queryKey ? query : draft;
  const priceError = priceFieldError(min, max);
  const packedPrice = priceError ? "" : normalizePrice(packPrice(min, max));
  const pending = patchQuery(model, {
    price: packedPrice,
    page: 1,
    open: "",
  });
  const count = priceError ? 0 : matchingProducts(pending).length;

  function commit(next: ProductsPreviewQuery) {
    onApply(patchQuery(next, { page: 1, open: "" }));
  }

  function change(next: ProductsPreviewQuery) {
    if (live) commit(next);
    else setDraft(next);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (priceError) return;
        const [nextMin, nextMax] = unpackPrice(packedPrice);
        setMin(nextMin);
        setMax(nextMax);
        commit(pending);
      }}
    >
      <FilterFields
        model={model}
        idPrefix={idPrefix}
        min={min}
        max={max}
        priceError={priceError}
        onModel={change}
        onPrice={(nextMin, nextMax) => {
          setMin(nextMin);
          setMax(nextMax);
        }}
      />
      <div className={cn("flex gap-2", live ? "pt-2" : "sticky bottom-0 border-t border-border bg-card py-3")}>
        <button type="submit" className={cn(previewPrimaryButtonClass, "w-full")}>
          Show results
          <span className="type-nums">· {formatCount(count)}</span>
        </button>
      </div>
    </form>
  );
}

export function ActiveFilterChips({
  query,
  onApply,
}: {
  query: ProductsPreviewQuery;
  onApply: (next: ProductsPreviewQuery) => void;
}) {
  const chips: Array<{ key: string; label: string; remove: () => void }> = [];
  if (query.aisle && Object.hasOwn(categories, query.aisle)) {
    chips.push({
      key: "aisle",
      label: categories[query.aisle]!.name,
      remove: () => onApply(patchQuery(query, { aisle: "", page: 1 })),
    });
  }
  if (query.market && Object.hasOwn(markets, query.market)) {
    chips.push({
      key: "market",
      label: markets[query.market]!.short,
      remove: () => onApply(patchQuery(query, { market: "", page: 1 })),
    });
  }
  if (query.day) {
    const day = DAY_OPTIONS.find((item) => item.id === query.day);
    chips.push({
      key: "day",
      label: day?.label ?? query.day,
      remove: () => onApply(patchQuery(query, { day: "", page: 1 })),
    });
  }
  if (query.pickup) {
    chips.push({
      key: "pickup",
      label: "Pickup available",
      remove: () => onApply(patchQuery(query, { pickup: false, page: 1 })),
    });
  }
  if (query.sold) {
    chips.push({
      key: "sold",
      label: "Sold at the stall",
      remove: () => onApply(patchQuery(query, { sold: false, page: 1 })),
    });
  }
  if (query.hasPrice) {
    chips.push({
      key: "hasPrice",
      label: "Has price",
      remove: () => onApply(patchQuery(query, { hasPrice: false, page: 1 })),
    });
  }
  if (query.hasPhoto) {
    chips.push({
      key: "hasPhoto",
      label: "Has photo",
      remove: () => onApply(patchQuery(query, { hasPhoto: false, page: 1 })),
    });
  }
  if (query.kind) {
    chips.push({
      key: "kind",
      label: `Kind: ${query.kind}`,
      remove: () => onApply(patchQuery(query, { kind: "", page: 1 })),
    });
  }
  const [min, max] = unpackPrice(query.price);
  if (min || max) {
    const label = min && max ? `$${min} to $${max}` : min ? `$${min} and up` : `Up to $${max}`;
    chips.push({
      key: "price",
      label,
      remove: () => onApply(patchQuery(query, { price: "", page: 1 })),
    });
  }
  for (const diet of DIET_OPTIONS) {
    if (!query.diet.includes(diet.id)) continue;
    chips.push({
      key: diet.id,
      label: diet.label,
      remove: () =>
        onApply(patchQuery(query, { diet: query.diet.filter((tag) => tag !== diet.id), page: 1 })),
    });
  }
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          className={previewChipActiveClass}
          aria-label={`Remove ${chip.label} filter`}
          onClick={chip.remove}
        >
          <span>{chip.label}</span>
          <CloseMark size="control" />
        </button>
      ))}
      <button
        type="button"
        className="px-1 text-sm font-medium text-stamp underline"
        onClick={() => onApply(clearFilters(query))}
      >
        Clear filters
      </button>
    </div>
  );
}

export function QuickFacets({
  query,
  onApply,
}: {
  query: ProductsPreviewQuery;
  onApply: (next: ProductsPreviewQuery) => void;
}) {
  const pickupCount = facetCount(query, "pickup").filter((item) => query.sample && item.sample).length;
  const items: Array<{ key: string; label: string; pressed: boolean; zero?: boolean; apply: () => void }> = [
    {
      key: "today",
      label: "Selling today",
      pressed: query.day === "today",
      apply: () => onApply(patchQuery(query, { day: query.day === "today" ? "" : "today", page: 1 })),
    },
    {
      key: "weekend",
      label: "This weekend",
      pressed: query.day === "weekend",
      apply: () => onApply(patchQuery(query, { day: query.day === "weekend" ? "" : "weekend", page: 1 })),
    },
    {
      key: "pickup",
      label: `Pickup available · ${pickupCount}`,
      pressed: query.pickup,
      zero: pickupCount === 0,
      apply: () => onApply(patchQuery(query, { pickup: !query.pickup, sold: false, page: 1 })),
    },
    {
      key: "price",
      label: "Has price",
      pressed: query.hasPrice,
      apply: () => onApply(patchQuery(query, { hasPrice: !query.hasPrice, page: 1 })),
    },
    {
      key: "photo",
      label: "Has photo",
      pressed: query.hasPhoto,
      apply: () => onApply(patchQuery(query, { hasPhoto: !query.hasPhoto, page: 1 })),
    },
  ];
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
      {items.map((item) => (
        <OutlineChip
          key={item.key}
          active={item.pressed}
          aria-pressed={item.pressed}
          onClick={item.apply}
          className={cn("shrink-0", item.zero && !item.pressed && "text-muted-foreground")}
        >
          {item.label}
        </OutlineChip>
      ))}
    </div>
  );
}

export function ResultTools({
  query,
  matched,
  visible,
  pending,
  filtersOpen,
  filterCount,
  onSort,
  onToggleFilters,
  onOpenFilters,
  onOpenSort,
}: {
  query: ProductsPreviewQuery;
  matched: number;
  visible: number;
  pending: boolean;
  filtersOpen: boolean;
  filterCount: number;
  onSort: (sort: SortKey) => void;
  onToggleFilters: () => void;
  onOpenFilters: () => void;
  onOpenSort: () => void;
}) {
  const summary = resultSummary(query, matched, visible);
  return (
    <div className="sticky top-[var(--header-lg)] z-30 -mx-4 flex items-center justify-between gap-3 border-y border-border bg-background px-4 py-2 lg:static lg:z-auto lg:mx-0 lg:flex-wrap lg:bg-transparent lg:px-0 lg:py-2.5">
      <div className="min-w-0">
        <p className="text-base font-medium lg:text-xl">{pending ? "Loading products…" : summary.title}</p>
        {!pending && summary.detail ? <p className="hidden text-sm text-muted-foreground lg:block">{summary.detail}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <OutlineChip className="hidden lg:inline-flex" aria-expanded={filtersOpen} onClick={onToggleFilters}>
          <GlyphMark glyph="filter" size="chip" />
          <span>{filtersOpen ? "Hide filters" : "Show filters"}</span>
        </OutlineChip>
        <OutlineChip className="lg:hidden" onClick={onOpenFilters}>
          <GlyphMark glyph="filter" size="chip" />
          <span>Filter{filterCount ? ` (${filterCount})` : ""}</span>
        </OutlineChip>
        <OutlineChip className="lg:hidden" onClick={onOpenSort}>
          <CaretDownMark size="chip" />
          <span>Sort</span>
        </OutlineChip>
        <label className="hidden items-center gap-2 text-sm font-medium lg:inline-flex">
          Sort
          <select
            aria-label="Sort"
            value={query.sort}
            onChange={(event) => onSort(event.target.value as SortKey)}
            className="h-11 border border-foreground bg-card px-2 text-sm font-medium lg:h-10"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function filterCountOf(query: ProductsPreviewQuery) {
  return [
    query.aisle,
    query.market,
    query.day,
    query.pickup,
    query.sold,
    query.price,
    query.diet.length,
    query.hasPrice,
    query.hasPhoto,
    query.kind,
  ].filter(Boolean).length;
}

export function FiltersColumn({
  query,
  open,
  onApply,
  onClear,
}: {
  query: ProductsPreviewQuery;
  open: boolean;
  onApply: (next: ProductsPreviewQuery) => void;
  onClear: () => void;
}) {
  if (!open) return null;
  return (
    <aside className="hidden lg:block lg:self-stretch">
      <div className="sticky top-[var(--header-lg)] max-h-[calc(100vh-var(--header-lg)-1.5rem)] overflow-auto bg-card p-3.5 ring-1 ring-border">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-xl">Filters</h2>
          {hasActiveFilters(query) ? (
            <button type="button" className="text-sm font-medium text-stamp underline" onClick={onClear}>
              Clear
            </button>
          ) : null}
        </div>
        <FilterEditor query={query} live idPrefix="sidebar" onApply={onApply} />
      </div>
    </aside>
  );
}

export function FiltersSheet({
  query,
  open,
  onApply,
  onClose,
  onClear,
}: {
  query: ProductsPreviewQuery;
  open: boolean;
  onApply: (next: ProductsPreviewQuery) => void;
  onClose: () => void;
  onClear: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent
        side="right"
        className="h-dvh w-full max-w-none gap-0 bg-card p-0 text-base text-card-foreground max-lg:[&_[data-slot=sheet-close]]:top-1 max-lg:[&_[data-slot=sheet-close]]:right-1 max-lg:[&_[data-slot=sheet-close]]:size-11 data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]"
      >
        <SheetHeader className="border-b border-border pr-14">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="sr-only">Choose which listings to show.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto px-4">
          {hasActiveFilters(query) ? (
            <button type="button" className="mt-3 text-sm font-medium text-stamp underline" onClick={onClear}>
              Clear filters
            </button>
          ) : null}
          {open ? <FilterEditor query={query} live={false} idPrefix="sheet" onApply={onApply} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function SortSheet({
  query,
  open,
  onClose,
  onSort,
}: {
  query: ProductsPreviewQuery;
  open: boolean;
  onClose: () => void;
  onSort: (sort: SortKey) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 rounded-sm bg-card p-0 text-base text-card-foreground ring-1 ring-border max-lg:[&_[data-slot=dialog-close]]:top-1 max-lg:[&_[data-slot=dialog-close]]:right-1 max-lg:[&_[data-slot=dialog-close]]:size-11 sm:max-w-sm">
        <div className="border-b border-border px-4 py-3 pr-14">
          <DialogTitle>Sort</DialogTitle>
          <DialogDescription className="sr-only">Choose the order of the listings.</DialogDescription>
        </div>
        <div>
          {SORT_OPTIONS.map((option) => {
            const selected = query.sort === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                className={cn(
                  "block min-h-11 w-full border-b border-border px-4 py-3.5 text-left text-base font-medium",
                  selected && "bg-[#e5eee9] text-board",
                )}
                onClick={() => onSort(option.id)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
