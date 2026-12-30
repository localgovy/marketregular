"use client";

import { useEffect, useState } from "react";
import { BuyAction } from "@/components/buy-action";
import { useCart } from "@/components/cart/cart-provider";
import { CheckoutForm } from "@/components/checkout-form";
import { OrderPurchase, type OrderLoaded } from "@/components/order-purchase";
import { primeMissingOffer, primeOffers, setPreviewOfferFailure, setPreviewOffers } from "@/components/offer-store";
import {
  PREVIEW_ADD,
  PREVIEW_GONE,
  PREVIEW_ITEM,
  PREVIEW_JAM,
  PREVIEW_LIMIT,
  PREVIEW_PAUSED,
  PREVIEW_SAMPLE_LINE,
  PREVIEW_WINE,
  buyingPreviewMissingIds,
  buyingPreviewOffers,
  previewChangedCartLines,
  previewUnavailableCartLines,
} from "@/lib/buying-preview-fixtures";
import type { CartLine } from "@/lib/cart";

function primeBuyingPreview() {
  setPreviewOffers(true);
  primeOffers(buyingPreviewOffers(), "st-lawrence-market");
  for (const itemId of buyingPreviewMissingIds()) primeMissingOffer(itemId, "st-lawrence-market");
}

primeBuyingPreview();

const SAMPLE_LINE = PREVIEW_SAMPLE_LINE;

const ORDER: OrderLoaded = {
  purchase: { pickup_name: "Alex", buyer_id: null },
  charges: [
    {
      id: "charge-paid",
      vendor_id: "vendor-1",
      market_id: "market-1",
      pickup_group_id: "group-1",
      status: "paid",
      confirmed_at: null,
      ready_at: null,
      picked_up_at: null,
      pickup_code: "4821",
      pickup_on: "2026-12-30",
      pickup_starts_at: "2026-12-30T13:00:00.000Z",
      pickup_ends_at: "2026-12-30T21:00:00.000Z",
      fulfillment: "pickup",
      subtotal_cents: 800,
      service_fee_cents: 50,
    },
    {
      id: "charge-unpaid",
      vendor_id: "vendor-2",
      market_id: "market-1",
      pickup_group_id: "group-2",
      status: "pending",
      pickup_on: "2026-12-30",
      pickup_starts_at: "2026-12-30T13:00:00.000Z",
      pickup_ends_at: "2026-12-30T21:00:00.000Z",
      fulfillment: "pickup",
      subtotal_cents: 1200,
      service_fee_cents: 50,
    },
    {
      id: "charge-alcohol",
      vendor_id: "vendor-3",
      market_id: "market-1",
      pickup_group_id: "group-3",
      status: "refunded",
      pickup_code: "1190",
      pickup_on: "2026-12-30",
      pickup_starts_at: "2026-12-30T13:00:00.000Z",
      pickup_ends_at: "2026-12-30T21:00:00.000Z",
      fulfillment: "pickup",
      subtotal_cents: 0,
      service_fee_cents: 0,
    },
    {
      id: "charge-waiting",
      vendor_id: "vendor-2",
      market_id: "market-1",
      pickup_group_id: "group-4",
      status: "refund_pending",
      pickup_on: "2026-12-30",
      pickup_starts_at: "2026-12-30T13:00:00.000Z",
      pickup_ends_at: "2026-12-30T21:00:00.000Z",
      fulfillment: "pickup",
      subtotal_cents: 600,
      service_fee_cents: 50,
    },
  ],
  orders: [
    { id: "line-1", vendor_charge_id: "charge-paid", menu_item_id: PREVIEW_ITEM, quantity: 1, item_name: "Sourdough", charge_cents: 800 },
    { id: "line-2", vendor_charge_id: "charge-unpaid", menu_item_id: PREVIEW_JAM, quantity: 1, item_name: "Jam", charge_cents: 1200 },
    { id: "line-3", vendor_charge_id: "charge-alcohol", menu_item_id: PREVIEW_WINE, quantity: 1, item_name: "Cider", charge_cents: 0 },
    { id: "line-4", vendor_charge_id: "charge-waiting", menu_item_id: PREVIEW_JAM, quantity: 1, item_name: "Jam", charge_cents: 600 },
  ],
  vendors: [
    { id: "vendor-1", name: "Kind Bakery", slug: "kind-bakery", phone: "416-555-0100" },
    { id: "vendor-2", name: "Evergreen Jam", slug: "evergreen-jam" },
    { id: "vendor-3", name: "Harbour Cider", slug: "harbour-cider" },
  ],
  markets: [{ id: "market-1", name: "St. Lawrence Market", slug: "st-lawrence-market", address: "93 Front St E", city: "Toronto" }],
};

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-card p-4 ring-1 ring-border">
      <h2>{title}</h2>
      <div className="mt-3 grid gap-3 text-base">{children}</div>
    </section>
  );
}

