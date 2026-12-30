"use client";

import Link from "next/link";
import { BuyAction } from "@/components/buy-action";
import { CaretRightMark } from "@/components/marks";
import { ListingScore } from "@/components/listing-score";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { SaveButton } from "@/components/save-button";
import { StallEmblem } from "@/components/stall-emblem";
import { TagList } from "@/components/tag-list";
import { formatPrice } from "@/lib/format";
import { textListsName } from "@/lib/header-match";
import type { MarketProfileVendor } from "@/lib/market-profile";
import { formatCensus } from "@/lib/stall-plate";

export function VendorGrid({
  vendors,
  query,
  marketSlug,
  hits,
}: {
  vendors: MarketProfileVendor[];
  query: string;
  marketSlug: string;
  hits: Record<string, Array<{ id: string; name: string; priceCents?: number | null }>>;
}) {
  if (!vendors.length) {
    return <p className="text-base text-muted-foreground">No vendors match.</p>;
  }
  return (
    <ul className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {vendors.map((vendor) => {
        const needle = query.trim();
        const hitLines = needle ? hits[vendor.slug] ?? [] : [];
        const matched = needle ? vendor.items.filter((item) => textListsName(needle, item.name)) : [];
        const featured = matched.length ? matched.slice(0, 3) : vendor.items;
        const lines = hitLines.length
          ? hitLines.slice(0, 3).map((hit) => {
              const known = vendor.items.find((item) => item.id === hit.id);
              return known ?? { id: hit.id, name: hit.name, priceCents: hit.priceCents ?? null, saleOffer: null };
            })
          : featured;
        const photo = vendor.items.find((item) => item.imageUrl);
        const dayLine = [
          vendor.dayLabel,
          vendor.marketCount > 1 ? `Serving ${formatCensus(vendor.marketCount)} markets` : null,
        ].filter(Boolean).join(" · ");
        const showStall = Boolean(vendor.placeLabel && vendor.placeCode);
        return (
          <li key={vendor.id}>
            <article className="flex flex-col bg-card ring-1 ring-board">
              <div className="flex items-start justify-between gap-3 p-5 pb-2">
                <div className="flex min-w-0 items-start gap-3">
                  {photo?.imageUrl ? (
                    <ProductPhotoFrame name={vendor.name} photo={{ url: photo.imageUrl, alt: "" }} decorative className="size-11 shrink-0" />
                  ) : (
                    <StallEmblem src={vendor.logoUrl} name={vendor.name} kind="vendor" category={vendor.categoryId} size="md" className="mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <h3>
                      <Link href={`/vendors/${vendor.slug}`} className="hover:text-primary hover:underline">
                        {vendor.name}
                      </Link>
                    </h3>
                    {dayLine || showStall || vendor.ratingAvg != null ? (
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
                        <ListingScore compact ratingAvg={vendor.ratingAvg} reviewCount={vendor.reviewCount} />
                        {dayLine || showStall ? (
                          <span>
                            {dayLine}
                            {showStall ? (
                              <>
                                {dayLine ? " · " : null}
                                {vendor.placeLabel} <span className="type-nums">{vendor.placeCode}</span>
                              </>
                            ) : null}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                </div>
                <SaveButton kind="vendor" slug={vendor.slug} name={vendor.name} size="sm" />
              </div>
              {lines.length ? (
                <ul className="divide-y divide-border border-t border-border">
                  {lines.map((item) => {
                    const amount = formatPrice(item.priceCents ?? null);
                    const saleOffer = item.saleOffer;
                    return (
                      <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2 text-sm">
                        <span className="min-w-32 flex-1">{item.name}</span>
                        <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                          {amount ? <span className="type-nums whitespace-nowrap">{amount}</span> : null}
                          {saleOffer ? <BuyAction offer={saleOffer} name={item.name} marketSlug={marketSlug} /> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : vendor.about ? (
                <p className="border-t border-border px-5 py-3 text-base leading-relaxed text-muted-foreground">{vendor.about}</p>
              ) : null}
              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-receipt px-5 py-3">
                <TagList tags={vendor.tags.slice(0, 4)} />
                <Link href={`/vendors/${vendor.slug}`} className="ml-auto inline-flex shrink-0 items-center gap-1 text-base font-medium text-primary hover:underline">
                  View menu
                  <CaretRightMark size="control" />
                </Link>
              </footer>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
