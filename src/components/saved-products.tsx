"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { menuItemPhotoUrls } from "@/app/actions/menu-item-photos";
import { menuItemSaleOffers, type SavedItemSale } from "@/app/actions/sale-offers";
import { Hours } from "@/components/hours";
import { ListingMark } from "@/components/listing-mark";
import { ListingScore } from "@/components/listing-score";
import { MenuItemPhoto } from "@/components/menu-item-photo";
import { menuItemPhotoPairKey } from "@/lib/menu-item-photo-match";
import { savedSaleLookupKey } from "@/lib/selling";
import { SaleOfferLink } from "@/components/sale-offer-link";
import { ProductSaveButton } from "@/components/save-button";
import { WEEKDAYS } from "@/lib/constants";
import { formatPrice } from "@/lib/format";
import type { SavedProduct } from "@/lib/product-saves";
import { followSaveSlug, type SaveAlias } from "@/lib/save-aliases";
import type { Market, Vendor } from "@/types/database";

function shortDays(days: number[]) {
  const names = [...new Set(days.filter((day) => day >= 0 && day <= 6))].sort((a, b) => a - b);
  if (!names.length) return null;
  return names.map((day) => WEEKDAYS[day].slice(0, 3)).join(", ");
}

function SavedProductCard({
  product,
  vendor,
  markets,
  photos,
  sales,
  aliases,
}: {
  product: SavedProduct;
  vendor?: Vendor;
  markets: Map<string, Market>;
  photos: Record<string, string>;
  sales: Record<string, SavedItemSale>;
  aliases: readonly SaveAlias[];
}) {
  const vendorSlug = followSaveSlug(aliases, "vendor", product.vendorSlug);
  const vendorName = vendor?.name ?? product.vendorName;
  const ratingAvg = vendor ? vendor.rating_avg : product.ratingAvg;
  const reviewCount = vendor ? vendor.review_count : product.reviewCount;

  return (
    <li className="rounded-xl bg-card ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-xl border-b border-black/10 bg-primary px-4 py-3 text-primary-foreground">
        <div className="flex min-w-[min(100%,12rem)] max-w-full flex-1 items-center gap-2">
          <ListingMark src={vendor?.logo_url} plate />
          <p className="min-w-0">
            <Link href={`/vendors/${vendorSlug}`} className="text-base font-medium hover:underline">
              {vendorName}
            </Link>
            <ListingScore parens ratingAvg={ratingAvg} reviewCount={reviewCount} className="ml-2" />
          </p>
        </div>
        <ProductSaveButton product={product} />
      </div>
      <ul>
        {product.items.map((item, index) => {
          const photoKey = menuItemPhotoPairKey(vendorSlug, item.name);
          const saleKey = savedSaleLookupKey(vendorSlug, item.name, item.priceCents);
          const live = saleKey ? sales[saleKey] : undefined;
          const price = formatPrice(live ? live.priceCents : item.priceCents);
          const offer = live?.offer ?? null;
          return (
            <li
              key={`${product.slug}-item-${index}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-dashed border-border bg-secondary px-4 py-2.5 text-foreground"
            >
              <div className="flex min-w-40 flex-1 items-start gap-3">
                <MenuItemPhoto url={photos[photoKey ?? ""]} />
                <p className="min-w-0 text-base font-medium">
                  {item.href ? (
                    <Link href={item.href} className="hover:underline">
                      {item.name}
                    </Link>
                  ) : (
                    item.name
                  )}
                </p>
              </div>
              {price || offer ? (
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  {price ? (
                    <span className="type-nums whitespace-nowrap text-sm text-foreground">{price}</span>
                  ) : null}
                  {offer ? <SaleOfferLink href={offer.href} label={offer.label} /> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {product.markets.length ? (
        <ul>
          {product.markets.map((market) => {
            const marketSlug = followSaveSlug(aliases, "market", market.slug);
            const live = markets.get(marketSlug);
            const name = live?.name ?? market.name;
            const scoreAvg = live ? live.rating_avg : market.ratingAvg;
            const scoreCount = live ? live.review_count : market.reviewCount;
            const days = shortDays(market.days);
            return (
              <li key={market.slug} className="border-b border-border px-4 py-3 last:border-b-0">
                <p className="min-w-0">
                  <Link href={`/markets/${marketSlug}`} className="text-base font-medium hover:underline">
                    {name}
                  </Link>
                  <ListingScore
                    parens
                    ratingAvg={scoreAvg}
                    reviewCount={scoreCount}
                    className="ml-2 text-stamp"
                  />
                </p>
                {market.hours.length ? (
                  <p className="mt-1 grid grid-cols-[auto_auto] justify-start gap-x-3 gap-y-0.5">
                    {market.hours.map((row) => (
                      <span key={`${market.slug}-${row.day}-${row.hours}`} className="contents">
                        <span className="text-sm text-muted-foreground">{row.day}</span>
                        <Hours value={row.hours} className="text-muted-foreground" />
                      </span>
                    ))}
                  </p>
                ) : days ? (
                  <p className="type-nums mt-1 text-sm">{days}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

export function SavedProductsSection({
  products,
  markets,
  vendors,
  aliases = [],
  heading: Heading,
  className,
}: {
  products: SavedProduct[];
  markets: Market[];
  vendors: Vendor[];
  aliases?: readonly SaveAlias[];
  heading: "h2" | "h3";
  className?: string;
}) {
  const vendorBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const marketBySlug = new Map(markets.map((market) => [market.slug, market]));
  const rows = [...products].reverse();
  const pairs = useMemo(
    () =>
      products.flatMap((product) =>
        product.items.map((item) => ({
          vendorSlug: followSaveSlug(aliases, "vendor", product.vendorSlug),
          name: item.name,
          priceCents: item.priceCents,
        })),
      ),
    [products, aliases],
  );
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [sales, setSales] = useState<Record<string, SavedItemSale>>({});

  useEffect(() => {
    if (!pairs.length) return;
    let cancelled = false;
    void menuItemPhotoUrls(pairs)
      .then((next) => {
        if (!cancelled) setPhotos(next);
      })
      .catch(() => {
        if (!cancelled) setPhotos({});
      });
    void menuItemSaleOffers(pairs)
      .then((next) => {
        if (!cancelled) setSales(next);
      })
      .catch(() => {
        if (!cancelled) setSales({});
      });
    return () => {
      cancelled = true;
    };
  }, [pairs]);

  return (
    <section className={className}>
      <Heading>Products</Heading>
      {rows.length ? (
        <ul className="mt-3 grid gap-4">
          {rows.map((product) => (
            <SavedProductCard
              key={product.slug}
              product={product}
              vendor={vendorBySlug.get(followSaveSlug(aliases, "vendor", product.vendorSlug))}
              markets={marketBySlug}
              photos={photos}
              sales={sales}
              aliases={aliases}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No products on the list.</p>
      )}
    </section>
  );
}
