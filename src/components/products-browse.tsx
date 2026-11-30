"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CaretRightMark, TagMark } from "@/components/marks";
import { ProductAisles } from "@/components/product-aisles";
import { ProductCatalogue } from "@/components/product-catalogue";
import { ProductDirectory } from "@/components/product-directory";
import { ProductSpotlightPlate } from "@/components/product-spotlight";
import { FeaturedStallList } from "@/components/products-live";
import { copyText, siteCopy } from "@/content/site-copy";
import { pushAppUrl } from "@/lib/native-history";
import {
  isCatalogueBrowseUrl,
  productsBrowseHref,
  productsBrowsePath,
  parseCatalogueSort,
  type CatalogueSort,
} from "@/lib/product-browse-href";
import {
  BREAKFAST_ID,
  BREAKFAST_SLUGS,
  catalogueHeading,
  catalogueSpotlightView,
  filterCatalogue,
  sortCatalogue,
  parseAisle,
  type BrowseGuide,
  type CatalogueAisle,
} from "@/lib/product-catalogue";
import type { ProductPhoto } from "@/lib/data/product-photos";
import type {
  ProductMarketClock,
  ProductsAtlasSpotlight,
  ProductsAtlasStallPreview,
} from "@/lib/products-atlas-data";
import type { DirectoryCensus } from "@/lib/data/catalog";
import { formatCensus } from "@/lib/stall-plate";
import { cn } from "@/lib/utils";

const productsCopy = siteCopy["/products"];

function browseSelection(url: URL) {
  if (url.origin !== window.location.origin || !isCatalogueBrowseUrl(url)) return null;
  return {
    aisle: parseAisle(url.searchParams.get("aisle")),
    sort: parseCatalogueSort(url.searchParams.get("sort") ?? undefined),
  };
}

function placeCatalogue() {
  const current = document.getElementById("catalogue-heading");
  if (!current) return;
  const header = document.querySelector("header");
  const offset = header instanceof HTMLElement ? header.getBoundingClientRect().bottom : 0;
  const top = current.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo(0, Math.max(0, top));
}

