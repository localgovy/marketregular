"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  BasketMark,
  BookmarkMark,
  CaretRightMark,
  WeekMark,
} from "@/components/marks";
import { StallEmblem } from "@/components/stall-emblem";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  categoryOf,
  dietLabel,
  listingWhen,
  marketVisits,
  orderConfirmation,
  orderLabel,
  orderMode,
  pickupDateLabel,
  pickupWhen,
  priceSticker,
  vendorOf,
  type PreviewProduct,
  type ProductsPreviewQuery,
  type SampleMode,
  guideForProduct,
  previewButtonClass,
  previewChipBodyClass,
  previewChipFillClass,
  previewPrimaryButtonClass,
} from "@/app/preview/_lib/products-preview";
import { cn } from "@/lib/utils";

export function ChipFace({ children, fillClass }: { children: ReactNode; fillClass?: string }) {
  return (
    <>
      <span aria-hidden className={cn(previewChipFillClass, fillClass)} />
      <span className={previewChipBodyClass}>{children}</span>
    </>
  );
}

function PriceSticker({ item }: { item: PreviewProduct }) {
  const sticker = priceSticker(item);
  if (!sticker) return null;
  return (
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
  );
}

function VendorPlate({ item }: { item: PreviewProduct }) {
  const vendor = vendorOf(item);
  const category = categoryOf(item);
  return (
    <span className="flex h-full flex-col items-center justify-center gap-2 bg-[repeating-linear-gradient(135deg,#efe9dc_0_10px,#e9e2d3_10px_20px)] px-4 text-center">
      <StallEmblem src={vendor.logo} name={vendor.name} kind="vendor" size="lg" tone="paper" />
      <span className="text-base font-medium text-board">{vendor.name}</span>
      <span className="text-sm text-muted-foreground">
        No photo yet{category ? ` · ${category.name}` : ""}
      </span>
    </span>
  );
}