export function MarketBuyingPreview() {
  const cart = useCart();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    primeBuyingPreview();
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => {
      window.clearTimeout(timer);
      setPreviewOffers(false);
    };
  }, []);

  function fillCart(lines: CartLine[]) {
    cart.update((state) => ({ revision: state.revision + 1, lines }));
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8">
      <h1>Buying states</h1>
      <p className="type-lede text-muted-foreground">Fixed sample data. This page does not use the database or Stripe.</p>

      <Card title="Buy control">
        <p>Loading</p>
        <p>Checking this item…</p>
        <BuyAction offer={{ href: `/vendors/kind-bakery/buy/${PREVIEW_ADD}`, label: "Buy" }} name="Add loaf" marketSlug="st-lawrence-market" />
        <BuyAction offer={{ href: `/vendors/kind-bakery/buy/${PREVIEW_ITEM}`, label: "Buy" }} name="Sourdough" marketSlug="st-lawrence-market" />
        <BuyAction offer={{ href: `/vendors/harbour-cider/buy/${PREVIEW_WINE}`, label: "Reserve" }} name="Cider" marketSlug="st-lawrence-market" />
        <BuyAction offer={{ href: `/vendors/kind-bakery/buy/${PREVIEW_PAUSED}`, label: "Buy" }} name="Paused loaf" marketSlug="st-lawrence-market" />
        <BuyAction offer={{ href: `/vendors/kind-bakery/buy/${PREVIEW_GONE}`, label: "Buy" }} name="Gone loaf" marketSlug="st-lawrence-market" />
        <button type="button" className="min-h-11 w-fit text-sm font-medium text-primary" onClick={() => fillCart([SAMPLE_LINE])}>
          Put sourdough in the cart
        </button>
        <button type="button" className="min-h-11 w-fit text-sm font-medium text-primary" onClick={() => { fillCart(previewChangedCartLines()); cart.setOpen(true); }}>
          Open cart with a new date and a new price
        </button>
      </Card>

      <Card title="Cart">
        <p>Your cart is empty. See products.</p>
        <button type="button" className="min-h-11 w-fit text-sm font-medium text-primary" onClick={() => { fillCart([]); cart.setOpen(true); }}>
          Open empty cart
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => {
            fillCart([
              SAMPLE_LINE,
              { ...SAMPLE_LINE, itemId: PREVIEW_JAM, name: "Jam", priceCents: 600, vendorSlug: "evergreen-jam", vendorName: "Evergreen Jam" },
              { ...SAMPLE_LINE, itemId: PREVIEW_WINE, name: "Cider", priceCents: null, reserve: true, vendorSlug: "harbour-cider", vendorName: "Harbour Cider" },
            ]);
            cart.setOpen(true);
          }}
        >
          Open cart with three vendors
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => fillCart(previewChangedCartLines())}
        >
          Show changed items
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => { fillCart([{ ...SAMPLE_LINE, itemId: PREVIEW_LIMIT, name: "Limit loaf", quantity: 20 }]); cart.setOpen(true); }}
        >
          Open cart at the limit
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => { fillCart(previewUnavailableCartLines()); cart.setOpen(true); }}
        >
          Open cart with an unavailable item
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => { fillCart([{ ...SAMPLE_LINE, itemId: PREVIEW_PAUSED, name: "Paused loaf" }]); cart.setOpen(true); }}
        >
          Open cart while orders are paused
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => {
            setPreviewOfferFailure(true);
            fillCart([SAMPLE_LINE]);
            cart.setOpen(true);
          }}
        >
          Open cart when the check fails
        </button>
        <p>Could not check. Your cart is unchanged.</p>
      </Card>

      <Card title="Checkout">
        {ready ? <CheckoutForm preview /> : null}
      </Card>

      <Card title="Order">
        <OrderPurchase purchaseId="dddddddd-dddd-4ddd-8ddd-dddddddddddd" loaded={ORDER} signedIn checking preview />
      </Card>
    </div>
  );
}
