"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/cart/cart-provider";
import { refreshOffers } from "@/components/offer-store";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { acceptNewPrice, groupCart, lineKey, mergeLiveOffers } from "@/lib/cart";
import { formatPrice } from "@/lib/format";
import { noteBuyEvent } from "@/lib/buy-events";
import { pickupChoiceLabel } from "@/lib/pickup-label";
import type { LiveOffer } from "@/lib/offer-types";
import { openQuickView } from "@/components/buy-action";
import { acceptCartCheck, cartDrawerCheckKey, cartDrawerOrdering, cartDrawerShownOrdering } from "@/lib/cart-check";

export function CartBar() {
  const cart = useCart();
  const path = usePathname() ?? "";
  const hide = !cart.count || cart.open || path.startsWith("/checkout") || path.startsWith("/orders");
  useEffect(() => {
    document.body.classList.toggle("cart-bar-visible", !hide);
    return () => document.body.classList.remove("cart-bar-visible");
  }, [hide]);
  if (hide) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <button
        type="button"
        onClick={() => {
          cart.setOpen(true);
          noteBuyEvent("cart_opened");
        }}
        className="stall-chip flex h-12 w-full items-center justify-center bg-primary text-sm font-medium text-primary-foreground"
      >
        View cart · <span className="type-nums">{cart.count}</span>
      </button>
    </div>
  );
}

export function AddedNotice() {
  const cart = useCart();
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!cart.notice || paused) return;
    const timer = window.setTimeout(() => cart.clearNotice(), 6000);
    return () => window.clearTimeout(timer);
  }, [cart, paused]);
  if (!cart.notice) return null;
  return (
    <div
      className="fixed inset-x-4 bottom-20 z-40 mx-auto max-w-md bg-card p-4 ring-1 ring-border lg:bottom-6"
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <p className="text-base font-medium">Added {cart.notice.line.name}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 text-sm font-medium text-primary" onClick={() => cart.setOpen(true)}>
          View cart
        </button>
        <button type="button" className="min-h-11 text-sm font-medium" onClick={() => cart.clearNotice()}>
          Keep looking
        </button>
      </div>
    </div>
  );
}

