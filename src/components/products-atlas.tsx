import Link from "next/link";
import { CrateMark, RulesMark, TagMark } from "@/components/marks";
import { ProductSpotlightPlate } from "@/components/product-spotlight";
import { ProductsBrowse } from "@/components/products-browse";
import { VendorHitList } from "@/components/product-results";
import { ProductSearchForm } from "@/components/product-search-form";
import { SortableProductHits } from "@/components/product-sort-list";
import { ProductsLiveStatus } from "@/components/products-live";
import type { DirectoryCensus } from "@/lib/data/catalog";
import type { ProductPhoto } from "@/lib/data/product-photos";
import { copyText, siteCopy } from "@/content/site-copy";
import { productsBrowseHref, type CatalogueSort } from "@/lib/product-browse-href";
import type { BrowseGuide, CatalogueAisle } from "@/lib/product-catalogue";
import type { ProductHit, VendorHit } from "@/lib/product-hits";
import type {
  ProductMarketClock,
  ProductsAtlasSpotlight,
  ProductsAtlasStallPreview,
} from "@/lib/products-atlas-data";
import { formatCensus } from "@/lib/stall-plate";
import { cn } from "@/lib/utils";

const productsCopy = siteCopy["/products"];

export function ProductsAtlas({
  q,
  openToday,
  marketSlug,
  day,
  aisle,
  sort,
  filtersNeedQuery,
  today,
  halls,
  products,
  shops,
  guides,
  aisles,
  aislePhotos,
  census,
  renderedAt,
  marketClocks,
  spotlight,
  stallsByAisle,
  featuredStalls,
  rateLimited = false,
}: {
  q: string;
  openToday: boolean;
  marketSlug: string | null;
  day: number | null;
  aisle: string | null;
  sort: CatalogueSort;
  filtersNeedQuery: boolean;
  today: number;
  halls: { slug: string; name: string }[];
  products: ProductHit[];
  shops: VendorHit[];
  guides: BrowseGuide[];
  aisles: CatalogueAisle[];
  aislePhotos: Record<string, ProductPhoto>;
  census: DirectoryCensus;
  renderedAt: number;
  marketClocks: ProductMarketClock[];
  spotlight: ProductsAtlasSpotlight;
  stallsByAisle: Record<string, ProductsAtlasStallPreview[]>;
  featuredStalls: ProductsAtlasStallPreview[];
  rateLimited?: boolean;
}) {
  const searchPlate = (
    <div className="flex flex-col justify-between bg-primary p-6 text-primary-foreground ring-1 ring-board lg:col-span-7">
      <div>
        <h1 className="text-primary-foreground">
          {q ? copyText(productsCopy.searchTitle, { query: q }) : productsCopy.h1}
        </h1>
        <p className="type-lede mt-2 max-w-2xl text-primary-foreground/95">{productsCopy.lede}</p>
        <ProductSearchForm
          q={q}
          openToday={openToday}
          marketSlug={marketSlug}
          day={day}
          markets={halls}
          tone="plate"
        />
        {filtersNeedQuery ? (
          <p className="mt-3 rounded bg-primary-foreground/15 px-3 py-2 text-base text-primary-foreground">
            {productsCopy.filtersNeedQuery}
          </p>
        ) : null}
      </div>
      <div className="mt-6 border-t border-primary-foreground/15 pt-4">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-primary-foreground/12 px-3.5 py-2.5">
            <p className="type-census text-2xl text-primary-foreground sm:text-3xl">{formatCensus(census.menus)}</p>
            <p className="text-sm text-primary-foreground/85">Menu items</p>
          </div>
          <div className="rounded-lg bg-primary-foreground/12 px-3.5 py-2.5">
            <p className="type-census text-2xl text-primary-foreground sm:text-3xl">{formatCensus(census.vendors)}</p>
            <p className="text-sm text-primary-foreground/85">Market vendors</p>
          </div>
          <div className="rounded-lg bg-primary-foreground/12 px-3.5 py-2.5">
            <p className="type-census text-2xl text-primary-foreground sm:text-3xl">{formatCensus(census.markets)}</p>
            <p className="text-sm text-primary-foreground/85">Toronto markets</p>
          </div>
        </div>
      </div>
    </div>
  );

  if (!q) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6">
        <ProductsBrowse
          initialAisle={aisle}
          initialSort={sort}
          guides={guides}
          aisles={aisles}
          aislePhotos={aislePhotos}
          stallsByAisle={stallsByAisle}
          featuredStalls={featuredStalls}
          census={census}
          renderedAt={renderedAt}
          marketClocks={marketClocks}
          status={<ProductsLiveStatus renderedAt={renderedAt} marketClocks={marketClocks} />}
          searchPlate={searchPlate}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6">
      {/* Top Category & Live Market Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={productsBrowseHref(null, sort)}
            prefetch={false}
            scroll={false}
            className={cn(
              "stall-chip-sm inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
              !q && aisle == null
                ? "bg-primary text-primary-foreground"
                : "bg-card text-foreground ring-1 ring-border hover:bg-secondary",
            )}
          >
            <TagMark
              className={cn(
                "size-3.5",
                !q && aisle == null ? "text-primary-foreground" : "text-primary",
              )}
            />
            <span>All products</span>
          </Link>
          {aisles.slice(0, 4).map((item) => {
            const active = !q && aisle === item.id;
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

        <ProductsLiveStatus renderedAt={renderedAt} marketClocks={marketClocks} />
      </div>

      <section className="mt-4 grid gap-5 lg:grid-cols-12">
        {searchPlate}
        <ProductSpotlightPlate
          spotlight={spotlight}
          jumpHref="#search-results"
          jumpLabel={productsCopy.jumpToResults}
        />
      </section>

        <div
          id="search-results"
          className="mt-8 grid gap-8 lg:grid-cols-12 lg:items-start"
        >
          {/* Left 8 Columns: Matching Product Items */}
          <div className="flex flex-col gap-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-card px-5 py-3.5 ring-1 ring-board">
              <div className="flex items-center gap-2.5">
                <CrateMark className="size-5 text-primary" />
                <h2>{copyText(productsCopy.productsMatching, { query: q })}</h2>
              </div>
              <Link
                href="/products"
                className="stall-chip-sm inline-flex items-center bg-secondary px-3 py-1.5 text-sm font-medium text-foreground hover:bg-primary hover:text-primary-foreground"
              >
                {productsCopy.browseCategories}
              </Link>
            </div>

            {products.length ? (
              <SortableProductHits
                hits={products}
                today={today}
                page={{ q, openToday, marketSlug, day }}
              />
            ) : (
              <div className="bg-card p-6 ring-1 ring-board">
                <p className="text-base font-medium text-foreground">
                  {rateLimited
                    ? "Too many searches from this connection right now. Try again in a few minutes, or browse product categories below."
                    : "No products match that search."}
                </p>
                {!rateLimited ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Try a broader term or jump directly to one of our popular product guides below.
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-2">
                  {spotlight.topGuides.map((g) => (
                    <Link
                      key={g.slug}
                      href={`/find/${g.slug}`}
                      className="stall-chip-sm inline-flex items-center gap-1.5 bg-receipt px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-border hover:bg-primary hover:text-primary-foreground"
                    >
                      <span>{g.term}</span>
                      <span className="type-nums text-muted-foreground">({g.vendors})</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right 4 Columns: Matching Vendors & Category Guides Rail */}
          <aside className="flex flex-col gap-6 lg:sticky lg:top-20 lg:col-span-4">
            <section className="bg-card ring-1 ring-board">
              <div className="flex items-center justify-between gap-2 border-b border-black/15 bg-primary px-5 py-3.5 text-primary-foreground">
                <div className="flex items-center gap-2">
                  <RulesMark className="size-4 text-primary-foreground" />
                  <h2 className="text-xl text-primary-foreground">{productsCopy.vendors}</h2>
                </div>
                <span className="stall-chip-sm type-nums bg-board/80 px-2.5 py-0.5 text-sm font-medium text-chalk">
                  {shops.length}
                </span>
              </div>

              <div className="p-4">
                {shops.length ? (
                  <VendorHitList vendors={shops} />
                ) : (
                  <p className="text-base text-muted-foreground">
                    {productsCopy.noOtherVendors}
                  </p>
                )}
              </div>
            </section>

            {/* Popular Product Guides Card */}
            <div className="bg-card p-5 ring-1 ring-board">
              <p className="type-kicker text-primary">{productsCopy.curatedGuides}</p>
              <h3 className="mt-0.5">{productsCopy.browseByCategory}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {copyText(productsCopy.compareStalls)}
              </p>
              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {aisles.slice(0, 8).map((item) => (
                  <Link
                    key={item.id}
                    href={productsBrowseHref(item.id, sort)}
                    prefetch={false}
            scroll={false}
                    className="inline-flex items-center gap-1 rounded bg-receipt px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary"
                  >
                    <span>{item.label}</span>
                    <span className="type-nums text-muted-foreground">
                      ({item.pages.length})
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </aside>
        </div>
    </div>
  );
}
