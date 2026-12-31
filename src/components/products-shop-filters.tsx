"use client";

import { useState, type ReactNode } from "react";
import { CaretDownMark, CloseMark, GlyphMark } from "@/components/marks";
import { ChipFace, shopChipActiveClass, shopChipClass, shopPrimaryButtonClass } from "@/components/products-shop-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { filterByHeader } from "@/lib/header-match";
import { categoryName, shopDayLabel, type ShopCategoryCount, type ShopMarketTile } from "@/lib/products-shop";
import {
  SHOP_DAYS,
  SHOP_DIETS,
  SHOP_SORTS,
  clearShopFilters,
  hasShopFilters,
  normalizePrice,
  packPrice,
  patchShopQuery,
  priceFieldError,
  unpackPrice,
  type ProductsShopQuery,
  type ShopSort,
} from "@/lib/products-shop-query";
import { cn } from "@/lib/utils";

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-border py-3 first:border-t-0 first:pt-3">
      <legend className="mb-2 px-0 text-base font-medium">{title}</legend>
      {children}
    </fieldset>
  );
}

function Option({
  checked,
  label,
  name,
  onSelect,
}: {
  checked: boolean;
  label: string;
  name: string;
  onSelect: () => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 py-1 text-sm lg:min-h-9">
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="size-4 shrink-0 accent-primary" />
      <span className="min-w-0 flex-1">{label}</span>
    </label>
  );
}

function CheckOption({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 py-1 text-sm lg:min-h-9">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 flex-1">{label}</span>
    </label>
  );
}

