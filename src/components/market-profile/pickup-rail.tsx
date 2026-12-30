"use client";

import { BuyAction } from "@/components/buy-action";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { CategoryMark } from "@/components/marks";
import { formatPrice } from "@/lib/format";
import type { MarketProfilePreview } from "@/lib/market-profile";

export function PickupRail({
  data,
  todayOpen,
}: {
  data: MarketProfilePreview;
  todayOpen: boolean;
}) {
  const items = data.products.filter((item) => item.saleOffer).slice(0, 8);
  if (!items.length) return null;
  return (
    <section aria-label={todayOpen ? "Pickup today" : "Order ahead"} className="mt-6">
      <h2>{todayOpen ? "Pickup today" : "Order ahead"}</h2>
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-4 md:overflow-visible">
        {items.map((item) => (
          <li key={item.id} className="w-44 shrink-0 bg-card ring-1 ring-board md:w-auto">
            {item.imageUrl ? (
              <ProductPhotoFrame name={item.name} photo={{ url: item.imageUrl, alt: item.name }} className="aspect-square w-full" />
            ) : (
              <div className="flex aspect-square items-center justify-center bg-receipt text-primary">
                <CategoryMark category={item.category} size="heading" />
              </div>
            )}
            <div className="grid gap-2 p-3">
              <p className="text-base font-medium">{item.name}</p>
              <p className="text-sm text-muted-foreground">{item.vendorName}</p>
              {item.priceCents != null ? <p className="type-nums text-sm">{formatPrice(item.priceCents)}</p> : <p className="text-sm">Pay at the vendor</p>}
              {item.saleOffer ? <BuyAction offer={item.saleOffer} name={item.name} marketSlug={data.market.slug} fullWidth /> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
