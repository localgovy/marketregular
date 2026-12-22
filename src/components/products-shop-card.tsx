"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { BookmarkMark, CaretRightMark, WeekMark } from "@/components/marks";
import { StallEmblem } from "@/components/stall-emblem";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { SaleOfferLink } from "@/components/sale-offer-link";
import {
  categoryName,
  dietTags,
  listingWhen,
  marketWhen,
  priceSticker,
  savedProductFromShop,
  type ShopProduct,
} from "@/lib/products-shop";
import type { ProductsShopQuery } from "@/lib/products-shop-query";
import { cn } from "@/lib/utils";

export const shopChipClass =
  "stall-chip-sm relative inline-flex min-h-11 items-center justify-center bg-border px-3 py-1 text-sm font-medium text-foreground hover:bg-foreground/25 lg:min-h-9";
export const shopChipActiveClass =
  "stall-chip-sm inline-flex min-h-11 items-center gap-1.5 bg-board px-3 py-1 text-sm font-medium text-chalk lg:min-h-9";
export const shopButtonClass =
  "stall-chip relative inline-flex h-11 items-center justify-center bg-border px-3.5 text-sm font-medium text-foreground hover:bg-foreground/25 lg:h-10";
export const shopPrimaryButtonClass =
  "stall-chip inline-flex h-11 items-center justify-center gap-1.5 bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-board lg:h-10";

export function ChipFace({ children, fillClass }: { children: ReactNode; fillClass?: string }) {
  return (
    <>
      <span aria-hidden className={cn("stall-chip-fill", fillClass)} />
      <span className="relative inline-flex items-center gap-1.5">{children}</span>
    </>
  );
}

function ProductPhoto({
  item,
  priority = false,
  fit = "cover",
}: {
  item: ShopProduct;
  priority?: boolean;
  fit?: "cover" | "contain";
}) {
  const [failed, setFailed] = useState(false);
  if (!item.imageUrl || failed) {
    return (
      <span className="flex size-full flex-col items-center justify-center gap-2 bg-[repeating-linear-gradient(135deg,#efe9dc_0_10px,#e9e2d3_10px_20px)] px-4 text-center">
        <StallEmblem src={item.logoUrl} name={item.vendorName} kind="vendor" size="lg" tone="paper" />
        <span className="text-base font-medium text-board">{item.vendorName}</span>
        <span className="text-sm text-muted-foreground">No photo yet</span>
      </span>
    );
  }
  const contain = fit === "contain" || item.containsAlcohol;
  return (
    <img
      src={item.imageUrl}
      alt=""
      width={480}
      height={480}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={cn("size-full", contain ? "bg-white object-contain p-2" : "object-cover")}
      onError={() => setFailed(true)}
    />
  );
}

function SaveChip({
  item,
  saved,
  onSave,
  className,
}: {
  item: ShopProduct;
  saved: boolean;
  onSave: (item: ShopProduct) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${item.name} from saved products` : `Save ${item.name}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onSave(item);
      }}
      className={cn(
        "stall-chip-sm relative inline-flex h-11 items-center px-2 text-sm font-medium lg:h-8",
        saved ? "gap-1 bg-foreground text-receipt" : "bg-border text-foreground hover:bg-foreground/25",
        className,
      )}
    >
      {saved ? (
        <>
          <BookmarkMark size="chip" />
          <span>Saved</span>
        </>
      ) : (
        <ChipFace>
          <BookmarkMark size="chip" />
          <span>Save</span>
        </ChipFace>
      )}
    </button>
  );
}