function FilterFields({
  query,
  categories,
  markets,
  onApply,
}: {
  query: ProductsShopQuery;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  onApply: (next: ProductsShopQuery) => void;
}) {
  const [min, setMin] = useState(() => unpackPrice(query.price)[0]);
  const [max, setMax] = useState(() => unpackPrice(query.price)[1]);
  const [seen, setSeen] = useState(query.price);
  if (seen !== query.price) {
    setSeen(query.price);
    const [nextMin, nextMax] = unpackPrice(query.price);
    setMin(nextMin);
    setMax(nextMax);
  }
  const priceError = priceFieldError(min, max);
  const [marketQuery, setMarketQuery] = useState("");
  const marketList =
    marketQuery.trim().length < 2
      ? markets
      : filterByHeader(markets, marketQuery, (market) => [market.name, market.city]);

  return (
    <div>
      <FilterGroup title="Availability">
        <Option
          checked={!query.pickup && !query.sold}
          label="All listings"
          name="shop-availability"
          onSelect={() => onApply(patchShopQuery(query, { pickup: false, sold: false, page: 1 }))}
        />
        <Option
          checked={query.pickup}
          label="Pickup available"
          name="shop-availability"
          onSelect={() => onApply(patchShopQuery(query, { pickup: true, sold: false, page: 1 }))}
        />
        <Option
          checked={query.sold}
          label="Sold at the stall"
          name="shop-availability"
          onSelect={() => onApply(patchShopQuery(query, { pickup: false, sold: true, page: 1 }))}
        />
      </FilterGroup>
      <FilterGroup title="Market day">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className={!query.day ? shopChipActiveClass : shopChipClass}
            aria-pressed={!query.day}
            onClick={() => onApply(patchShopQuery(query, { day: "", page: 1 }))}
          >
            {!query.day ? "Any day" : <ChipFace>Any day</ChipFace>}
          </button>
          {SHOP_DAYS.map((day) => {
            const active = query.day === day.id;
            return (
              <button
                key={day.id}
                type="button"
                className={active ? shopChipActiveClass : shopChipClass}
                aria-pressed={active}
                onClick={() => onApply(patchShopQuery(query, { day: active ? "" : day.id, page: 1 }))}
              >
                {active ? day.label : <ChipFace>{day.label}</ChipFace>}
              </button>
            );
          })}
        </div>
      </FilterGroup>
      <FilterGroup title="Market">
        <input
          type="search"
          value={marketQuery}
          onChange={(event) => setMarketQuery(event.target.value)}
          placeholder="Find a market"
          aria-label="Find a market"
          className="mb-2 h-11 w-full border border-border bg-card px-2.5 text-base lg:h-10"
        />
        <Option
          checked={!query.market}
          label="All markets"
          name="shop-market"
          onSelect={() => onApply(patchShopQuery(query, { market: "", page: 1 }))}
        />
        {marketList.map((market) => (
          <Option
            key={market.slug}
            checked={query.market === market.slug}
            label={market.name}
            name="shop-market"
            onSelect={() => onApply(patchShopQuery(query, { market: market.slug, page: 1 }))}
          />
        ))}
      </FilterGroup>
      {!query.aisle || query.q ? (
        <FilterGroup title="Category">
          <Option
            checked={!query.aisle}
            label="All categories"
            name="shop-category"
            onSelect={() => onApply(patchShopQuery(query, { aisle: "", page: 1 }))}
          />
          {categories.map((category) => (
            <Option
              key={category.id}
              checked={query.aisle === category.id}
              label={category.name}
              name="shop-category"
              onSelect={() => onApply(patchShopQuery(query, { aisle: category.id, page: 1 }))}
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
              onChange={(event) => setMin(event.target.value)}
              className="h-11 border border-border bg-card px-2 text-base lg:h-10"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Max
            <input
              inputMode="decimal"
              value={max}
              onChange={(event) => setMax(event.target.value)}
              className="h-11 border border-border bg-card px-2 text-base lg:h-10"
            />
          </label>
        </div>
        {priceError ? <p className="mt-1 text-sm text-stamp">{priceError}</p> : null}
        <button
          type="button"
          className={cn(shopPrimaryButtonClass, "mt-2 w-full")}
          onClick={() => {
            if (priceError) return;
            onApply(patchShopQuery(query, { price: normalizePrice(packPrice(min, max)), hasPrice: true, page: 1 }));
          }}
        >
          Apply price
        </button>
      </FilterGroup>
      <FilterGroup title="Dietary tags">
        <p className="text-sm text-muted-foreground">Listed by the vendor. Confirm allergies before buying.</p>
        {SHOP_DIETS.map((diet) => (
          <CheckOption
            key={diet.id}
            checked={query.diet.includes(diet.id)}
            label={diet.label}
            onChange={(checked) => {
              const dietNext = checked ? [...query.diet, diet.id] : query.diet.filter((tag) => tag !== diet.id);
              onApply(patchShopQuery(query, { diet: dietNext, page: 1 }));
            }}
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Listing details">
        <CheckOption
          checked={query.hasPrice}
          label="Has price"
          onChange={(checked) => onApply(patchShopQuery(query, { hasPrice: checked, page: 1 }))}
        />
        <CheckOption
          checked={query.hasPhoto}
          label="Has photo"
          onChange={(checked) => onApply(patchShopQuery(query, { hasPhoto: checked, page: 1 }))}
        />
      </FilterGroup>
    </div>
  );
}

export function filterCountOf(query: ProductsShopQuery) {
  return [
    query.market,
    query.day,
    query.pickup,
    query.sold,
    query.price,
    query.diet.length,
    query.hasPrice,
    query.hasPhoto,
    query.kind,
    query.q && query.aisle,
  ].filter(Boolean).length;
}

export function ActiveFilterChips({
  query,
  markets,
  onApply,
}: {
  query: ProductsShopQuery;
  markets: ShopMarketTile[];
  onApply: (next: ProductsShopQuery) => void;
}) {
  const chips: Array<{ key: string; label: string; remove: () => void }> = [];
  if (query.aisle && query.q) {
    chips.push({
      key: "aisle",
      label: categoryName(query.aisle) ?? query.aisle,
      remove: () => onApply(patchShopQuery(query, { aisle: "", page: 1 })),
    });
  }
  if (query.market) {
    chips.push({
      key: "market",
      label: markets.find((market) => market.slug === query.market)?.name ?? query.market,
      remove: () => onApply(patchShopQuery(query, { market: "", page: 1 })),
    });
  }
  if (query.day) {
    chips.push({
      key: "day",
      label: shopDayLabel(query.day),
      remove: () => onApply(patchShopQuery(query, { day: "", page: 1 })),
    });
  }
  if (query.pickup) chips.push({ key: "pickup", label: "Pickup available", remove: () => onApply(patchShopQuery(query, { pickup: false, page: 1 })) });
  if (query.sold) chips.push({ key: "sold", label: "Sold at the stall", remove: () => onApply(patchShopQuery(query, { sold: false, page: 1 })) });
  if (query.hasPrice) chips.push({ key: "hasPrice", label: "Has price", remove: () => onApply(patchShopQuery(query, { hasPrice: false, page: 1 })) });
  if (query.hasPhoto) chips.push({ key: "hasPhoto", label: "Has photo", remove: () => onApply(patchShopQuery(query, { hasPhoto: false, page: 1 })) });
  if (query.price) chips.push({ key: "price", label: "Price", remove: () => onApply(patchShopQuery(query, { price: "", page: 1 })) });
  for (const diet of query.diet) {
    chips.push({
      key: diet,
      label: SHOP_DIETS.find((item) => item.id === diet)?.label ?? diet,
      remove: () => onApply(patchShopQuery(query, { diet: query.diet.filter((tag) => tag !== diet), page: 1 })),
    });
  }
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          className={shopChipActiveClass}
          aria-label={`Remove ${chip.label} filter`}
          onClick={chip.remove}
        >
          <span>{chip.label}</span>
          <CloseMark size="control" />
        </button>
      ))}
      <button type="button" className="min-h-11 px-1 text-sm font-medium text-stamp underline" onClick={() => onApply(clearShopFilters(query))}>
        Clear filters
      </button>
    </div>
  );
}

export function QuickFacets({
  query,
  onApply,
}: {
  query: ProductsShopQuery;
  onApply: (next: ProductsShopQuery) => void;
}) {
  const items = [
    { key: "today", label: "Selling today", pressed: query.day === "today", apply: () => onApply(patchShopQuery(query, { day: query.day === "today" ? "" : "today", page: 1 })) },
    { key: "weekend", label: "This weekend", pressed: query.day === "weekend", apply: () => onApply(patchShopQuery(query, { day: query.day === "weekend" ? "" : "weekend", page: 1 })) },
    { key: "pickup", label: "Pickup available", pressed: query.pickup, apply: () => onApply(patchShopQuery(query, { pickup: !query.pickup, sold: false, page: 1 })) },
    { key: "price", label: "Has price", pressed: query.hasPrice, apply: () => onApply(patchShopQuery(query, { hasPrice: !query.hasPrice, page: 1 })) },
    { key: "photo", label: "Has photo", pressed: query.hasPhoto, apply: () => onApply(patchShopQuery(query, { hasPhoto: !query.hasPhoto, page: 1 })) },
  ];
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={item.pressed}
          className={cn("shrink-0", item.pressed ? shopChipActiveClass : shopChipClass)}
          onClick={item.apply}
        >
          {item.pressed ? item.label : <ChipFace>{item.label}</ChipFace>}
        </button>
      ))}
    </div>
  );
}

