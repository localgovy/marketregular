"use client";

import { useEffect, useState } from "react";
import { BuyAction } from "@/components/buy-action";
import { useCart } from "@/components/cart/cart-provider";
import { CheckoutForm } from "@/components/checkout-form";
import { OrderPurchase, type OrderLoaded } from "@/components/order-purchase";
import type { CartLine } from "@/lib/cart";
import { primeOffers } from "@/components/offer-store";
import type { LiveOffer } from "@/lib/offer-types";

const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const JAM = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const WINE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const SAMPLE_LINE: CartLine = {
  itemId: ITEM,
  vendorSlug: "kind-bakery",
  vendorName: "Kind Bakery",
  marketSlug: "st-lawrence-market",
  marketName: "St. Lawrence Market",
  date: "2026-12-30",
  kind: "pickup",
  quantity: 1,
  name: "Sourdough",
  priceCents: 800,
  reserve: false,
  startsAt: "2026-12-30T13:00:00.000Z",
  endsAt: "2026-12-30T21:00:00.000Z",
  orderBy: "2026-12-30T20:25:00.000Z",
};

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
  ],
  orders: [
    { id: "line-1", vendor_charge_id: "charge-paid", menu_item_id: ITEM, quantity: 1, item_name: "Sourdough", charge_cents: 800 },
    { id: "line-2", vendor_charge_id: "charge-unpaid", menu_item_id: JAM, quantity: 1, item_name: "Jam", charge_cents: 1200 },
    { id: "line-3", vendor_charge_id: "charge-alcohol", menu_item_id: WINE, quantity: 1, item_name: "Cider", charge_cents: 0 },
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
    const offer = (itemId: string, name: string, vendorSlug: string, vendorName: string, reserve: boolean): LiveOffer => ({
      itemId,
      name,
      vendorSlug,
      vendorName,
      imageUrl: null,
      priceCents: reserve ? null : 800,
      reserve,
      cart: true,
      phoneListed: true,
      options: [{
        key: `st-lawrence-market|2026-12-30|pickup`,
        marketSlug: "st-lawrence-market",
        marketName: "St. Lawrence Market",
        date: "2026-12-30",
        kind: "pickup",
        startsAt: SAMPLE_LINE.startsAt,
        endsAt: SAMPLE_LINE.endsAt,
        orderBy: SAMPLE_LINE.orderBy,
      }],
    });
    primeOffers([
      offer(ITEM, "Sourdough", "kind-bakery", "Kind Bakery", false),
      offer(JAM, "Jam", "evergreen-jam", "Evergreen Jam", false),
      offer(WINE, "Cider", "harbour-cider", "Harbour Cider", true),
    ]);
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  function fillCart(lines: CartLine[]) {
    cart.update((state) => ({ revision: state.revision + 1, lines }));
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8">
      <h1>Buying states</h1>
      <p className="type-lede text-muted-foreground">Fixed sample data. This page does not use the database or Stripe.</p>

      <Card title="Buy control">
        <BuyAction offer={{ href: `/vendors/kind-bakery/buy/${ITEM}`, label: "Buy" }} name="Sourdough" />
        <BuyAction offer={{ href: `/vendors/harbour-cider/buy/${WINE}`, label: "Reserve" }} name="Cider" />
        <button type="button" className="min-h-11 w-fit text-sm font-medium text-primary" onClick={() => fillCart([SAMPLE_LINE])}>
          Put sourdough in the cart
        </button>
        <button type="button" className="min-h-11 w-fit text-sm font-medium text-primary" onClick={() => { fillCart([{ ...SAMPLE_LINE, needsNewDate: true }, { ...SAMPLE_LINE, itemId: JAM, name: "Jam", priceCents: 500, newPriceCents: 600 }]); cart.setOpen(true); }}>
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
              { ...SAMPLE_LINE, itemId: JAM, name: "Jam", priceCents: 600, vendorSlug: "evergreen-jam", vendorName: "Evergreen Jam" },
              { ...SAMPLE_LINE, itemId: WINE, name: "Cider", priceCents: null, reserve: true, vendorSlug: "harbour-cider", vendorName: "Harbour Cider" },
            ]);
            cart.setOpen(true);
          }}
        >
          Open cart with three vendors
        </button>
        <button
          type="button"
          className="min-h-11 w-fit text-sm font-medium text-primary"
          onClick={() => fillCart([{ ...SAMPLE_LINE, needsNewDate: true }, { ...SAMPLE_LINE, itemId: JAM, name: "Jam", priceCents: 500, newPriceCents: 600 }])}
        >
          Show changed items
        </button>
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
