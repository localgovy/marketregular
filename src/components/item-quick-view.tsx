"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart/cart-provider";
import { cachedOffer, offersArePreview } from "@/components/offer-store";
import { ProductSaveButton } from "@/components/save-button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { formatPrice } from "@/lib/format";
import { noteBuyEvent } from "@/lib/buy-events";
import type { LiveOffer, OfferOption } from "@/lib/offer-types";
import { pickupChoiceLabel } from "@/lib/pickup-label";
import { productFromInput } from "@/lib/product-saves";
import { formatTorontoStamp } from "@/lib/selling";
import { MenuItemPhoto } from "@/components/menu-item-photo";
import { quickViewAction, quickViewReplaceQuantity } from "@/lib/quick-view";

type Detail = {
  description: string | null;
  dietary: string[];
  terms: string | null;
  addresses: Record<string, string | null>;
  more: Array<{ itemId: string; name: string; imageUrl: string | null }>;
};

function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 640px)");
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return wide;
}

export function ItemQuickViewBody({
  offer,
  detail,
  marketSlug,
  quantity,
  setQuantity,
  choice,
  setChoice,
  opener,
}: {
  offer: LiveOffer;
  detail: Detail | null;
  marketSlug?: string;
  opener?: HTMLElement | null;
  quantity: number;
  setQuantity: (value: number) => void;
  choice: OfferOption | null;
  setChoice: (option: OfferOption) => void;
}) {
  const grouped = useMemo(() => {
    const markets = new Map<string, OfferOption[]>();
    const ordered = [...offer.options].sort((a, b) => {
      if (marketSlug && a.marketSlug === marketSlug && b.marketSlug !== marketSlug) return -1;
      if (marketSlug && b.marketSlug === marketSlug && a.marketSlug !== marketSlug) return 1;
      return a.startsAt.localeCompare(b.startsAt);
    });
    for (const option of ordered) {
      const list = markets.get(option.marketSlug) ?? [];
      list.push(option);
      markets.set(option.marketSlug, list);
    }
    return [...markets.entries()];
  }, [offer.options, marketSlug]);

  return (
    <div className="grid gap-4">
      {offer.imageUrl ? <MenuItemPhoto url={offer.imageUrl} menuId={offer.itemId} /> : null}
      <div>
        <h2>{offer.name}</h2>
        <Link href={`/vendors/${offer.vendorSlug}`} className="text-sm font-medium text-primary hover:underline">
          {offer.vendorName}
        </Link>
      </div>
      <p className="text-base">{offer.reserve ? "Pay at the vendor" : formatPrice(offer.priceCents)}</p>
      {detail?.description ? <p className="text-base">{detail.description}</p> : null}
      {detail?.dietary?.length ? (
        <div>
          <p className="text-base">{detail.dietary.join(", ")}</p>
          <p className="text-sm text-muted-foreground">Listed by the vendor. Confirm allergies before buying.</p>
        </div>
      ) : null}
      <fieldset className="grid gap-3">
        <legend className="text-base font-medium">Pickup</legend>
        {grouped.map(([slug, options]) => (
          <div key={slug} className="grid gap-2">
            <p className="text-sm font-medium">{options[0]?.marketName}</p>
            {options.map((option) => (
              <label key={option.key} className="flex min-h-11 items-center gap-2 text-base">
                <input
                  type="radio"
                  name={`pickup-${offer.itemId}`}
                  checked={choice?.key === option.key}
                  onChange={() => setChoice(option)}
                />
                <span>{pickupChoiceLabel(option)}</span>
              </label>
            ))}
            {detail?.addresses[slug] ? <p className="text-sm text-muted-foreground">{detail.addresses[slug]}</p> : null}
          </div>
        ))}
      </fieldset>
      <div className="grid gap-1 text-sm">
        Quantity
        <div className="inline-flex h-11 items-center gap-1">
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center"
            aria-label={`Remove one ${offer.name}`}
            onClick={() => setQuantity(Math.max(1, quantity - 1))}
          >
            −
          </button>
          <span className="type-nums min-w-6 text-center">{quantity}</span>
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center"
            aria-label={`Add one ${offer.name}`}
            onClick={() => setQuantity(Math.min(20, quantity + 1))}
          >
            +
          </button>
        </div>
      </div>
      {choice ? <p className="text-sm text-muted-foreground">Order by {formatTorontoStamp(choice.orderBy)}</p> : null}
      {(() => {
        const saved = productFromInput({
          vendorSlug: offer.vendorSlug,
          vendorName: offer.vendorName,
          ratingAvg: null,
          reviewCount: 0,
          items: [{ name: offer.name, priceCents: offer.priceCents, href: `/vendors/${offer.vendorSlug}/buy/${offer.itemId}` }],
          markets: [],
        });
        return saved ? <ProductSaveButton product={saved} /> : null;
      })()}
      {detail?.more?.length ? (
        <div>
          <h3>More from this vendor</h3>
          <ul className="mt-2 grid gap-2">
            {detail.more.map((item) => (
              <li key={item.itemId}>
                <button
                  type="button"
                  className="min-h-11 text-left text-base font-medium text-primary hover:underline"
                  onClick={() => window.dispatchEvent(new CustomEvent("mr-quick-view", { detail: { itemId: item.itemId, marketSlug, opener: opener ?? document.activeElement } }))}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function ItemQuickView({
  request,
  onClose,
}: {
  request: { itemId: string; marketSlug?: string; replaceKey?: string; opener?: HTMLElement | null };
  onClose: () => void;
}) {
  const cart = useCart();
  const wide = useWide();
  const itemId = request.itemId;
  const marketSlug = request.marketSlug;
  const [offer, setOffer] = useState<LiveOffer | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [choice, setChoice] = useState<OfferOption | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!itemId) return;
    cart.setOpen(false);
    let cancelled = false;
    if (offersArePreview()) {
      const next = cachedOffer(itemId, marketSlug);
      queueMicrotask(() => {
        if (cancelled) return;
        setOffer(next);
        const replacing = request.replaceKey ? cart.cart.lines.find((line) => `${line.itemId}|${line.vendorSlug}|${line.marketSlug}|${line.date}|${line.kind}` === request.replaceKey) : null;
        const preferred = next?.options.find((option) => replacing && option.marketSlug === replacing.marketSlug && option.date === replacing.date && option.kind === replacing.kind)
          ?? next?.options.find((option) => marketSlug && option.marketSlug === marketSlug)
          ?? next?.options[0]
          ?? null;
        setChoice(preferred);
        setQuantity(quickViewReplaceQuantity(request.replaceKey, cart.cart.lines));
        if (!next) setError("This item is no longer available.");
      });
      return () => {
        cancelled = true;
      };
    }
    void fetch(`/api/offers?ids=${itemId}&detail=1${marketSlug ? `&market=${marketSlug}` : ""}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return response.json() as Promise<{ offers?: Record<string, LiveOffer>; detail?: Detail }>;
      })
      .then((body) => {
        if (cancelled) return;
        const next = body.offers?.[itemId] ?? null;
        setOffer(next);
        setDetail(body.detail ?? null);
        const inCart = cart.cart.lines.find((line) => line.itemId === itemId);
        const preferred = next?.options.find((option) => inCart && option.marketSlug === inCart.marketSlug && option.date === inCart.date && option.kind === inCart.kind)
          ?? next?.options.find((option) => marketSlug && option.marketSlug === marketSlug)
          ?? next?.options[0]
          ?? null;
        setChoice(preferred);
        setQuantity(quickViewReplaceQuantity(request.replaceKey, cart.cart.lines));
        if (!next) setError("This item is no longer available.");
      })
      .catch(() => {
        if (!cancelled) setError("We could not check availability.");
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, marketSlug, request.replaceKey]);

  function close() {
    onClose();
  }

  const open = Boolean(itemId);
  const total = offer && !offer.reserve && offer.priceCents != null ? offer.priceCents * quantity : null;
  const actionKind = quickViewAction(offer);
  const action = actionKind === "none" ? null : actionKind === "unavailable" ? (
    <p className="text-base">This item is no longer available.</p>
  ) : (
    <button
      type="button"
      className="stall-chip flex h-12 w-full items-center justify-center bg-primary text-sm font-medium text-primary-foreground"
      disabled={!offer || !choice}
      onClick={() => {
        if (!offer || !choice) return;
        const nextLine = {
          itemId: offer.itemId,
          vendorSlug: offer.vendorSlug,
          vendorName: offer.vendorName,
          marketSlug: choice.marketSlug,
          marketName: choice.marketName,
          date: choice.date,
          kind: choice.kind,
          quantity,
          name: offer.name,
          priceCents: offer.priceCents,
          reserve: offer.reserve,
          startsAt: choice.startsAt,
          endsAt: choice.endsAt,
          orderBy: choice.orderBy,
        };
        if (request.replaceKey) {
          const replaced = cart.replaceLine(request.replaceKey, nextLine);
          if (replaced !== "added") {
            setError(replaced === "limit" ? "That item is already at the limit." : "That item could not be added.");
            return;
          }
          noteBuyEvent("item_added");
          close();
          return;
        }
        const result = cart.add({
          itemId: offer.itemId,
          vendorSlug: offer.vendorSlug,
          vendorName: offer.vendorName,
          marketSlug: choice.marketSlug,
          marketName: choice.marketName,
          date: choice.date,
          kind: choice.kind,
          quantity,
          name: offer.name,
          priceCents: offer.priceCents,
          reserve: offer.reserve,
          startsAt: choice.startsAt,
          endsAt: choice.endsAt,
          orderBy: choice.orderBy,
        });
        if (result !== "added") {
          setError(result === "invalid" ? "That item could not be added." : result === "max_quantity" ? "That item is already at the limit." : "The cart cannot take that item.");
          return;
        }
        noteBuyEvent("item_added");
        close();
      }}
    >
      {offer?.reserve ? "Reserve" : `Add to cart${total != null ? ` · ${formatPrice(total)}` : ""}`}
    </button>
  );

  const body = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {offer ? (
          <ItemQuickViewBody
            offer={offer}
            detail={detail}
            marketSlug={marketSlug}
            quantity={quantity}
            setQuantity={setQuantity}
            choice={choice}
            setChoice={setChoice}
            opener={request.opener}
          />
        ) : (
          <p className="text-base text-muted-foreground">{error ? "This item could not be opened." : "Checking this item…"}</p>
        )}
      </div>
      <div className="border-t border-border p-4">{action}</div>
    </div>
  );

  if (wide) {
    return (
      <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent className="flex max-h-[92vh] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogTitle className="sr-only">{offer?.name ?? "Item"}</DialogTitle>
          <DialogDescription className="sr-only">Choose pickup and add this item to the cart.</DialogDescription>
          {body}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <SheetContent side="bottom" className="flex max-h-[92vh] flex-col gap-0 p-0">
        <SheetTitle className="sr-only">{offer?.name ?? "Item"}</SheetTitle>
        {body}
      </SheetContent>
    </Sheet>
  );
}