function ProductPhoto({
  item,
  className,
  priority = false,
  fit = "cover",
}: {
  item: PreviewProduct;
  className?: string;
  priority?: boolean;
  fit?: "cover" | "contain";
}) {
  const [failed, setFailed] = useState(false);
  if (!item.photo || failed) {
    return (
      <span className={cn("block size-full", className)}>
        <VendorPlate item={item} />
      </span>
    );
  }
  const contain = fit === "contain" || item.alcohol;
  return (
    <img
      src={item.photo}
      alt=""
      width={480}
      height={480}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={cn(
        "size-full",
        contain ? "bg-white object-contain p-2" : "object-cover",
        className,
      )}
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
  item: PreviewProduct;
  saved: boolean;
  onSave: (item: PreviewProduct) => void;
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

function DateChip({
  item,
  query,
  mode,
  preferWeekend,
}: {
  item: PreviewProduct;
  query: ProductsPreviewQuery;
  mode: SampleMode | null;
  preferWeekend: boolean;
}) {
  const when = listingWhen(item, query, preferWeekend || Boolean(mode));
  const pickup = mode ? pickupDateLabel(item, query) : "";
  const dated = mode ? Boolean(pickupWhen(item, query)) : false;
  const label = mode === "reserve" ? pickup : mode ? (dated ? `Pickup ${pickup}` : pickup) : when.dateLabel;
  return (
    <span
      className={cn(
        "stall-chip-sm inline-flex w-max max-w-full items-center gap-1 px-2 py-0.5 text-sm font-medium",
        mode && mode !== "reserve" && "bg-board text-chalk",
        mode === "reserve" && "bg-[#f1dad4] text-stamp",
        !mode && when.unknown && "bg-secondary text-muted-foreground",
        !mode && !when.unknown && "bg-[#e5eee9] text-board",
      )}
    >
      <WeekMark size="chip" />
      <span>{label}</span>
    </span>
  );
}

export function ProductCard({
  item,
  query,
  ordering,
  preferWeekend = false,
  saved,
  resultIndex,
  priority = false,
  className,
  onQuick,
  onSave,
  onOrder,
}: {
  item: PreviewProduct;
  query: ProductsPreviewQuery;
  ordering: boolean;
  preferWeekend?: boolean;
  saved: boolean;
  resultIndex?: number;
  priority?: boolean;
  className?: string;
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  const vendor = vendorOf(item);
  const when = listingWhen(item, query, preferWeekend);
  const mode = orderMode(item, ordering);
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
        <PriceSticker item={item} />
        {mode ? (
          <span className="pointer-events-none absolute top-2 left-2 border border-stamp bg-chalk px-1.5 py-0.5 text-sm font-medium text-stamp">
            Sample state
          </span>
        ) : null}
        <SaveChip item={item} saved={saved} onSave={onSave} className="absolute top-2 right-2 z-10" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3>
          <button
            type="button"
            className="text-left text-foreground hover:underline"
            onClick={() => onQuick(item)}
          >
            {item.name}
          </button>
        </h3>
        <Link
          href={`/vendors/${vendor.id}#menu`}
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary hover:underline"
        >
          <StallEmblem src={vendor.logo} name={vendor.name} kind="vendor" size="xs" tone="paper" />
          <span className="min-w-0">{vendor.name}</span>
        </Link>
        {when.marketId ? (
          <p className="text-sm text-muted-foreground">
            <Link href={`/markets/${when.marketId}`} prefetch={false} className="hover:text-primary hover:underline">
              {marketLine}
            </Link>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{marketLine}</p>
        )}
        <DateChip item={item} query={query} mode={mode} preferWeekend={preferWeekend} />
        <div className="mt-auto grid gap-1.5 pt-1">
          {mode === "reserve" ? (
            <p className="text-sm font-medium text-stamp">Pay and show ID at the stall.</p>
          ) : item.alcohol ? (
            <p className="text-sm text-muted-foreground">Alcohol listing. Sold at the stall.</p>
          ) : null}
          {mode ? (
            <button
              type="button"
              className={cn(previewPrimaryButtonClass, "w-full", mode === "reserve" && "bg-stamp hover:bg-board")}
              onClick={() => onOrder(item)}
            >
              {mode === "add" ? <BasketMark size="chip" /> : null}
              <span>{orderLabel(mode)}</span>
            </button>
          ) : (
            <Link
              href={`/vendors/${vendor.id}#menu`}
              prefetch={false}
              aria-label={`See stall at ${vendor.name} for ${item.name}`}
              className={cn(previewButtonClass, "w-full")}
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
  ordering,
  preferWeekend = false,
  savedIds,
  startIndex = 0,
  eagerCount = 4,
  columns,
  onQuick,
  onSave,
  onOrder,
}: {
  items: PreviewProduct[];
  query: ProductsPreviewQuery;
  ordering: boolean;
  preferWeekend?: boolean;
  savedIds: ReadonlySet<string>;
  startIndex?: number;
  eagerCount?: number;
  columns: "four" | "results";
  onQuick: (item: PreviewProduct) => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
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
          ordering={ordering}
          preferWeekend={preferWeekend}
          saved={savedIds.has(item.id)}
          resultIndex={startIndex + index}
          priority={startIndex + index < eagerCount}
          onQuick={onQuick}
          onSave={onSave}
          onOrder={onOrder}
        />
      ))}
    </ul>
  );
}

export function QuickView({
  item,
  query,
  ordering,
  saved,
  signedIn,
  feedback,
  onClose,
  onSave,
  onOrder,
}: {
  item: PreviewProduct | null;
  query: ProductsPreviewQuery;
  ordering: boolean;
  saved: boolean;
  signedIn: boolean;
  feedback: string;
  onClose: () => void;
  onSave: (item: PreviewProduct) => void;
  onOrder: (item: PreviewProduct) => void;
}) {
  const vendor = item ? vendorOf(item) : null;
  const category = item ? categoryOf(item) : null;
  const mode = item ? orderMode(item, ordering) : null;
  const when = item ? listingWhen(item, query, true) : null;
  const guide = item ? guideForProduct(item) : null;
  const sticker = item ? priceSticker(item) : null;
  const visits = item ? marketVisits(item) : [];
  const pickup = item && mode && mode !== "reserve" ? pickupWhen(item, query) : "";
  const pickupLabel = item && mode && mode !== "reserve" ? pickupDateLabel(item, query) : "";

  return (
    <Dialog open={item != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="top-0 left-0 flex h-dvh max-h-none w-full max-w-none translate-none flex-col gap-0 overflow-hidden rounded-none bg-card p-0 text-base text-card-foreground ring-1 ring-border max-lg:[&_[data-slot=dialog-close]]:top-1 max-lg:[&_[data-slot=dialog-close]]:right-1 max-lg:[&_[data-slot=dialog-close]]:size-11 sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[92vh] sm:w-[min(920px,calc(100%-2rem))] sm:max-w-[920px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sm"
      >
        {item && vendor && when ? (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 pr-14">
              <DialogTitle>Quick view</DialogTitle>
              <DialogDescription className="sr-only">{item.name}</DialogDescription>
            </div>
            <div className="grid min-h-0 flex-1 overflow-auto lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="relative shrink-0 bg-secondary lg:min-h-[320px]">
                <div className="relative mx-auto aspect-square w-full max-w-[28rem] lg:max-w-none lg:aspect-auto lg:h-full">
                  <ProductPhoto item={item} priority fit="contain" className="absolute inset-0 lg:max-h-[560px]" />
                </div>
              </div>
              <div className="grid content-start gap-3 p-5">
                {category ? <p className="text-sm text-muted-foreground">{category.name}</p> : null}
                <h2>{item.name}</h2>
                <Link
                  href={`/vendors/${vendor.id}#menu`}
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary hover:underline"
                >
                  <StallEmblem src={vendor.logo} name={vendor.name} kind="vendor" size="xs" tone="paper" />
                  <span>{vendor.name}</span>
                </Link>
                {item.alcohol ? (
                  <p className="text-base font-medium text-stamp">Pay and show ID at the stall. No online price.</p>
                ) : sticker?.kind === "market" ? (
                  <div>
                    <p className="type-nums text-xl text-stamp">Market price</p>
                    <p className="text-sm text-muted-foreground">The vendor sets the price at the stall.</p>
                  </div>
                ) : sticker ? (
                  <p className="type-nums text-3xl leading-none">{sticker.text}</p>
                ) : null}
                {item.desc ? <p>{item.desc}</p> : null}
                {item.tags.length ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {item.tags.map((tag) => (
                      <li key={tag} className="stall-chip-sm relative bg-border px-2 py-0.5 text-sm">
                        <ChipFace fillClass="bg-background">{dietLabel(tag)}</ChipFace>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div>
                  <h3>Where to find it</h3>
                  <ul className="mt-2 grid gap-2">
                    {visits.map((visit) => (
                      <li key={`${visit.id}-${visit.line}`} className="border-t border-border pt-2 first:border-t-0 first:pt-0">
                        {visit.href ? (
                          <Link href={visit.href} prefetch={false} className="font-medium hover:text-primary hover:underline">
                            {visit.name}
                          </Link>
                        ) : (
                          <p className="font-medium">{visit.name}</p>
                        )}
                        <p className="text-sm text-muted-foreground">{visit.line}</p>
                        {visit.hours ? <p className="type-nums text-sm text-muted-foreground">{visit.hours}</p> : null}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {mode ? (
                    <button
                      type="button"
                      className={cn(previewPrimaryButtonClass, mode === "reserve" && "bg-stamp hover:bg-board")}
                      onClick={() => onOrder(item)}
                    >
                      {mode === "add" ? <BasketMark size="chip" /> : null}
                      <span>{orderLabel(mode)}</span>
                    </button>
                  ) : (
                    <Link
                      href={`/vendors/${vendor.id}#menu`}
                      prefetch={false}
                      aria-label={`See stall at ${vendor.name} for ${item.name}`}
                      className={previewPrimaryButtonClass}
                    >
                      <span>See stall</span>
                      <CaretRightMark size="chip" />
                    </Link>
                  )}
                  <SaveChip item={item} saved={saved} onSave={onSave} />
                </div>
                {mode ? (
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">Sample state. </span>
                    {mode === "reserve"
                      ? "Reserve online, then pay and show ID at the stall."
                      : pickup
                        ? `Pickup ${pickup} at ${when.marketName}.`
                        : `${pickupLabel} at ${when.marketName}.`}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Online Pickup is not switched on for this vendor yet. Buy at the stall
                    {when.stall ? ` (Stall ${when.stall})` : ""}.
                  </p>
                )}
                {mode ? (
                  <p className="text-sm text-muted-foreground">
                    {signedIn
                      ? "Signed in as a sample shopper."
                      : "You will be asked to sign in before checkout so your order is saved."}
                  </p>
                ) : null}
                {feedback ? <p className="text-sm font-medium text-board">{feedback}</p> : null}
                <p className="sr-only" role="status">
                  {feedback}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                  <Link
                    href={`/vendors/${vendor.id}#menu`}
                    prefetch={false}
                    className="inline-flex items-center gap-1 border-b border-current font-medium text-board hover:text-primary"
                  >
                    All of {vendor.name}&apos;s items
                    <CaretRightMark size="chip" />
                  </Link>
                  {guide ? (
                    <Link
                      href={`/find/${guide.id}-toronto`}
                      prefetch={false}
                      className="inline-flex items-center gap-1 border-b border-current font-medium text-board hover:text-primary"
                    >
                      Toronto {guide.label.toLowerCase()} guide
                      <CaretRightMark size="chip" />
                    </Link>
                  ) : null}
                </div>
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

export function SampleSignIn({
  item,
  onClose,
  onContinue,
}: {
  item: PreviewProduct | null;
  onClose: () => void;
  onContinue: (item: PreviewProduct) => void;
}) {
  const vendor = item ? vendorOf(item) : null;
  return (
    <Dialog open={item != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="gap-0 rounded-sm bg-card p-0 text-base text-card-foreground ring-1 ring-border max-lg:[&_[data-slot=dialog-close]]:top-1 max-lg:[&_[data-slot=dialog-close]]:right-1 max-lg:[&_[data-slot=dialog-close]]:size-11 sm:max-w-md">
        <div className="border-b border-border px-4 py-3 pr-14">
          <DialogTitle>Sign in to check out</DialogTitle>
          <DialogDescription className="sr-only">Sample sign-in. No account is created.</DialogDescription>
        </div>
        {item && vendor ? (
          <div className="grid gap-3 p-4">
            <p>
              Sign in so your order is saved, and the vendor knows who to look for at the stall. This is a
              sample screen. No account is created.
            </p>
            <p className="text-sm text-muted-foreground">
              {item.name} · {vendor.name}
            </p>
            <div className="flex gap-2">
              <button type="button" className={cn(previewButtonClass, "flex-1")} onClick={onClose}>
                <ChipFace>Not now</ChipFace>
              </button>
              <button
                type="button"
                className={cn(previewPrimaryButtonClass, "flex-1")}
                onClick={() => onContinue(item)}
              >
                Continue
              </button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function orderNotice(item: PreviewProduct, query: ProductsPreviewQuery) {
  return orderConfirmation(item, query);
}
