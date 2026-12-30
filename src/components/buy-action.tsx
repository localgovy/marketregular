"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SaleOfferLink } from "@/components/sale-offer-link";
import { useCartOptional } from "@/components/cart/cart-provider";
import { useOffer } from "@/components/offer-store";
import { itemFromBuyHref, vendorPageFromBuyHref } from "@/lib/buy-href";
import { lineKey } from "@/lib/cart";
import { buyLabel, buyState } from "@/lib/buy-state";
import { noteBuyEvent } from "@/lib/buy-events";
import { cn } from "@/lib/utils";
import { quickViewHistory, quickViewUrl } from "@/lib/quick-view";

const PRIMARY_CLASS =
  "stall-chip inline-flex h-11 items-center justify-center gap-1.5 bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-board lg:h-10";

export function openQuickView(itemId: string, marketSlug?: string, replaceKey?: string) {
  window.dispatchEvent(new Event("mr-close-header-search"));
  const href = quickViewUrl(window.location.href, itemId);
  if (quickViewHistory(true) === "push") window.history.pushState({ mrQuickView: true }, "", href);
  else window.history.replaceState(null, "", href);
  window.dispatchEvent(new CustomEvent("mr-quick-view", {
    detail: { itemId, marketSlug, replaceKey, opener: document.activeElement },
  }));
}

export function BuyAction({
  offer,
  href,
  label,
  name,
  marketSlug,
  className,
  fullWidth = false,
  onChoose,
}: {
  offer?: { href: string; label: "Buy" | "Reserve" };
  href?: string;
  label?: "Buy" | "Reserve";
  name?: string;
  marketSlug?: string;
  className?: string;
  fullWidth?: boolean;
  onChoose?: () => void;
}) {
  const sale = offer ?? (href && label ? { href, label } : null);
  const parsed = sale ? itemFromBuyHref(sale.href) : null;
  const live = useOffer(parsed?.itemId ?? null, marketSlug);
  const cart = useCartOptional();
  const [mounted, setMounted] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const itemName = name ?? live.offer?.name ?? "item";
  const width = fullWidth ? "w-full" : "";
  const state = buyState({
    mounted,
    offerState: live.state,
    offer: live.offer,
    lines: cart?.cart.lines ?? [],
    marketSlug,
  });

  if (mounted && live.state === "loading") {
    return <p className={cn("text-sm text-muted-foreground", width)}>Checking this item…</p>;
  }
  if (state.kind === "missing") {
    const vendorHref = live.offer
      ? `/vendors/${live.offer.vendorSlug}`
      : sale?.href
        ? vendorPageFromBuyHref(sale.href)
        : "/products";
    return (
      <Link href={vendorHref} className={cn("inline-flex min-h-11 items-center justify-center text-sm font-medium text-primary hover:underline", width)}>
        See vendor
      </Link>
    );
  }
  if (state.kind === "paused") {
    return <p className={cn("text-sm text-muted-foreground", width)}>Online orders are paused.</p>;
  }
  if (!sale || state.kind === "link" || !live.offer || !cart) {
    return sale ? <SaleOfferLink href={sale.href} label={sale.label} className={cn("inline-flex min-h-11 items-center justify-center", width, className)} /> : null;
  }
  if (state.kind === "stepper") {
    const current = state.line;
    return (
      <div className={cn("inline-flex h-11 items-center justify-center gap-1", width)}>
        <button
          type="button"
          className="inline-flex size-11 items-center justify-center"
          aria-label={`Remove one ${itemName}`}
          onClick={() => {
            if (current.quantity <= 1) cart.remove(lineKey(current));
            else cart.setQuantity(lineKey(current), current.quantity - 1);
          }}
        >
          −
        </button>
        <span className="type-nums min-w-6 text-center">{current.quantity}</span>
        <button
          type="button"
          className="inline-flex size-11 items-center justify-center"
          aria-label={`Add one ${itemName}`}
          onClick={() => cart.setQuantity(lineKey(current), current.quantity + 1)}
        >
          +
        </button>
      </div>
    );
  }

  const option = live.offer.options[state.kind === "add" ? state.optionIndex : 0]!;
  const line = {
    itemId: live.offer.itemId,
    vendorSlug: live.offer.vendorSlug,
    vendorName: live.offer.vendorName,
    marketSlug: option.marketSlug,
    marketName: option.marketName,
    date: option.date,
    kind: option.kind,
    quantity: 1,
    name: live.offer.name,
    priceCents: live.offer.priceCents,
    reserve: live.offer.reserve,
    startsAt: option.startsAt,
    endsAt: option.endsAt,
    orderBy: option.orderBy,
  };
  return (
    <div className="grid gap-1">
      <button
        type="button"
        className={cn(PRIMARY_CLASS, width, className)}
        aria-label={buyLabel(state, itemName, live.offer.reserve)}
        onClick={() => {
          if (state.kind === "choose") {
            onChoose?.();
            openQuickView(live.offer!.itemId, marketSlug);
            return;
          }
          const result = cart.add(line);
          if (result !== "added") {
            setReason(
              result === "invalid"
                ? "That item could not be added."
                : result === "max_quantity"
                  ? "That item is already at the limit."
                  : result === "too_many_items"
                    ? "The cart is full."
                    : "The cart already has too many vendors.",
            );
            return;
          }
          setReason(null);
          noteBuyEvent("item_added");
        }}
      >
        {live.offer.reserve ? "Reserve" : "Add"}
      </button>
      {reason ? <p className="text-sm text-destructive" role="alert">{reason}</p> : null}
    </div>
  );
}
