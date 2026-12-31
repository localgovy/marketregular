"use client";

import { SearchCombobox, type ComboboxRow } from "@/components/search-combobox";
import type { SuggestStatus } from "@/lib/use-suggestions";
import { formatCensus } from "@/lib/stall-plate";
import { cn } from "@/lib/utils";
import type { MarketBrowseView } from "@/lib/market-browse";
import type { MarketProfileCategory } from "@/lib/market-profile";
import { WEEKDAYS } from "@/lib/constants";

const TABS: MarketBrowseView[] = ["products", "vendors", "hours", "reviews"];

export function MarketTabs({
  view,
  onView,
  query,
  onQuery,
  rows,
  status,
  productCount,
  vendorCount,
  reviewCount,
}: {
  view: MarketBrowseView;
  onView: (view: MarketBrowseView) => void;
  query: string;
  onQuery: (value: string) => void;
  rows: ComboboxRow[];
  status: SuggestStatus;
  productCount: number;
  vendorCount: number;
  reviewCount: number;
}) {
  const tabs: Array<{ id: MarketBrowseView; label: string; count?: number }> = [
    { id: "products", label: "Products", count: productCount },
    { id: "vendors", label: "Vendors", count: vendorCount },
    { id: "hours", label: "Hours and info" },
    { id: "reviews", label: "Reviews", count: reviewCount },
  ];
  function move(delta: number) {
    const index = TABS.indexOf(view);
    const next = TABS[(index + delta + TABS.length) % TABS.length]!;
    onView(next);
    document.getElementById(`market-tab-${next}`)?.focus();
  }
  return (
    <div className="sticky top-[var(--header-offset,0px)] z-20 -mx-4 mt-4 border-b border-border bg-background px-4 py-0.5 sm:-mx-6 sm:px-6">
      <div className="flex items-center gap-2">
        <div
          className="flex min-w-0 flex-1 gap-2 overflow-x-auto"
          role="tablist"
          aria-label="Market sections"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
            if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
            if (event.key === "Home") {
              event.preventDefault();
              onView("products");
              document.getElementById("market-tab-products")?.focus();
            }
            if (event.key === "End") {
              event.preventDefault();
              onView("reviews");
              document.getElementById("market-tab-reviews")?.focus();
            }
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              id={`market-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={view === tab.id}
              aria-controls={`market-panel-${tab.id}`}
              tabIndex={view === tab.id ? 0 : -1}
              onClick={() => onView(tab.id)}
              className={cn(
                "stall-chip-sm min-h-10 shrink-0 px-3 py-1 text-sm font-medium",
                view === tab.id ? "bg-primary text-primary-foreground" : "bg-card text-foreground ring-1 ring-border",
              )}
            >
              {tab.label}
              {tab.count != null ? <> <span className="type-nums">({formatCensus(tab.count)})</span></> : null}
            </button>
          ))}
        </div>
        <div className="hidden min-w-56 lg:block">
          <SearchCombobox
            size="bar"
            value={query}
            onChange={onQuery}
            rows={rows}
            status={status}
            onSubmit={() => undefined}
            enterSubmits={false}
            label="Search vendors and items"
            placeholder="Vendor or item"
          />
        </div>
      </div>
    </div>
  );
}

export function MarketFilters({
  view,
  query,
  onQuery,
  rows,
  status,
  category,
  onCategory,
  day,
  onDay,
  sort,
  onSort,
  categories,
  weekdays,
  today,
  hereToday,
}: {
  view: MarketBrowseView;
  query: string;
  onQuery: (value: string) => void;
  rows: ComboboxRow[];
  status: SuggestStatus;
  category: string | null;
  onCategory: (value: string | null) => void;
  day: string;
  onDay: (value: string) => void;
  sort: "ranked" | "name" | "low" | "high";
  onSort: (value: "ranked" | "name" | "low" | "high") => void;
  categories: MarketProfileCategory[];
  weekdays: number[];
  today: number;
  hereToday: boolean;
}) {
  if (view !== "products" && view !== "vendors") return null;
  return (
    <div className="mt-2 grid gap-2">
      <div className="lg:hidden">
        <SearchCombobox
          size="bar"
          value={query}
          onChange={onQuery}
          rows={rows}
          status={status}
          onSubmit={() => undefined}
          enterSubmits={false}
          label="Search vendors and items"
          placeholder="Vendor or item"
        />
      </div>
      <div className="flex min-w-0 max-w-full items-center gap-2 overflow-x-auto">
        <button
          type="button"
          aria-pressed={category == null}
          onClick={() => onCategory(null)}
          className={cn(
            "stall-chip-sm min-h-11 shrink-0 px-3 py-1 text-sm font-medium",
            category == null ? "bg-primary text-primary-foreground" : "bg-card text-foreground ring-1 ring-border",
          )}
        >
          All
        </button>
        {categories.map((item) => (
          <button
            key={item.tag}
            type="button"
            aria-pressed={category === item.tag}
            onClick={() => onCategory(item.tag)}
            className={cn(
              "stall-chip-sm min-h-11 shrink-0 px-3 py-1 text-sm font-medium",
              category === item.tag ? "bg-primary text-primary-foreground" : "bg-card text-foreground ring-1 ring-border",
            )}
          >
            {item.label} <span className="type-nums">({formatCensus(item.count)})</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 items-end gap-3">
        <label htmlFor="market-profile-day" className="grid min-w-0 gap-1 text-sm font-medium">
          Day
          <select
            id="market-profile-day"
            value={day}
            onChange={(event) => onDay(event.target.value)}
            className="h-11 w-full min-w-0 border border-border bg-card px-2 text-base font-normal text-foreground"
          >
            <option value="all">All market days</option>
            {weekdays.map((weekday) => (
              <option key={weekday} value={String(weekday)}>
                {weekday === today && hereToday ? `Here today (${WEEKDAYS[weekday]})` : WEEKDAYS[weekday]}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="market-profile-sort" className="grid min-w-0 gap-1 text-sm font-medium">
          Sort
          <select
            id="market-profile-sort"
            value={sort}
            onChange={(event) => onSort(event.target.value as typeof sort)}
            className="h-11 w-full min-w-0 border border-border bg-card px-2 text-base font-normal text-foreground"
          >
            <option value="ranked">Ranked</option>
            <option value="name">Name</option>
            <option value="low">Price, low to high</option>
            <option value="high">Price, high to low</option>
          </select>
        </label>
      </div>
    </div>
  );
}
