"use client";

import Link from "next/link";
import { BuyAction } from "@/components/buy-action";
import { CategoryMark } from "@/components/marks";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { ProductSaveButton } from "@/components/save-button";
import { formatPrice } from "@/lib/format";
import { productFromInput } from "@/lib/product-saves";
import type { MarketProfilePreview } from "@/lib/market-profile";

type Product = MarketProfilePreview["products"][number];

export function ProductGrid({
  products,
  marketSlug,
}: {
  products: Product[];
  marketSlug: string;
}) {
  if (!products.length) {
    return <p className="text-base text-muted-foreground">No listed items match.</p>;
  }
  return (
    <ul className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 min-[768px]:grid-cols-3 min-[1200px]:grid-cols-4">
      {products.map((item) => {
        const saved = productFromInput({
          vendorSlug: item.vendorSlug,
          vendorName: item.vendorName,
          ratingAvg: null,
          reviewCount: 0,
          items: [{ name: item.name, priceCents: item.priceCents, href: item.saleOffer?.href ?? `/vendors/${item.vendorSlug}` }],
          markets: [],
        });
        return (
          <li key={item.id} className="flex min-w-0 flex-col bg-card ring-1 ring-board">
            {item.imageUrl ? (
              <ProductPhotoFrame name={item.name} photo={{ url: item.imageUrl, alt: item.name }} className="aspect-square w-full border-b border-border" />
            ) : (
              <div className="flex aspect-square items-center justify-center border-b border-border bg-receipt text-primary">
                <CategoryMark category={item.category} size="heading" />
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
              <h3 className="break-words">
                <Link href={`/vendors/${item.vendorSlug}`} className="hover:text-primary hover:underline">
                  {item.name}
                </Link>
              </h3>
              <Link href={`/vendors/${item.vendorSlug}`} className="break-words text-sm font-medium text-primary hover:underline">
                {item.vendorName}
              </Link>
              {item.priceCents != null ? (
                <p className="type-nums text-sm">{formatPrice(item.priceCents)}</p>
              ) : item.containsAlcohol ? (
                <p className="text-sm">Pay at the vendor</p>
              ) : null}
              {saved ? <ProductSaveButton product={saved} /> : null}
              {item.saleOffer ? (
                <BuyAction offer={item.saleOffer} name={item.name} marketSlug={marketSlug} fullWidth />
              ) : (
                <Link href={`/vendors/${item.vendorSlug}`} className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
                  See vendor
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
