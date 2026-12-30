import assert from "node:assert/strict";
import { test } from "node:test";
import { marketProductsResponse, marketVendorsResponse } from "../src/lib/market-api.ts";
import { loadCartModules, openHarness, seedPaidCatalog } from "./helpers/cart-harness.ts";
import { pickupChoiceLabel } from "../src/lib/pickup-label.ts";
import { orderCalendar } from "../src/lib/order-calendar.ts";
import { publicOffer } from "../src/lib/offer-types.ts";

test("both hidden markets return 404 before any database call", async () => {
  for (const slug of ["the-leslieville-farmers-market", "leslieville-farmers-market-east-end-food-hub"]) {
    const products = await marketProductsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/products`), slug);
    const vendors = await marketVendorsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/vendors`), slug);
    assert.equal(products.status, 404);
    assert.equal(vendors.status, 404);
  }
});

test("pickup labels use 8 AM, 12 PM, 9:30 AM and 12 AM", () => {
  const label = (startsAt: string, endsAt: string) => pickupChoiceLabel({
    date: "2026-12-31",
    kind: "preorder",
    startsAt,
    endsAt,
  }, new Date("2026-12-30T15:00:00.000Z"));
  assert.match(label("2026-12-31T13:00:00.000Z", "2026-12-31T21:00:00.000Z"), /8 AM to 4 PM/);
  assert.match(label("2026-12-31T17:00:00.000Z", "2026-12-31T22:30:00.000Z"), /12 PM to 5:30 PM/);
  assert.match(label("2026-12-31T14:30:00.000Z", "2026-12-31T17:00:00.000Z"), /9:30 AM to 12 PM/);
  assert.match(label("2026-12-31T05:00:00.000Z", "2026-12-31T13:00:00.000Z"), /12 AM to 8 AM/);
});

test("the calendar skips unpaid charges and writes one UTC event per pickup group", () => {
  const body = orderCalendar({
    charges: [
      { id: "a", status: "pending", pickup_group_id: "g1", vendor_id: "v", market_id: "m", pickup_starts_at: "2026-12-30T14:00:00.000Z", pickup_ends_at: "2026-12-30T22:00:00.000Z" },
      { id: "b", status: "paid", pickup_group_id: "g2", vendor_id: "v", market_id: "m", pickup_starts_at: "2026-12-30T14:00:00.000Z", pickup_ends_at: "2026-12-30T22:00:00.000Z" },
      { id: "c", status: "reserved", pickup_group_id: "g2", vendor_id: "v", market_id: "m", pickup_starts_at: "2026-12-30T14:00:00.000Z", pickup_ends_at: "2026-12-30T22:00:00.000Z" },
      { id: "d", status: "refunded", pickup_group_id: "g3", vendor_id: "v", market_id: "m", pickup_starts_at: "2026-12-30T14:00:00.000Z", pickup_ends_at: "2026-12-30T22:00:00.000Z" },
    ],
    vendors: [{ id: "v", name: "Kind Bakery" }],
    markets: [{ id: "m", name: "St. Lawrence Market", address: "93 Front", city: "Toronto" }],
  });
  assert.equal(body.split("BEGIN:VEVENT").length - 1, 1);
  assert.match(body, /DTSTART:20261230T140000Z/);
  assert.doesNotMatch(body, /TZID/);
});

test("offer reads finish in at most three waves", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  harness.waveCount = 0;
  const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date("2026-12-30T15:00:00.000Z") });
  assert.ok(offers.has(catalog.item));
  assert.ok(harness.waveCount <= 3, `offer reads used ${harness.waveCount} waves`);
});

test("the public offer strips vendor, seller, account and market ids", () => {
  const published = publicOffer({
    itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Sourdough",
    vendorSlug: "kind-bakery",
    vendorName: "Kind Bakery",
    imageUrl: null,
    priceCents: 800,
    reserve: false,
    cart: true,
    phoneListed: true,
    options: [],
    vendorId: "vendor",
    sellerUserId: "seller",
    accountId: "acct_secret",
    marketIds: { evergreen: "market" },
  });
  assert.equal("vendorId" in published, false);
  assert.equal("sellerUserId" in published, false);
  assert.equal("accountId" in published, false);
  assert.equal("marketIds" in published, false);
});
