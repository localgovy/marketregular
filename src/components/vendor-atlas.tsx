"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AddressLink } from "@/components/address-link";
import { BackButton } from "@/components/back-button";
import { Hours } from "@/components/hours";
import { ListingAlsoLinks } from "@/components/listing-also-links";
import {
  ListingContact,
  ListingFacebook,
  ListingInstagram,
  ListingTiktok,
  ListingWebsite,
} from "@/components/listing-contact";
import { ListingPortalCta } from "@/components/listing-portal-cta";
import { ListingReviewGate } from "@/components/listing-review-gate";
import { ListingScore } from "@/components/listing-score";
import {
  CaretRightMark,
  CategoryMark,
  CheckMark,
  PinMark,
  SearchMark,
  SproutMark,
  StallMark,
  TagMark,
  WeekMark,
} from "@/components/marks";
import { MenuItemPhoto } from "@/components/menu-item-photo";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { ReviewCard } from "@/components/review-card";
import { SaleOfferLink } from "@/components/sale-offer-link";
import { ProductSaveButton, SaveButton } from "@/components/save-button";
import { directPublicImageSrc, StallEmblem } from "@/components/stall-emblem";
import { TagList } from "@/components/tag-list";
import { VerifiedName } from "@/components/verified-stamp";
import { copyText, siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";
import { formatStallNote } from "@/lib/stall-note";
import { tagLabel } from "@/lib/find-paths";
import { formatRatingAvg, formatReviewCountShort, listingScore } from "@/lib/listing-score";
import { productFromInput } from "@/lib/product-saves";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { noteListingAudience } from "@/lib/listing-audience-note";
import { applyVendorClock } from "@/lib/vendor-atlas-clock";
import type {
  VendorAtlasData,
  VendorAtlasMarket,
  VendorAtlasMenuItem,
} from "@/lib/vendor-atlas-data";

const stallCopy = siteCopy["/vendors/[slug]"];

/**
 * Cohesive square category thumbnail (`ProductThumb`).
 */
function ProductThumb({
  src,
  category,
  size = "sm",
  className,
}: {
  src: string | null | undefined;
  /** Category shown when there is no photo. */
  category?: string;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const safeSrc = directPublicImageSrc(src);
  const [failed, setFailed] = useState(false);
  const show = Boolean(safeSrc && !failed);

  const spec = (
    {
      xs: { box: "size-6", px: 24, icon: "control" },
      sm: { box: "size-9", px: 36, icon: "row" },
      md: { box: "size-12", px: 48, icon: "heading" },
    } as const
  )[size];

  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden border border-border bg-secondary text-primary",
        spec.box,
        className,
      )}
    >
      {show && safeSrc ? (
        <img
          src={safeSrc}
          alt=""
          width={spec.px}
          height={spec.px}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <CategoryMark category={category} size={spec.icon} />
      )}
    </span>
  );
}

/**
 * High-contrast score badge designed specifically for dark forest-green (`bg-primary`)
 * masthead bands — avoids red-on-green (`bg-stamp` / `text-muted-foreground`) contrast clashes.
 */
function MastheadScore({
  ratingAvg,
  reviewCount,
  className,
}: {
  ratingAvg?: number | string | null;
  reviewCount?: number | null;
  className?: string;
}) {
  const score = listingScore(ratingAvg, reviewCount);
  if (!score) return null;
  const avg = formatRatingAvg(score.avg);
  const count = formatReviewCountShort(score.count);
  const noun = score.count === 1 ? "rating" : "ratings";

  return (
    <span className={cn("inline-flex items-center gap-2 text-sm", className)}>
      <span className="stall-chip-sm type-nums inline-flex h-6 min-w-8 items-center justify-center bg-receipt px-2 text-sm font-semibold text-foreground ring-1 ring-black/15">
        {avg}
      </span>
      <span className="type-nums font-medium text-primary-foreground/95">
        {count} {noun}
      </span>
    </span>
  );
}

function SessionLines({
  hours,
  fallback,
  align = "end",
}: {
  hours: Array<{ day: string; hours: string }>;
  fallback?: string;
  align?: "end" | "stretch";
}) {
  if (!hours.length) {
    return (
      <span className="type-nums whitespace-nowrap text-sm text-muted-foreground">
        {fallback ?? "Seasonal schedule"}
      </span>
    );
  }
  return (
    <ul className="flex flex-col gap-0.5">
      {hours.map((entry) => (
        <li
          key={`${entry.day}-${entry.hours}`}
          className={cn(
            "grid items-baseline gap-x-2",
            align === "end"
              ? "grid-cols-[auto_auto] justify-end"
              : "grid-cols-[minmax(0,1fr)_auto]",
          )}
        >
          <span className="text-sm text-muted-foreground">{entry.day}</span>
          <Hours value={entry.hours} className="text-sm font-medium text-foreground" />
        </li>
      ))}
    </ul>
  );
}

function buildSavedProduct(
  vendor: VendorAtlasData["vendor"],
  markets: VendorAtlasMarket[],
  item: VendorAtlasMenuItem,
  priceCents: number | null,
) {
  return productFromInput({
    vendorSlug: vendor.slug,
    vendorName: vendor.name,
    ratingAvg: vendor.ratingAvg,
    reviewCount: vendor.reviewCount,
    items: [
      {
        name: item.name,
        priceCents,
        href: item.compareHref,
      },
    ],
    markets: markets.slice(0, 3).map((m) => ({
      slug: m.slug,
      name: m.name,
      days: m.days,
      hours: m.hours,
      ratingAvg: m.ratingAvg,
      reviewCount: m.reviewCount,
    })),
  });
}

