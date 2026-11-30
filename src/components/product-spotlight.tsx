import Link from "next/link";
import { CaretRightMark, PlateMark } from "@/components/marks";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { StallEmblem } from "@/components/stall-emblem";
import { siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";
import type { ProductsAtlasSpotlight } from "@/lib/products-atlas-data";

const productsCopy = siteCopy["/products"];

export function ProductSpotlightPlate({
  spotlight,
  jumpHref,
  jumpLabel,
}: {
  spotlight: ProductsAtlasSpotlight;
  jumpHref: string;
  jumpLabel: string;
}) {
  return (
    <div className="flex flex-col justify-between bg-card ring-1 ring-board lg:col-span-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-receipt px-5 py-3">
          <div className="flex items-center gap-2">
            <PlateMark className="size-4 text-primary" />
            <p className="type-kicker font-medium text-foreground">{spotlight.label}</p>
          </div>
          <span className="stall-chip-sm type-nums bg-stamp px-2.5 py-0.5 text-sm font-medium text-chalk">
            {spotlight.guideCount} {spotlight.guideCount === 1 ? "guide" : "guides"}
          </span>
        </div>

        <div className="p-5">
          <ProductPhotoFrame
            name={spotlight.label}
            photo={spotlight.photo}
            className="aspect-[16/9] w-full border border-border"
          />

          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{spotlight.blurb}</p>

          {spotlight.topGuides.length > 0 ? (
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {spotlight.topGuides.map((guide) => (
                <Link
                  key={guide.slug}
                  href={`/find/${guide.slug}`}
                  className="inline-flex items-center gap-1 rounded bg-receipt px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-primary hover:text-primary-foreground"
                >
                  <span>{guide.term}</span>
                  <span className="type-nums text-muted-foreground">({guide.vendors})</span>
                </Link>
              ))}
            </div>
          ) : null}

          {spotlight.featuredStalls.length > 0 ? (
            <div className="mt-4 bg-receipt p-3.5 ring-1 ring-border shadow-[inset_3px_0_0_var(--primary)]">
              <p className="type-kicker text-primary">{productsCopy.stallsSelling}</p>
              <ul className="mt-2 divide-y divide-dashed divide-border">
                {spotlight.featuredStalls.slice(0, 2).map((stall) => {
                  const price = formatPrice(stall.priceCents);
                  return (
                    <li
                      key={stall.slug}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <StallEmblem src={stall.logoUrl} name={stall.name} kind="vendor" size="sm" tone="paper" />
                        <div className="min-w-0">
                          <Link
                            href={`/vendors/${stall.slug}`}
                            className="block text-sm font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {stall.name}
                          </Link>
                          <p className="text-sm text-muted-foreground">
                            {stall.itemName}
                            {stall.marketName ? ` · ${stall.marketName}` : ""}
                          </p>
                        </div>
                      </div>
                      {price ? (
                        <span className="stall-chip-sm type-nums bg-stamp px-2 py-0.5 text-sm font-medium text-chalk">
                          {price}
                        </span>
                      ) : (
                        <Link
                          href={`/vendors/${stall.slug}`}
                          className="text-sm font-medium text-primary hover:underline"
                        >
                          Menu →
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-receipt px-5 py-3 text-sm">
        <span className="font-medium text-muted-foreground">Ready to browse:</span>
        <a href={jumpHref} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <span>{jumpLabel}</span>
          <CaretRightMark className="size-3.5" />
        </a>
      </div>
    </div>
  );
}