export function ResultTools({
  title,
  detail,
  query,
  filtersOpen,
  onSort,
  onToggleFilters,
  onOpenFilters,
  onOpenSort,
}: {
  title: string;
  detail: string;
  query: ProductsShopQuery;
  filtersOpen: boolean;
  onSort: (sort: ShopSort) => void;
  onToggleFilters: () => void;
  onOpenFilters: () => void;
  onOpenSort: () => void;
}) {
  const count = filterCountOf(query);
  return (
    <div className="sticky top-[var(--header-lg)] z-30 -mx-4 flex items-center justify-between gap-3 border-y border-border bg-background px-4 py-2 lg:static lg:z-auto lg:mx-0 lg:flex-wrap lg:bg-transparent lg:px-0 lg:py-2.5">
      <div className="min-w-0">
        <p className="text-base font-medium lg:text-xl">{title}</p>
        {detail ? <p className="hidden text-sm text-muted-foreground lg:block">{detail}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" className={cn(shopChipClass, "hidden lg:inline-flex")} aria-expanded={filtersOpen} onClick={onToggleFilters}>
          <ChipFace>
            <GlyphMark glyph="filter" size="chip" />
            <span>{filtersOpen ? "Hide filters" : "Show filters"}</span>
          </ChipFace>
        </button>
        <button type="button" className={cn(shopChipClass, "lg:hidden")} onClick={onOpenFilters}>
          <ChipFace>
            <GlyphMark glyph="filter" size="chip" />
            <span>Filter{count ? ` (${count})` : ""}</span>
          </ChipFace>
        </button>
        <button type="button" className={cn(shopChipClass, "lg:hidden")} onClick={onOpenSort}>
          <ChipFace>
            <CaretDownMark size="chip" />
            <span>Sort</span>
          </ChipFace>
        </button>
        <label className="hidden items-center gap-2 text-sm font-medium lg:inline-flex">
          Sort
          <select
            aria-label="Sort"
            value={query.sort}
            onChange={(event) => onSort(event.target.value as ShopSort)}
            className="h-11 border border-foreground bg-card px-2 text-sm font-medium lg:h-10"
          >
            {SHOP_SORTS.map((option) => (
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

export function FiltersColumn({
  query,
  open,
  categories,
  markets,
  onApply,
}: {
  query: ProductsShopQuery;
  open: boolean;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  onApply: (next: ProductsShopQuery) => void;
}) {
  if (!open) return null;
  return (
    <aside className="hidden lg:block lg:self-stretch">
      <div className="sticky top-[var(--header-lg)] max-h-[calc(100vh-var(--header-lg)-1.5rem)] overflow-auto bg-card p-3.5 ring-1 ring-border">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-xl">Filters</h2>
          {hasShopFilters(query) ? (
            <button type="button" className="text-sm font-medium text-stamp underline" onClick={() => onApply(clearShopFilters(query))}>
              Clear
            </button>
          ) : null}
        </div>
        <FilterFields query={query} categories={categories} markets={markets} onApply={onApply} />
      </div>
    </aside>
  );
}

export function FiltersSheet({
  query,
  open,
  categories,
  markets,
  onApply,
  onClose,
}: {
  query: ProductsShopQuery;
  open: boolean;
  categories: ShopCategoryCount[];
  markets: ShopMarketTile[];
  onApply: (next: ProductsShopQuery) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="h-dvh w-full max-w-none gap-0 bg-card p-0 text-base text-card-foreground max-lg:[&_[data-slot=sheet-close]]:top-1 max-lg:[&_[data-slot=sheet-close]]:right-1 max-lg:[&_[data-slot=sheet-close]]:size-11 data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]">
        <SheetHeader className="border-b border-border px-4 py-3 pr-14">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="sr-only">Choose which listings to show.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto px-4 pt-3">
          {open ? <FilterFields query={query} categories={categories} markets={markets} onApply={onApply} /> : null}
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
  query: ProductsShopQuery;
  open: boolean;
  onClose: () => void;
  onSort: (sort: ShopSort) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 rounded-sm bg-card p-0 text-base text-card-foreground ring-1 ring-border max-lg:[&_[data-slot=dialog-close]]:top-1 max-lg:[&_[data-slot=dialog-close]]:right-1 max-lg:[&_[data-slot=dialog-close]]:size-11 sm:max-w-sm">
        <div className="border-b border-border px-4 py-3 pr-14">
          <DialogTitle>Sort</DialogTitle>
          <DialogDescription className="sr-only">Choose the order of the listings.</DialogDescription>
        </div>
        <div>
          {SHOP_SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={query.sort === option.id}
              className={cn(
                "block min-h-11 w-full border-b border-border px-4 py-3.5 text-left text-base font-medium",
                query.sort === option.id && "bg-[#e5eee9] text-board",
              )}
              onClick={() => onSort(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