export function ProductsBrowse({
  initialAisle,
  initialSort,
  guides,
  aisles,
  aislePhotos,
  stallsByAisle,
  featuredStalls,
  census,
  renderedAt,
  marketClocks,
  status,
  searchPlate,
}: {
  initialAisle: string | null;
  initialSort: CatalogueSort;
  guides: BrowseGuide[];
  aisles: CatalogueAisle[];
  aislePhotos: Record<string, ProductPhoto>;
  stallsByAisle: Record<string, ProductsAtlasStallPreview[]>;
  featuredStalls: ProductsAtlasStallPreview[];
  census: DirectoryCensus;
  renderedAt: number;
  marketClocks: ProductMarketClock[];
  status: ReactNode;
  searchPlate: ReactNode;
}) {
  const [aisle, setAisle] = useState(initialAisle);
  const [sort, setSort] = useState(initialSort);

  const commit = useCallback((nextAisle: string | null, nextSort: CatalogueSort, history: "push" | "stay") => {
    setAisle(nextAisle);
    setSort(nextSort);
    if (history !== "push") return;
    const href = productsBrowsePath(nextAisle, nextSort);
    const current = `${window.location.pathname}${window.location.search}`;
    if (href !== current) pushAppUrl(href);
  }, []);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      const selection = browseSelection(url);
      if (!selection) return;
      const next = `${url.pathname}${url.search}`;
      const current = `${window.location.pathname}${window.location.search}`;
      if (url.hash && next === current) return;
      event.preventDefault();
      event.stopPropagation();
      commit(selection.aisle, selection.sort, "push");
    }
    function onPop(event: PopStateEvent) {
      const selection = browseSelection(new URL(window.location.href));
      if (!selection) return;
      event.stopImmediatePropagation();
      commit(selection.aisle, selection.sort, "stay");
    }
    window.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop, true);
    };
  }, [commit]);

  const opened = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const openOnCatalogue = aisle != null || window.location.hash === "#products";
      if (!opened.current) {
        opened.current = true;
        if (!openOnCatalogue) return;
      }
      placeCatalogue();
    });
    return () => cancelAnimationFrame(frame);
  }, [aisle, sort]);

  const view = useMemo(
    () => catalogueSpotlightView({ guides, aisles, aisle, aislePhotos }),
    [guides, aisles, aisle, aislePhotos],
  );
  const spotlightStalls =
    aisle && aisle !== BREAKFAST_ID && stallsByAisle[aisle]?.length
      ? stallsByAisle[aisle]!
      : featuredStalls.slice(0, 4);
  const spotlight: ProductsAtlasSpotlight = {
    id: aisle ?? "all",
    label: view.label,
    blurb: view.blurb,
    photo: view.photo,
    guideCount: view.guideCount,
    vendorCount: view.vendorCount,
    topGuides: view.topGuides,
    featuredStalls: spotlightStalls,
  };
  const heading = catalogueHeading(aisle);
  const cards = useMemo(
    () =>
      sortCatalogue(filterCatalogue(guides, aisle), sort, aisle).map((page) => ({
        term: page.term,
        slug: page.slug,
        imageUrl: page.imageUrl,
        imageAlt: page.imageAlt,
      })),
    [guides, aisle, sort],
  );
  const choices = useMemo(
    () => [
      { id: null, label: "All products", count: guides.length },
      { id: BREAKFAST_ID, label: "Breakfast staples", count: BREAKFAST_SLUGS.length },
      ...aisles.map((item) => ({ id: item.id, label: item.label, count: item.pages.length })),
    ],
    [guides.length, aisles],
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={productsBrowseHref(null, sort)}
            prefetch={false}
            scroll={false}
            className={cn(
              "stall-chip-sm inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
              aisle == null
                ? "bg-primary text-primary-foreground"
                : "bg-card text-foreground ring-1 ring-border hover:bg-secondary",
            )}
          >
            <TagMark className={cn("size-3.5", aisle == null ? "text-primary-foreground" : "text-primary")} />
            <span>All products</span>
          </Link>
          {aisles.slice(0, 4).map((item) => {
            const active = aisle === item.id;
            return (
              <Link
                key={item.id}
                href={productsBrowseHref(item.id, sort)}
                prefetch={false}
                scroll={false}
                className={cn(
                  "stall-chip-sm inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-foreground ring-1 ring-border hover:bg-secondary",
                )}
              >
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
        {status}
      </div>

      <section className="mt-4 grid gap-5 lg:grid-cols-12">
        {searchPlate}
        <ProductSpotlightPlate
          spotlight={spotlight}
          jumpHref="#products"
          jumpLabel={productsCopy.jumpToCatalogue}
        />
      </section>

      <ProductAisles
        aisles={aisles}
        aisle={aisle}
        sort={sort}
        photos={aislePhotos}
        stallsByAisle={stallsByAisle}
      />

      <ProductCatalogue
        pages={cards}
        choices={choices}
        aisle={aisle}
        sort={sort}
        title={heading.title}
        blurb={heading.blurb}
        onSort={(next) => commit(aisle, next, "push")}
      />

      {featuredStalls.length > 0 ? (
        <section
          aria-label={productsCopy.publishedMenusLabel}
          className="mt-8 bg-card p-5 ring-1 ring-board sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
            <h2 className="min-w-0">{productsCopy.publishedMenus}</h2>
            <Link
              href="/markets#directory-vendors"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              <span>{copyText(productsCopy.browseAllStalls, { count: formatCensus(census.vendors) })}</span>
              <CaretRightMark className="size-3.5" />
            </Link>
          </div>
          <FeaturedStallList stalls={featuredStalls} renderedAt={renderedAt} marketClocks={marketClocks} />
        </section>
      ) : null}

      <ProductDirectory aisles={aisles} />

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 bg-card px-5 py-4 ring-1 ring-board">
        <p className="text-base text-muted-foreground">
          Planning a market visit this week? Inspect every hall&apos;s hours, map, and vendor roster.
        </p>
        <Link
          href="/markets"
          className="stall-chip inline-flex h-10 items-center gap-2 bg-primary px-5 text-base font-medium text-primary-foreground hover:brightness-110"
        >
          <span>See this week&apos;s markets</span>
          <CaretRightMark className="size-3.5" />
        </Link>
      </div>
    </>
  );
}