export function ProductCard({
  item,
  query,
  saved,
  priority = false,
  resultIndex,
  nowMs,
  className,
  onQuick,
  onSave,
}: {
  item: ShopProduct;
  query: ProductsShopQuery;
  saved: boolean;
  priority?: boolean;
  resultIndex?: number;
  nowMs?: number;
  className?: string;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  const when = listingWhen(item, query, nowMs ? new Date(nowMs) : new Date());
  const sticker = priceSticker(item);
  const marketLine = when.stall ? `${when.marketName} · Stall ${when.stall}` : when.marketName;
  return (
    <li
      data-result-index={resultIndex}
      tabIndex={resultIndex == null ? undefined : -1}
      className={cn(
        "flex min-w-0 flex-col bg-card ring-1 ring-border outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className,
      )}
    >
      <div className="relative aspect-square border-b border-border bg-secondary">
        <button
          type="button"
          className="absolute inset-0 cursor-pointer overflow-hidden"
          aria-label={`Quick view: ${item.name}`}
          onClick={() => onQuick(item)}
        >
          <ProductPhoto item={item} priority={priority} />
        </button>
        {sticker ? (
          <span
            className={cn(
              "type-nums pointer-events-none absolute bottom-2 left-2 -rotate-2 border bg-chalk px-2 py-0.5 leading-none",
              sticker.kind === "market"
                ? "border-dashed border-stamp text-sm text-stamp"
                : "border-foreground text-xl text-foreground",
            )}
          >
            {sticker.text}
          </span>
        ) : null}
        <SaveChip item={item} saved={saved} onSave={onSave} className="absolute top-2 right-2 z-10" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3>
          <button type="button" className="text-left text-foreground hover:underline" onClick={() => onQuick(item)}>
            {item.name}
          </button>
        </h3>
        <Link
          href={`/vendors/${item.vendorSlug}#menu`}
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary hover:underline"
        >
          <StallEmblem src={item.logoUrl} name={item.vendorName} kind="vendor" size="xs" tone="paper" />
          <span className="min-w-0">{item.vendorName}</span>
        </Link>
        {when.marketSlug ? (
          <p className="text-sm text-muted-foreground">
            <Link href={`/markets/${when.marketSlug}`} prefetch={false} className="hover:text-primary hover:underline">
              {marketLine}
            </Link>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{marketLine}</p>
        )}
        <span
          className={cn(
            "stall-chip-sm inline-flex w-max max-w-full items-center gap-1 px-2 py-0.5 text-sm font-medium",
            when.unknown ? "bg-secondary text-muted-foreground" : "bg-[#e5eee9] text-board",
          )}
        >
          <WeekMark size="chip" />
          <span>{when.dateLabel}</span>
        </span>
        <div className="mt-auto grid gap-1.5 pt-1">
          {item.containsAlcohol ? (
            <p className="text-sm text-muted-foreground">Alcohol listing. Sold at the stall.</p>
          ) : null}
          {item.saleOffer ? (
            <SaleOfferLink href={item.saleOffer.href} label={item.saleOffer.label} className="w-full justify-center" />
          ) : (
            <Link
              href={`/vendors/${item.vendorSlug}#menu`}
              prefetch={false}
              aria-label={`See stall at ${item.vendorName} for ${item.name}`}
              className={cn(shopButtonClass, "w-full")}
            >
              <ChipFace>
                <span>See stall</span>
                <CaretRightMark size="chip" />
              </ChipFace>
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

export function ProductGrid({
  items,
  query,
  savedIds,
  startIndex = 0,
  eagerCount = 4,
  columns,
  nowMs,
  onQuick,
  onSave,
}: {
  items: ShopProduct[];
  query: ProductsShopQuery;
  savedIds: ReadonlySet<string>;
  startIndex?: number;
  eagerCount?: number;
  columns: "four" | "results";
  nowMs?: number;
  onQuick: (item: ShopProduct) => void;
  onSave: (item: ShopProduct) => void;
}) {
  return (
    <ul
      className={cn(
        "grid grid-cols-2 gap-2.5 sm:gap-4",
        columns === "four" ? "xl:grid-cols-4" : "xl:grid-cols-3",
        columns === "four" && "lg:grid-cols-3",
      )}
    >
      {items.map((item, index) => (
        <ProductCard
          key={item.id}
          item={item}
          query={query}
          saved={savedIds.has(savedProductFromShop(item)?.slug ?? item.id)}
          resultIndex={startIndex + index}
          nowMs={nowMs}
          priority={startIndex + index < eagerCount}
          onQuick={onQuick}
          onSave={onSave}
        />
      ))}
    </ul>
  );
}

export function QuickView({
  item,
  query,
  saved,
  nowMs,
  onClose,
  onSave,
}: {
  item: ShopProduct | null;
  query: ProductsShopQuery;
  saved: boolean;
  nowMs?: number;
  onClose: () => void;
  onSave: (item: ShopProduct) => void;
}) {
  const now = nowMs ? new Date(nowMs) : new Date();
  const when = item ? listingWhen(item, query, now) : null;
  const sticker = item ? priceSticker(item) : null;
  const guide = item?.href.startsWith("/find/") ? item.href : null;
  return (
    <Dialog open={item != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="top-0 left-0 flex h-dvh max-h-none w-full max-w-none translate-none flex-col gap-0 overflow-hidden rounded-none bg-card p-0 text-base text-card-foreground ring-1 ring-border max-lg:[&_[data-slot=dialog-close]]:top-1 max-lg:[&_[data-slot=dialog-close]]:right-1 max-lg:[&_[data-slot=dialog-close]]:size-11 sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[92vh] sm:w-[min(920px,calc(100%-2rem))] sm:max-w-[920px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sm">
        {item && when ? (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 pr-14">
              <DialogTitle>Quick view</DialogTitle>
              <DialogDescription className="sr-only">{item.name}</DialogDescription>
            </div>
            <div className="grid min-h-0 flex-1 overflow-auto lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="relative shrink-0 bg-secondary lg:min-h-[320px]">
                <div className="relative mx-auto aspect-square w-full max-w-[28rem] lg:max-w-none lg:aspect-auto lg:h-full">
                  <div className="absolute inset-0">
                    <ProductPhoto item={item} priority fit="contain" />
                  </div>
                </div>
              </div>
              <div className="grid content-start gap-3 p-5">
                {categoryName(item.category) ? (
                  <p className="text-sm text-muted-foreground">{categoryName(item.category)}</p>
                ) : null}
                <h2>{item.name}</h2>
                <Link
                  href={`/vendors/${item.vendorSlug}#menu`}
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary hover:underline"
                >
                  <StallEmblem src={item.logoUrl} name={item.vendorName} kind="vendor" size="xs" tone="paper" />
                  <span>{item.vendorName}</span>
                </Link>
                {item.containsAlcohol ? (
                  <p className="text-base font-medium text-stamp">Pay and show ID at the stall. No online price.</p>
                ) : sticker?.kind === "market" ? (
                  <div>
                    <p className="type-nums text-xl text-stamp">Market price</p>
                    <p className="text-sm text-muted-foreground">The vendor sets the price at the stall.</p>
                  </div>
                ) : sticker ? (
                  <p className="type-nums text-3xl leading-none">{sticker.text}</p>
                ) : null}
                {item.description ? <p>{item.description}</p> : null}
                {item.dietary.length ? (
                  <div>
                    <ul className="flex flex-wrap gap-1.5">
                      {dietTags(item.dietary).map((tag) => (
                        <li key={tag} className="stall-chip-sm relative bg-border px-2 py-0.5 text-sm">
                          <ChipFace fillClass="bg-background">{tag}</ChipFace>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Listed by the vendor. Confirm allergies before buying.
                    </p>
                  </div>
                ) : null}
                <div>
                  <h3>Where to find it</h3>
                  <ul className="mt-2 grid gap-2">
                    {item.markets.length ? (
                      item.markets.map((market) => (
                        <li key={market.slug} className="border-t border-border pt-2 first:border-t-0 first:pt-0">
                          <Link href={`/markets/${market.slug}`} prefetch={false} className="font-medium hover:text-primary hover:underline">
                            {market.name}
                          </Link>
                          <p className="text-sm text-muted-foreground">
                            {[market.stall ? `Stall ${market.stall}` : "", marketWhen(market.days, query, now).dateLabel].filter(Boolean).join(" · ")}
                          </p>
                        </li>
                      ))
                    ) : (
                      <li>
                        <p className="font-medium">Market details in the vendor menu</p>
                        <p className="text-sm text-muted-foreground">Check market dates</p>
                      </li>
                    )}
                  </ul>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {item.saleOffer ? (
                    <SaleOfferLink href={item.saleOffer.href} label={item.saleOffer.label} />
                  ) : (
                    <Link
                      href={`/vendors/${item.vendorSlug}#menu`}
                      prefetch={false}
                      className={shopPrimaryButtonClass}
                    >
                      <span>See stall</span>
                      <CaretRightMark size="chip" />
                    </Link>
                  )}
                  <SaveChip item={item} saved={saved} onSave={onSave} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {item.saleOffer
                    ? `${item.saleOffer.label} for collection at the stall.`
                    : `Online Pickup is not switched on for this vendor yet. Buy at the stall${when.stall ? ` (Stall ${when.stall})` : ""}.`}
                </p>
                {guide ? (
                  <Link href={guide} prefetch={false} className="inline-flex items-center gap-1 border-b border-current text-sm font-medium text-board hover:text-primary">
                    Open the product guide
                    <CaretRightMark size="chip" />
                  </Link>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <DialogTitle className="sr-only">Quick view</DialogTitle>
        )}
      </DialogContent>
    </Dialog>
  );
}