export function CartDrawer() {
  const cart = useCart();
  const groups = groupCart(cart.cart);
  const vendors = new Set(groups.map((group) => group.vendorSlug)).size;
  const [checkError, setCheckError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<"checking" | "open" | "paused" | "error">("checking");
  const [readyKey, setReadyKey] = useState("");
  const [seenOpen, setSeenOpen] = useState(cart.open);
  const [openGeneration, setOpenGeneration] = useState(cart.open ? 1 : 0);
  const checkTicket = useRef(0);
  const blocked = cart.cart.lines.some((line) => line.unavailable || line.needsNewDate || line.newPriceCents != null);

  const lineKeyText = cart.cart.lines.map((line) => `${line.itemId}:${line.quantity}`).join("|");
  if (cart.open !== seenOpen) {
    setSeenOpen(cart.open);
    if (cart.open) setOpenGeneration((value) => value + 1);
    else setReadyKey("");
  }
  const checkKey = cartDrawerCheckKey(cart.open, openGeneration, lineKeyText);
  const shownOrdering = cartDrawerShownOrdering(checkKey, readyKey, cart.cart.lines.length, ordering);

  useEffect(() => {
    if (!cart.open || !cart.cart.lines.length) return;
    const ids = [...new Set(cart.cart.lines.map((line) => line.itemId))];
    let cancelled = false;
    const ticket = ++checkTicket.current;
    const key = checkKey;
    queueMicrotask(() => {
      if (!cancelled) setOrdering("checking");
    });
    void refreshOffers(ids)
      .then((body) => {
        if (!acceptCartCheck(ticket, checkTicket.current, cancelled)) return;
        if (!body.ok) {
          setOrdering("error");
          setReadyKey(key);
          setCheckError("We could not check availability. Your cart is unchanged.");
          return;
        }
        const offers = new Map<string, LiveOffer | null>();
        for (const id of ids) offers.set(id, body.offers[id] ?? null);
        cart.update((state) => mergeLiveOffers(state, offers));
        setOrdering(cartDrawerOrdering(body));
        setReadyKey(key);
        setCheckError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setOrdering("error");
          setReadyKey(key);
          setCheckError("We could not check availability. Your cart is unchanged.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [cart.open, lineKeyText, checkKey]);

  return (
    <Sheet open={cart.open} onOpenChange={cart.setOpen}>
      <SheetContent side="right" className="flex w-full max-w-[492px] flex-col gap-0 p-0 sm:max-w-[492px]">
        <SheetHeader className="border-b border-border">
          <SheetTitle>Cart</SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
          {checkError ? <p className="mb-4 text-sm" role="alert">{checkError}</p> : null}
          {groups.length ? (
            <ul className="grid gap-5">
              {groups.map((group) => (
                <li key={group.key}>
                  <p className="text-base font-medium">{group.vendorName}</p>
                  <p className="text-sm text-muted-foreground">
                    {group.marketName} · {pickupChoiceLabel({ date: group.date, kind: group.kind, startsAt: group.lines[0]!.startsAt, endsAt: group.lines[0]!.endsAt })}
                  </p>
                  <ul className="mt-2 grid gap-3">
                    {group.lines.map((line) => (
                      <li key={lineKey(line)} className="grid gap-2">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                          <div>
                            <p>{line.name}</p>
                            <p className="type-nums text-sm">{line.reserve ? "Pay at the vendor" : formatPrice((line.priceCents ?? 0) * line.quantity)}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button type="button" className="inline-flex size-11 items-center justify-center" aria-label={`Remove one ${line.name}`} onClick={() => {
                              if (line.quantity <= 1) cart.remove(lineKey(line));
                              else cart.setQuantity(lineKey(line), line.quantity - 1);
                            }}>−</button>
                            <span className="type-nums">{line.quantity}</span>
                            <button type="button" className="inline-flex size-11 items-center justify-center" aria-label={`Add one ${line.name}`} onClick={() => cart.setQuantity(lineKey(line), line.quantity + 1)}>+</button>
                          </div>
                        </div>
                        {line.unavailable ? <p className="text-sm">This item is no longer available.</p> : null}
                        {line.needsNewDate ? (
                          <button type="button" className="min-h-11 text-left text-sm font-medium text-primary" onClick={() => openQuickView(line.itemId, line.marketSlug, lineKey(line))}>
                            Choose a new date
                          </button>
                        ) : null}
                        {line.newPriceCents != null ? (
                          <button type="button" className="min-h-11 text-left text-sm font-medium text-primary" onClick={() => cart.update((state) => acceptNewPrice(state, lineKey(line)))}>
                            Use the new price, {formatPrice(line.newPriceCents)}
                          </button>
                        ) : null}
                        <button type="button" className="min-h-11 w-fit text-sm font-medium" onClick={() => cart.remove(lineKey(line))}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  {group.reserveOnly ? (
                    <p className="mt-2 text-sm">Pay at the vendor and show ID.</p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm">
                        Service fee <span className="type-nums">{formatPrice(group.serviceFeeCents)}</span>
                      </p>
                      <p className="text-sm text-muted-foreground">One fee per vendor order.</p>
                      <p className="text-sm">
                        Vendor total <span className="type-nums">{formatPrice(group.subtotalCents + group.serviceFeeCents)}</span>
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-base">
              Your cart is empty.{" "}
              <Link href="/products" className="font-medium text-primary hover:underline" onClick={() => cart.setOpen(false)}>
                See products
              </Link>
            </p>
          )}
          {cart.undo ? (
            <p className="mt-4 text-sm">
              Removed {cart.undo.name}.{" "}
              <button type="button" className="min-h-11 font-medium text-primary" onClick={() => cart.undoRemove()}>
                Undo
              </button>
            </p>
          ) : null}
          {vendors > 1 ? (
            <p className="mt-4 text-sm">{vendors} vendors, {vendors} payments. Each vendor is paid separately.</p>
          ) : null}
          {shownOrdering === "checking" && groups.length ? <p className="mt-4 text-base">Checking the cart…</p> : null}
          {shownOrdering === "paused" && groups.length ? (
            <p className="mt-4 text-base">Online orders are paused. Your cart is saved.</p>
          ) : null}
          {shownOrdering === "error" && groups.length ? (
            <div className="mt-4 grid gap-2">
              <p className="text-base">We could not check availability. Your cart is unchanged.</p>
              <button
                type="button"
                className="min-h-11 w-fit text-sm font-medium text-primary"
                onClick={() => {
                  setOrdering("checking");
                  setCheckError(null);
                  const ids = [...new Set(cart.cart.lines.map((line) => line.itemId))];
                  const ticket = ++checkTicket.current;
                  const key = checkKey;
                  void refreshOffers(ids).then((body) => {
                    if (!acceptCartCheck(ticket, checkTicket.current, false)) return;
                    if (!body.ok) {
                      setOrdering("error");
                      setReadyKey(key);
                      setCheckError("We could not check availability. Your cart is unchanged.");
                      return;
                    }
                    const offers = new Map<string, LiveOffer | null>();
                    for (const id of ids) offers.set(id, body.offers[id] ?? null);
                    cart.update((state) => mergeLiveOffers(state, offers));
                    setOrdering(cartDrawerOrdering(body));
                    setReadyKey(key);
                  });
                }}
              >
                Try again
              </button>
            </div>
          ) : null}
        </div>
        {groups.length && shownOrdering === "open" ? (
          <div className="border-t border-border p-4">
            {blocked ? (
              <button type="button" disabled className="stall-chip flex h-12 w-full items-center justify-center bg-primary text-sm font-medium text-primary-foreground opacity-60">
                Check the marked items first
              </button>
            ) : (
              <Link
                href="/checkout"
                className="stall-chip flex h-12 items-center justify-center bg-primary text-sm font-medium text-primary-foreground"
                onClick={() => cart.setOpen(false)}
              >
                Checkout
              </Link>
            )}
          </div>
        ) : groups.length && shownOrdering === "error" ? (
          <div className="border-t border-border p-4">
            <button type="button" disabled className="stall-chip flex h-12 w-full items-center justify-center bg-primary text-sm font-medium text-primary-foreground opacity-60">
              Checkout
            </button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