export function VendorAtlas({
  data: source,
  audience = false,
}: {
  data: VendorAtlasData;
  /** Public page only. Previews do not count. */
  audience?: boolean;
}) {
  const nowMs = useNow(source.clock.renderedAt);
  const data = useMemo(() => applyVendorClock(source, new Date(nowMs)), [source, nowMs]);
  const {
    vendor,
    menus,
    menuSections,
    dietaryOptions,
    categoryGuides,
    markets,
    similarVendors,
  } = data;
  const homeMarket = markets[0];

  useEffect(() => {
    if (!audience) return;
    noteListingAudience("vendor", vendor.slug, "page_view");
  }, [audience, vendor.slug]);

  const [selectedSection, setSelectedSection] = useState<string>("all");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [selectedDietary, setSelectedDietary] = useState<string>("all");
  const [fulfillmentFilter, setFulfillmentFilter] = useState<"all" | "pickup" | "preorder">(
    "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMarketSlug, setActiveMarketSlug] = useState<string>(homeMarket?.slug ?? "");

  const hasDistinctSections = useMemo(() => {
    if (menuSections.length <= 1) return false;
    const categoryLabels = new Set(categoryGuides.map((g) => g.label.toLowerCase()));
    return menuSections.some((sec) => !categoryLabels.has(sec.toLowerCase()));
  }, [menuSections, categoryGuides]);

  const availableFulfillmentModes = useMemo(() => {
    const modes: Array<{ id: "pickup" | "preorder"; label: string }> = [];
    if (menus.some((item) => item.pickup)) modes.push({ id: "pickup", label: "Pickup" });
    if (menus.some((item) => item.preorder)) modes.push({ id: "preorder", label: "Pre-order" });
    return modes;
  }, [menus]);

  const filteredMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menus.filter((item) => {
      if (selectedSection !== "all" && item.section !== selectedSection) return false;
      if (selectedCategoryId !== "all" && item.productCategory !== selectedCategoryId) {
        return false;
      }
      if (selectedDietary !== "all" && !item.dietary.includes(selectedDietary)) return false;
      if (fulfillmentFilter === "pickup" && !item.pickup) return false;
      if (fulfillmentFilter === "preorder" && !item.preorder) return false;
      if (q) {
        const hay = `${item.name} ${item.description ?? ""} ${item.productCategoryLabel} ${item.section}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    menus,
    selectedSection,
    selectedCategoryId,
    selectedDietary,
    fulfillmentFilter,
    searchQuery,
  ]);

  const groupedMenus = useMemo(() => {
    const map = new Map<string, VendorAtlasMenuItem[]>();
    for (const item of filteredMenus) {
      const list = map.get(item.section) ?? [];
      list.push(item);
      map.set(item.section, list);
    }
    const names = [
      ...menuSections.filter((name) => map.has(name)),
      ...[...map.keys()].filter((name) => !menuSections.includes(name)),
    ];
    return names.map((name) => {
      const items = [...(map.get(name) ?? [])].sort(
        (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
      return [name, items] as const;
    });
  }, [filteredMenus, menuSections]);

  /** Each section's most common product category, from the whole menu so filters do not change it. */
  const sectionCategories = useMemo(() => {
    const counts = new Map<string, Map<string, number>>();
    for (const item of menus) {
      if (!item.productCategory) continue;
      const section = counts.get(item.section) ?? new Map<string, number>();
      section.set(item.productCategory, (section.get(item.productCategory) ?? 0) + 1);
      counts.set(item.section, section);
    }
    const top = new Map<string, string>();
    for (const [section, byCategory] of counts) {
      const [category] = [...byCategory].sort((a, b) => b[1] - a[1])[0];
      top.set(section, category);
    }
    return top;
  }, [menus]);

  const activeMarket = markets.find((m) => m.slug === activeMarketSlug) ?? homeMarket;

  function resetAllFilters() {
    setSelectedSection("all");
    setSelectedCategoryId("all");
    setSelectedDietary("all");
    setFulfillmentFilter("all");
    setSearchQuery("");
  }

  const hasActiveFilter =
    selectedSection !== "all" ||
    selectedCategoryId !== "all" ||
    selectedDietary !== "all" ||
    fulfillmentFilter !== "all" ||
    searchQuery.trim().length > 0;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6">
      {/* Top Status & Category Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton href={homeMarket ? `/markets/${homeMarket.slug}` : "/markets"} />
          {categoryGuides.slice(0, 2).map((guide, idx) => (
            <Link
              key={guide.id}
              href={guide.href}
              className={cn(
                "stall-chip-sm inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
                idx === 0
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-card text-foreground ring-1 ring-border hover:bg-secondary",
              )}
            >
              <CategoryMark
                category={guide.id}
                size="chip"
                className={idx === 0 ? "text-primary-foreground" : "text-primary"}
              />
              <span>{guide.label}</span>
            </Link>
          ))}
          {markets.slice(0, 2).map((m) => (
            <Link
              key={m.slug}
              href={`/markets/${m.slug}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-card px-3 py-1.5 text-left text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary"
            >
              <StallMark size="chip" className="shrink-0 text-primary" />
              <span className="min-w-0">{m.name}</span>
            </Link>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={cn(
              "stall-chip-sm inline-flex items-center gap-1.5 px-3 py-1 text-sm font-medium",
              vendor.openNow || vendor.sellingToday
                ? "bg-stamp text-chalk"
                : "bg-card text-foreground ring-1 ring-border",
            )}
          >
            {vendor.openNow || vendor.sellingToday ? (
              <SproutMark size="chip" className="text-chalk" />
            ) : (
              <WeekMark size="chip" className="text-primary" />
            )}
            <span>{vendor.badge}</span>
          </span>
          {vendor.primaryCategoryId && vendor.primaryCategoryLabel ? (
            <Link
              href={`/products?aisle=${encodeURIComponent(vendor.primaryCategoryId)}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              <span>Compare {vendor.primaryCategoryLabel.toLowerCase()} vendors</span>
              <CaretRightMark size="control" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Above-the-Fold Dual-Plate Header */}
      <section className="mt-4 grid gap-5 lg:grid-cols-12">
        {/* Left 7 Cols: Full Forest-Green Enamel Vendor Identity & Story Plate */}
        <div className="flex flex-col justify-between bg-primary p-6 text-primary-foreground ring-1 ring-board lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 flex-1 items-start gap-4">
                <StallEmblem
                  src={vendor.logoUrl}
                  name={vendor.name}
                  kind="vendor"
                  category={vendor.primaryCategoryId}
                  size="lg"
                  tone="chalk"
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="type-kicker text-primary-foreground/90">
                    {vendor.primaryCategoryLabel ? (
                      <>
                        {vendor.primaryCategoryLabel}
                        {vendor.secondaryCategoryLabel
                          ? ` · ${vendor.secondaryCategoryLabel}`
                          : ""}{" "}
                        · {stallCopy.stallLine}
                      </>
                    ) : (
                      stallCopy.stallLine
                    )}
                  </p>
                  <h1 className="mt-1 text-primary-foreground">
                    <VerifiedName slug={vendor.slug} name={vendor.name} />
                  </h1>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                    <MastheadScore
                      ratingAvg={vendor.ratingAvg}
                      reviewCount={vendor.reviewCount}
                    />
                    {vendor.nextSessionSummary ? (
                      <span className="stall-chip-sm inline-flex max-w-full items-center whitespace-normal bg-board/80 px-2.5 py-0.5 text-left text-sm font-medium text-chalk">
                        {vendor.nextSessionSummary}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <SaveButton kind="vendor" slug={vendor.slug} name={vendor.name} size="md" />
            </div>

            <p className="mt-5 text-base leading-relaxed text-primary-foreground/95">
              {vendor.summaryLine}
            </p>

            {vendor.tags.length > 0 ? (
              <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-primary-foreground/15 pt-4">
                <span className="mr-1 text-sm font-medium text-primary-foreground/85">
                  Specialties:
                </span>
                {vendor.tags.slice(0, 6).map((tag) => (
                  <span
                    key={tag}
                    className="rounded bg-primary-foreground/15 px-2.5 py-0.5 text-sm font-medium text-primary-foreground"
                  >
                    {tagLabel(tag)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {/* Bottom 2-Stamp Census Strip */}
          <div className="mt-6 border-t border-primary-foreground/15 pt-4">
            <div
              className={cn(
                "grid gap-3",
                menus.length > 0 || categoryGuides.length > 0 ? "grid-cols-2" : "grid-cols-1",
              )}
            >
              {menus.length > 0 ? (
                <div className="rounded-lg bg-primary-foreground/12 px-4 py-2.5">
                  <p className="type-census text-2xl text-primary-foreground">{menus.length}</p>
                  <p className="text-sm text-primary-foreground/85">
                    Menu {menus.length === 1 ? "item" : "items"}
                  </p>
                </div>
              ) : categoryGuides.length > 0 ? (
                <div className="rounded-lg bg-primary-foreground/12 px-4 py-2.5">
                  <p className="type-census text-2xl text-primary-foreground">
                    {categoryGuides.length}
                  </p>
                  <p className="text-sm text-primary-foreground/85">
                    Product {categoryGuides.length === 1 ? "category" : "categories"}
                  </p>
                </div>
              ) : null}
              <div className="rounded-lg bg-primary-foreground/12 px-4 py-2.5">
                <p className="type-census text-2xl text-primary-foreground">{markets.length}</p>
                <p className="text-sm text-primary-foreground/85">
                  {markets.length === 1 ? stallCopy.marketLocation : stallCopy.marketLocations}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Featured Products & Active Market Setup Plate */}
        <div className="flex flex-col justify-between bg-card ring-1 ring-board lg:col-span-5">
          <div>
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-receipt px-5 py-3">
              <div className="flex items-center gap-2">
                <TagMark size="row" className="text-primary" />
                <p className="type-kicker font-medium text-foreground">
                  {stallCopy.productsAndMarkets}
                </p>
              </div>
              {menus.length > 0 ? (
                <span className="stall-chip-sm bg-stamp px-2.5 py-0.5 text-sm font-medium text-chalk">
                  {stallCopy.publishedMenu}
                </span>
              ) : vendor.primaryCategoryLabel ? (
                <span className="stall-chip-sm bg-stamp px-2.5 py-0.5 text-sm font-medium text-chalk">
                  {vendor.primaryCategoryLabel}
                </span>
              ) : null}
            </div>

            <div className="p-5">
              <ProductPhotoFrame
                name={vendor.primaryCategoryLabel ?? vendor.name}
                photo={vendor.bannerPhoto}
                className="aspect-[16/9] w-full border border-border"
              />

              {activeMarket ? (
                <div className="mt-4 bg-receipt p-3.5 ring-1 ring-border shadow-[inset_3px_0_0_var(--primary)]">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <StallEmblem
                        src={activeMarket.logoUrl}
                        name={activeMarket.name}
                        kind="market"
                        setup={activeMarket.setup}
                        size="sm"
                        tone="paper"
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <p className="type-kicker text-primary">{stallCopy.selectedMarket}</p>
                        <Link
                          href={`/markets/${activeMarket.slug}`}
                          className="mt-0.5 block text-base font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {activeMarket.name}
                        </Link>
                        <p className="mt-0.5 break-words text-sm text-muted-foreground">
                          {activeMarket.neighbourhood}
                          {formatStallNote(activeMarket.stall)
                            ? ` · ${formatStallNote(activeMarket.stall)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <SessionLines hours={activeMarket.hours} fallback={activeMarket.nextOpen} />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {categoryGuides.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-receipt px-5 py-3 text-sm">
            <span className="font-medium text-muted-foreground">Product categories:</span>
            <div className="flex flex-wrap gap-1.5">
              {categoryGuides.slice(0, 3).map((guide) => (
                <Link
                  key={guide.id}
                  href={guide.href}
                  className="inline-flex items-center gap-1 rounded bg-card px-2.5 py-1 font-medium text-foreground ring-1 ring-border hover:bg-primary hover:text-primary-foreground"
                >
                  <span>{guide.label}</span>
                  {guide.itemCountOnMenu > 0 ? (
                    <span className="type-nums text-muted-foreground">
                      ({guide.itemCountOnMenu})
                    </span>
                  ) : null}
                </Link>
              ))}
            </div>
          </div>
          ) : null}
        </div>
      </section>

      {/* Synchronized 12-Column Menu (8 Cols) & Markets / Fellow Vendors Rail (4 Cols) */}
      <div className="mt-8 grid gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left 8 Columns: Stall Menu or Category & Specialty Overview */}
        <div className="flex flex-col gap-8 lg:col-span-8">
          <section id="menu" className="bg-card p-5 ring-1 ring-board sm:p-6">
            {menus.length > 0 ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
                  <div>
                    <p className="type-kicker text-primary">{stallCopy.menuKicker}</p>
                    <h2 className="mt-0.5">{copyText(stallCopy.sells, { stall: vendor.name })}</h2>
                  </div>
                  <div className="flex items-center gap-3">
                    {hasActiveFilter ? (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="cursor-pointer text-sm font-medium text-primary hover:underline"
                      >
                        {stallCopy.resetFilters}
                      </button>
                    ) : null}
                    <span className="type-nums text-sm text-muted-foreground">
                      Showing {filteredMenus.length} of {menus.length}{" "}
                      {menus.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                </div>

                {/* Filter & Search Bar */}
                <div className="mt-4 flex flex-col gap-3 border-b border-border pb-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <label className="flex items-center gap-2.5 bg-receipt px-3.5 py-2 ring-1 ring-border focus-within:ring-2 focus-within:ring-primary">
                      <SearchMark size="control" className="shrink-0 text-muted-foreground" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        aria-label={`Search ${vendor.name}'s menu`}
                        placeholder={`Search ${vendor.name}'s ${menus.length} ${menus.length === 1 ? "item" : "items"}…`}
                        className="w-full bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
                      />
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        aria-pressed={!hasActiveFilter}
                        className={cn(
                          "stall-chip-sm cursor-pointer px-3 py-1.5 text-sm font-medium transition-colors",
                          !hasActiveFilter
                            ? "bg-stamp text-chalk"
                            : "bg-secondary text-foreground hover:bg-secondary/80",
                        )}
                      >
                        All ({menus.length})
                      </button>
                      {categoryGuides.map((guide) => (
                      <button
                        key={guide.id}
                        type="button"
                        aria-pressed={selectedCategoryId === guide.id}
                        onClick={() =>
                          setSelectedCategoryId(
                            selectedCategoryId === guide.id ? "all" : guide.id,
                          )
                        }
                        className={cn(
                            "stall-chip-sm inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
                            selectedCategoryId === guide.id
                              ? "bg-primary text-primary-foreground"
                              : "bg-secondary text-foreground hover:bg-secondary/80",
                          )}
                        >
                          <span>{guide.label}</span>
                          <span
                            className={cn(
                              "type-nums text-sm",
                              selectedCategoryId === guide.id
                                ? "text-primary-foreground/85"
                                : "text-muted-foreground",
                            )}
                          >
                            ({guide.itemCountOnMenu})
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Section Tabs + Fulfillment & Dietary Filters */}
                  {hasDistinctSections ||
                  availableFulfillmentModes.length > 0 ||
                  dietaryOptions.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {hasDistinctSections ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-sm text-muted-foreground">Section:</span>
                          {menuSections.map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() =>
                                setSelectedSection(selectedSection === sec ? "all" : sec)
                              }
                              className={cn(
                                "cursor-pointer rounded px-2.5 py-1 text-sm font-medium transition-colors",
                                selectedSection === sec
                                  ? "bg-board text-chalk"
                                  : "bg-receipt text-foreground ring-1 ring-border hover:bg-secondary",
                              )}
                            >
                              {sec}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {availableFulfillmentModes.length > 0 || dietaryOptions.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {availableFulfillmentModes.map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() =>
                                setFulfillmentFilter(
                                  fulfillmentFilter === mode.id ? "all" : mode.id,
                                )
                              }
                              className={cn(
                                "cursor-pointer rounded px-2.5 py-1 text-sm font-medium transition-colors",
                                fulfillmentFilter === mode.id
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-receipt text-muted-foreground ring-1 ring-border hover:text-foreground",
                              )}
                            >
                              {mode.label}
                            </button>
                          ))}

                          {dietaryOptions.map((diet) => (
                            <button
                              key={diet}
                              type="button"
                              onClick={() =>
                                setSelectedDietary(selectedDietary === diet ? "all" : diet)
                              }
                              className={cn(
                                "cursor-pointer rounded px-2.5 py-1 text-sm font-medium transition-colors",
                                selectedDietary === diet
                                  ? "bg-stamp text-chalk"
                                  : "bg-receipt text-muted-foreground ring-1 ring-border hover:text-foreground",
                              )}
                            >
                              {diet.replaceAll("-", " ")}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Menu Sections */}
                {groupedMenus.length === 0 ? (
                  <div className="mt-6 bg-receipt p-6 text-center ring-1 ring-border">
                    <p className="text-base font-medium text-foreground">
                      No menu items match that filter combination.
                    </p>
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="mt-3 cursor-pointer rounded bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Show all {menus.length} vendor {menus.length === 1 ? "item" : "items"}
                    </button>
                  </div>
                ) : (
                  <div className="mt-5 flex flex-col gap-6">
                    {groupedMenus.map(([sectionName, sectionItems]) => (
                      <div key={sectionName}>
                        <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <CategoryMark
                              category={sectionCategories.get(sectionName) ?? vendor.primaryCategoryId}
                              size="heading"
                              className="shrink-0 text-primary"
                            />
                            <h3 className="min-w-0">{sectionName}</h3>
                          </div>
                          <span className="type-nums shrink-0 text-sm text-muted-foreground">
                            {sectionItems.length} {sectionItems.length === 1 ? "item" : "items"}
                          </span>
                        </div>

                        <ul className="mt-2.5 bg-receipt ring-1 ring-border shadow-[inset_3px_0_0_var(--primary)]">
                          {sectionItems.map((item) => {
                            const priceLabel = formatPrice(item.priceCents);
                            const savedProduct = buildSavedProduct(
                              vendor,
                              markets,
                              item,
                              item.priceCents,
                            );

                            return (
                              <li
                                key={item.id}
                                className="border-b border-dashed border-border px-4 py-4 transition-colors last:border-b-0 hover:bg-card/60"
                              >
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                                  <div className="flex min-w-0 items-start gap-3.5">
                                    <MenuItemPhoto url={item.imageUrl} menuId={item.id} />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-base font-medium text-foreground">
                                          {item.name}
                                        </p>
                                        {item.productCategory && item.productCategoryLabel ? (
                                          <Link
                                            href={item.categoryHref}
                                            className="rounded bg-card px-2 py-0.5 text-sm font-medium text-muted-foreground ring-1 ring-border hover:text-foreground"
                                          >
                                            {item.productCategoryLabel}
                                          </Link>
                                        ) : null}
                                        {item.season ? (
                                          <span className="text-sm text-muted-foreground">
                                            · {item.season}
                                          </span>
                                        ) : null}
                                      </div>

                                      {item.description ? (
                                        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                                          {item.description}
                                        </p>
                                      ) : null}

                                      {item.dietary.length > 0 ? (
                                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                                          {item.dietary.map((d) => (
                                            <span
                                              key={d}
                                              className="rounded bg-secondary px-2 py-0.5 text-sm text-foreground"
                                            >
                                              {d.replaceAll("-", " ")}
                                            </span>
                                          ))}
                                        </div>
                                      ) : null}

                                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                                        {item.pickup ? (
                                          <span className="inline-flex items-center gap-1 font-medium text-primary">
                                            <CheckMark size="control" />
                                            <span>
                                              Market pickup
                                              {item.preorder ? " & pre-order" : ""}
                                            </span>
                                          </span>
                                        ) : null}
                                        <Link
                                          href={item.compareHref}
                                          className="inline-flex items-center gap-1 font-medium text-foreground underline decoration-foreground/35 underline-offset-4 hover:text-primary"
                                        >
                                          <span>{item.compareLabel}</span>
                                          <CaretRightMark size="control" />
                                        </Link>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Right Column: Price Stamp, Save, & Buy Control */}
                                  <div className="flex flex-row items-center justify-between gap-2 sm:flex-col sm:items-end">
                                    <div className="flex items-center gap-2">
                                      {priceLabel ? (
                                        <span className="stall-chip-sm type-nums shrink-0 whitespace-nowrap bg-stamp px-2.5 py-0.5 text-sm font-medium text-chalk">
                                          {priceLabel}
                                        </span>
                                      ) : null}
                                      {savedProduct ? (
                                        <ProductSaveButton product={savedProduct} size="sm" />
                                      ) : null}
                                    </div>

                                    {item.saleOffer ? (
                                      <SaleOfferLink
                                        href={item.saleOffer.href}
                                        label={item.saleOffer.label}
                                      />
                                    ) : null}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              /* Graceful Specialty & Category Overview for Roster-Only Stalls */
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
                  <div>
                    <p className="type-kicker text-primary">{stallCopy.specialtiesKicker}</p>
                    <h2 className="mt-0.5">{copyText(stallCopy.brings, { stall: vendor.name })}</h2>
                  </div>
                  {vendor.primaryCategoryId && vendor.primaryCategoryLabel ? (
                    <Link
                      href={`/products?aisle=${encodeURIComponent(vendor.primaryCategoryId)}`}
                      className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                    >
                      <span>{copyText(stallCopy.browseCategory, { category: vendor.primaryCategoryLabel.toLowerCase() })}</span>
                      <CaretRightMark size="control" />
                    </Link>
                  ) : null}
                </div>

                <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                  {vendor.summaryLine}
                  {vendor.primaryCategoryLabel
                    ? ` Explore this vendor's product categories below or compare other ${vendor.primaryCategoryLabel.toLowerCase()} vendors across Toronto markets.`
                    : null}
                </p>

                {categoryGuides.length > 0 ? (
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  {categoryGuides.map((guide) => (
                    <div
                      key={guide.id}
                      className="flex flex-col justify-between bg-receipt p-4 ring-1 ring-border shadow-[inset_3px_0_0_var(--primary)]"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ProductThumb src={guide.photoUrl} category={guide.id} size="sm" />
                            <div className="min-w-0">
                              <Link
                                href={guide.href}
                                className="block text-base font-medium text-foreground hover:text-primary hover:underline"
                              >
                                {guide.label}
                              </Link>
                              <p className="text-sm text-muted-foreground">
                                Toronto market guide
                              </p>
                            </div>
                          </div>
                          <Link
                            href={guide.href}
                            className="shrink-0 text-sm font-medium text-primary hover:underline"
                          >
                            {stallCopy.browse}
                          </Link>
                        </div>

                        {guide.findPages.length > 0 ? (
                          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-dashed border-border pt-3">
                            {guide.findPages.slice(0, 4).map((fp) => (
                              <Link
                                key={fp.slug}
                                href={fp.href}
                                className="inline-flex items-center gap-1 rounded bg-card px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary"
                              >
                                <span>{fp.term}</span>
                                <span className="type-nums text-muted-foreground">
                                  ({fp.vendorsCount})
                                </span>
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                ) : null}
              </div>
            )}
          </section>
        </div>

        {/* Right 4 Columns: Interactive Markets & Fellow Vendors Rail */}
        <aside className="flex flex-col gap-6 lg:sticky lg:top-[var(--header-offset)] lg:col-span-4 lg:max-h-[calc(100svh-var(--header-offset,5rem)-1rem)] lg:overflow-y-auto lg:overscroll-contain">
          <div className="bg-card p-5 text-foreground ring-1 ring-board">
            <h3>{stallCopy.contact}</h3>
            <ListingContact
              phone={vendor.contact.phone}
              email={vendor.contact.email}
              heading={false}
              onPhone={audience ? () => noteListingAudience("vendor", vendor.slug, "phone") : undefined}
              onEmail={audience ? () => noteListingAudience("vendor", vendor.slug, "email") : undefined}
            />
            <ListingWebsite
              href={vendor.contact.website}
              onClick={audience ? () => noteListingAudience("vendor", vendor.slug, "website") : undefined}
            />
            <ListingInstagram
              href={vendor.contact.instagram}
              onClick={audience ? () => noteListingAudience("vendor", vendor.slug, "instagram") : undefined}
            />
            <ListingTiktok href={vendor.contact.tiktok} />
            <ListingFacebook href={vendor.contact.facebook} />
            {vendor.tags.length > 0 ? (
              <div className="mt-4 border-t border-dashed border-border pt-4">
                <p className="mb-2 text-sm font-medium text-muted-foreground">
                  {stallCopy.specialties}
                </p>
                <TagList tags={vendor.tags} />
              </div>
            ) : null}
          </div>

          {markets.length > 0 ? (
            <div className="bg-card ring-1 ring-board">
              {/* Rail Header Band */}
              <div className="flex items-start justify-between gap-2 border-b border-black/15 bg-primary px-5 py-3.5 text-primary-foreground">
                <div className="flex min-w-0 items-center gap-2">
                  <PinMark size="heading" className="shrink-0 text-primary-foreground" />
                  <h2 className="min-w-0 text-xl text-primary-foreground">{stallCopy.where}</h2>
                </div>
                <span className="stall-chip-sm type-nums shrink-0 bg-board/80 px-2.5 py-0.5 text-sm font-medium text-chalk">
                  {markets.length} {markets.length === 1 ? stallCopy.market : stallCopy.markets}
                </span>
              </div>

              <div className="p-5">
                <p className="text-sm text-muted-foreground">
                  {copyText(stallCopy.selectMarket, { stall: vendor.name })}
                </p>

                {/* Market Selector Pills (up to 4 quick pills + full selector if more) */}
                {markets.length > 1 ? (
                  <div className="mt-3 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {markets.slice(0, 4).map((m) => (
                        <button
                          key={m.slug}
                          type="button"
                          onClick={() => setActiveMarketSlug(m.slug)}
                          className={cn(
                            "max-w-full cursor-pointer rounded px-2.5 py-1 text-left text-sm font-medium transition-colors",
                            activeMarket?.slug === m.slug
                              ? "bg-primary text-primary-foreground"
                              : "bg-receipt text-foreground ring-1 ring-border hover:bg-secondary",
                          )}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                    {markets.length > 4 ? (
                      <select
                        aria-label="Choose market location"
                        value={activeMarket?.slug ?? ""}
                        onChange={(e) => setActiveMarketSlug(e.target.value)}
                        className="w-full rounded bg-receipt px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-border"
                      >
                        {markets.map((m) => (
                          <option key={m.slug} value={m.slug}>
                            {m.name} ({m.neighbourhood})
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                ) : null}

                {/* Active Market Location Card */}
                {activeMarket ? (
                  <div className="mt-4 bg-receipt p-4 ring-1 ring-border">
                    <div>
                      <div className="flex items-start gap-3">
                        <Link
                          href={`/markets/${activeMarket.slug}`}
                          className="block min-w-0 flex-1 text-base font-medium leading-snug text-foreground hover:text-primary hover:underline"
                        >
                          {activeMarket.name}
                        </Link>
                        <SaveButton
                          kind="market"
                          slug={activeMarket.slug}
                          name={activeMarket.name}
                          size="sm"
                        />
                      </div>
                      <div className="mt-2 flex min-w-0 items-start gap-3">
                        <StallEmblem
                          src={activeMarket.logoUrl}
                          name={activeMarket.name}
                          kind="market"
                          setup={activeMarket.setup}
                          size="md"
                          tone="paper"
                        />
                        <div className="min-w-0 flex-1">
                          <ListingScore
                            className="flex w-full max-w-full flex-wrap text-sm"
                            ratingAvg={activeMarket.ratingAvg}
                            reviewCount={activeMarket.reviewCount}
                          />
                          <p className="mt-1 break-words text-sm text-muted-foreground">
                            <AddressLink
                              address={activeMarket.address}
                              city={activeMarket.city}
                              province={activeMarket.province}
                              lat={activeMarket.lat}
                              lng={activeMarket.lng}
                              onOpen={
                                audience
                                  ? () => noteListingAudience("vendor", vendor.slug, "directions")
                                  : undefined
                              }
                            />
                          </p>
                          {formatStallNote(activeMarket.stall) ? (
                            <p className="text-sm text-muted-foreground">
                              {formatStallNote(activeMarket.stall)}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 border-t border-dashed border-border pt-3">
                      <span className="text-sm font-medium text-muted-foreground">
                        Market hours
                      </span>
                      <SessionLines hours={activeMarket.hours} fallback={activeMarket.nextOpen} />
                    </div>

                    {/* Fellow Vendors at Selected Market */}
                    {activeMarket.fellowVendors.length > 0 ? (
                      <div className="mt-4 border-t border-dashed border-border pt-3.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="min-w-0 text-sm font-medium text-foreground">
                            Fellow vendors at {activeMarket.name}
                          </p>
                          <Link
                            href={`/markets/${activeMarket.slug}`}
                            className="shrink-0 text-sm font-medium text-primary hover:underline"
                          >
                            Full roster →
                          </Link>
                        </div>
                        <ul className="mt-2.5 divide-y divide-dashed divide-border">
                          {activeMarket.fellowVendors.slice(0, 5).map((fellow) => (
                            <li
                              key={fellow.slug}
                              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <StallEmblem
                                  src={fellow.logoUrl}
                                  name={fellow.name}
                                  kind="vendor"
                                  category={fellow.categoryId}
                                  size="sm"
                                  tone="paper"
                                />
                                <div className="min-w-0">
                                  <Link
                                    href={`/vendors/${fellow.slug}`}
                                    className="block break-words text-sm font-medium text-foreground hover:text-primary hover:underline"
                                  >
                                    {fellow.name}
                                  </Link>
                                  {fellow.categoryLabel || formatStallNote(fellow.stall) ? (
                                    <p className="text-sm text-muted-foreground">
                                      {fellow.categoryLabel}
                                      {fellow.categoryLabel && formatStallNote(fellow.stall)
                                        ? ` · ${formatStallNote(fellow.stall)}`
                                        : formatStallNote(fellow.stall)}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                              <Link
                                href={`/vendors/${fellow.slug}`}
                                className="rounded bg-card px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary"
                              >
                                Visit
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* All Markets Compact Schedule */}
                {markets.length > 1 ? (
                  <div className="mt-4 border-t border-border pt-4">
                    <p className="text-sm font-medium text-foreground">
                      All markets &amp; hours
                    </p>
                    <ul className="mt-2 divide-y divide-dashed divide-border">
                      {markets.map((m) => (
                        <li
                          key={m.id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2 text-sm"
                        >
                          <button
                            type="button"
                            onClick={() => setActiveMarketSlug(m.slug)}
                            className={cn(
                              "min-w-0 cursor-pointer text-left font-medium hover:text-primary hover:underline",
                              activeMarket?.slug === m.slug ? "text-primary" : "text-foreground",
                            )}
                          >
                            {m.name}
                          </button>
                          <SessionLines hours={m.hours} fallback={m.nextOpen} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div id="account">
            <ListingPortalCta kind="vendor" listingId={vendor.id} taken={vendor.claimed} />
          </div>
        </aside>
      </div>

      {/* Bottom Discovery Spread: Similar Stalls + Broad Product Guides */}
      {similarVendors.length > 0 || categoryGuides.length > 0 ? (
      <section className="mt-10 bg-card p-5 ring-1 ring-board sm:p-6">
        {similarVendors.length > 0 && vendor.primaryCategoryId && vendor.primaryCategoryLabel ? (
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
            <div>
              <p className="type-kicker text-primary">{stallCopy.moreStalls}</p>
              <h2 className="mt-0.5">
                {copyText(stallCopy.otherStalls, { category: vendor.primaryCategoryLabel.toLowerCase() })}
              </h2>
            </div>
            <Link
              href={`/products?aisle=${encodeURIComponent(vendor.primaryCategoryId)}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              <span>{copyText(stallCopy.browseAllStalls, { category: vendor.primaryCategoryLabel.toLowerCase() })}</span>
              <CaretRightMark size="control" />
            </Link>
          </div>
        ) : null}

        {similarVendors.length > 0 ? (
        <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {similarVendors.slice(0, 3).map((peer) => (
            <li
              key={peer.slug}
              className="flex flex-col justify-between bg-card ring-1 ring-board"
            >
              <div>
                {/* 1. Peer Vendor Plate Header */}
                <div className="flex items-start justify-between gap-2.5 border-b border-border bg-receipt px-4 py-3.5">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <StallEmblem
                      src={peer.logoUrl}
                      name={peer.name}
                      kind="vendor"
                      category={peer.primaryCategoryId}
                      size="md"
                      tone="paper"
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/vendors/${peer.slug}`}
                        className="block text-base font-medium text-foreground hover:text-primary hover:underline"
                      >
                        <VerifiedName slug={peer.slug} name={peer.name} />
                      </Link>
                      <ListingScore
                        className="mt-1 text-sm"
                        ratingAvg={peer.ratingAvg}
                        reviewCount={peer.reviewCount}
                      />
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {peer.primaryCategoryLabel ? (
                          <span className="stall-chip-sm bg-secondary px-2 py-0.5 text-sm font-medium text-foreground">
                            {peer.primaryCategoryLabel}
                          </span>
                        ) : null}
                        {peer.sharedMarketName ? (
                          <span className="text-sm text-primary">
                            · Also at {peer.sharedMarketName}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <SaveButton kind="vendor" slug={peer.slug} name={peer.name} size="sm" />
                </div>

                {/* 2. Featured Products Banner + Seeded Items */}
                <div className="border-b border-border bg-secondary/50">
                  <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 border-b border-border bg-card px-4 py-2.5">
                    <Link href={`/vendors/${peer.slug}`} className="block">
                      <ProductPhotoFrame
                        name={peer.primaryCategoryLabel || peer.name}
                        decorative
                        photo={
                          peer.photoUrl
                            ? {
                                url: peer.photoUrl,
                                alt: peer.photoAlt ?? peer.primaryCategoryLabel ?? peer.name,
                              }
                            : null
                        }
                        className="h-12 w-[4.5rem] aspect-auto border border-border"
                      />
                    </Link>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="min-w-0">
                        <p className="type-kicker font-medium text-foreground">{stallCopy.menuHighlights}</p>
                        <p className="text-sm text-muted-foreground">{peer.badge}</p>
                      </div>
                      <Link
                        href={`/vendors/${peer.slug}`}
                        className="shrink-0 text-sm font-medium text-primary hover:underline"
                      >
                        Vendor menu →
                      </Link>
                    </div>
                  </div>

                  {peer.items.length > 0 ? (
                    <ul className="bg-receipt">
                      {peer.items.slice(0, 3).map((pi) => (
                        <li
                          key={pi.name}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 border-t border-dashed border-border px-4 py-2 text-sm first:border-t-0"
                        >
                          <Link
                            href={pi.href}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {pi.name}
                          </Link>
                          {pi.priceCents != null ? (
                            <span className="type-nums font-medium text-stamp">
                              {formatPrice(pi.priceCents)}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>

              {/* 3. Where They Sell */}
              {peer.markets[0] ? (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 bg-card px-4 py-3 text-sm">
                  <Link
                    href={`/markets/${peer.markets[0].slug}`}
                    className="min-w-0 font-medium text-foreground hover:text-primary hover:underline"
                  >
                    {peer.markets[0].name}
                  </Link>
                  <SessionLines hours={peer.markets[0].hours.slice(0, 1)} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        ) : null}

        {/* Broad Product Guides & Categories */}
        <div
          className={cn(
            similarVendors.length > 0 && "mt-6 border-t border-dashed border-border pt-5",
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="type-kicker text-primary">{stallCopy.guidesKicker}</p>
              <h3 className="mt-0.5">
                {stallCopy.compareByCategory}
              </h3>
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <span>{stallCopy.allCategories}</span>
              <CaretRightMark size="control" />
            </Link>
          </div>

          {categoryGuides.length > 0 ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categoryGuides.slice(0, 3).map((guide) => (
              <div
                key={guide.id}
                className="flex flex-col justify-between bg-receipt p-4 ring-1 ring-border"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ProductThumb src={guide.photoUrl} category={guide.id} size="sm" />
                      <div className="min-w-0">
                        <Link
                          href={guide.href}
                          className="block text-base font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {guide.label}
                        </Link>
                        {guide.itemCountOnMenu > 0 ? (
                          <p className="type-nums text-sm text-muted-foreground">
                            {copyText(
                              guide.itemCountOnMenu === 1 ? stallCopy.itemOnMenu : stallCopy.itemsOnMenu,
                              { count: guide.itemCountOnMenu },
                            )}
                          </p>
                        ) : (
                          <p className="text-sm text-muted-foreground">{stallCopy.marketGuide}</p>
                        )}
                      </div>
                    </div>
                    <Link
                      href={guide.href}
                      className="shrink-0 text-sm font-medium text-primary hover:underline"
                    >
                      {stallCopy.browse}
                    </Link>
                  </div>

                  {guide.findPages.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-dashed border-border pt-3">
                      {guide.findPages.slice(0, 4).map((fp) => (
                        <Link
                          key={fp.slug}
                          href={fp.href}
                          className="inline-flex items-center gap-1 rounded bg-card px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary"
                        >
                          <span>{fp.term}</span>
                          <span className="type-nums text-muted-foreground">
                            ({fp.vendorsCount})
                          </span>
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          ) : null}
        </div>
      </section>
      ) : null}

      {/* Shopper Notes & Reviews */}
      <section className="mt-8 bg-card p-5 ring-1 ring-board sm:p-6">
        <h2>{stallCopy.notes}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {copyText(stallCopy.notesCaption, { stall: vendor.name })}
        </p>
        <ListingReviewGate
          hasFeed={data.feed.length > 0}
          next={`/vendors/${vendor.slug}`}
          canCompose={markets.length > 0}
          markets={data.geoMarkets}
          stalls={data.gateStalls}
          initialMarketId={markets[0]?.id}
          initialVendorId={vendor.id}
        />
        {data.feed.length > 0 ? (
          <ol className="mt-4">
            {data.feed.map((item) => (
              <ReviewCard key={item.id} item={item} />
            ))}
          </ol>
        ) : null}
      </section>

      <div className="mt-10">
        <ListingAlsoLinks
          heading="Explore more market days & specialties"
          weekdays={markets.flatMap((m) => m.days)}
          tags={vendor.tags}
        />
      </div>
    </div>
  );
}
