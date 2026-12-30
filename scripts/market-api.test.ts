import assert from "node:assert/strict";
import { after, test } from "node:test";
import { marketProductsResponse, marketVendorsResponse } from "../src/lib/market-api.ts";
import { loadCartModules, openHarness, seedPaidCatalog } from "./helpers/cart-harness.ts";
import { pickupChoiceLabel } from "../src/lib/pickup-label.ts";
import { orderCalendar } from "../src/lib/order-calendar.ts";
import { publicOffer } from "../src/lib/offer-types.ts";
import { clockDate, clockInstant, restoreTestClock, startTestClock } from "./helpers/test-clock.ts";

startTestClock();
after(() => restoreTestClock());

test("both hidden markets return 404 before any database call", async () => {
  for (const slug of ["the-leslieville-farmers-market", "leslieville-farmers-market-east-end-food-hub"]) {
    const products = await marketProductsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/products`), slug);
    const vendors = await marketVendorsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/vendors`), slug);
    assert.equal(products.status, 404);
    assert.equal(vendors.status, 404);
  }
});

test("pickup labels use 8 AM, 12 PM, 9:30 AM and 12 AM", () => {
  const day = clockDate(1);
  const label = (startsAt: string, endsAt: string) => pickupChoiceLabel({
    date: day,
    kind: "preorder",
    startsAt,
    endsAt,
  }, new Date());
  assert.match(label(clockInstant(day, "08:00"), clockInstant(day, "16:00")), /8 AM to 4 PM/);
  assert.match(label(clockInstant(day, "12:00"), clockInstant(day, "17:30")), /12 PM to 5:30 PM/);
  assert.match(label(clockInstant(day, "09:30"), clockInstant(day, "12:00")), /9:30 AM to 12 PM/);
  assert.match(label(clockInstant(day, "00:00"), clockInstant(day, "08:00")), /12 AM to 8 AM/);
});

test("the calendar skips unpaid charges and writes one UTC event per pickup group", () => {
  const day = clockDate(0);
  const starts = clockInstant(day, "09:00");
  const ends = clockInstant(day, "19:00");
  const body = orderCalendar({
    charges: [
      { id: "a", status: "pending", pickup_group_id: "g1", vendor_id: "v", market_id: "m", pickup_starts_at: starts, pickup_ends_at: ends },
      { id: "b", status: "paid", pickup_group_id: "g2", vendor_id: "v", market_id: "m", pickup_starts_at: starts, pickup_ends_at: ends },
      { id: "c", status: "reserved", pickup_group_id: "g2", vendor_id: "v", market_id: "m", pickup_starts_at: starts, pickup_ends_at: ends },
      { id: "d", status: "refunded", pickup_group_id: "g3", vendor_id: "v", market_id: "m", pickup_starts_at: starts, pickup_ends_at: ends },
    ],
    vendors: [{ id: "v", name: "Kind Bakery" }],
    markets: [{ id: "m", name: "St. Lawrence Market", address: "93 Front", city: "Toronto" }],
  });
  assert.equal(body.split("BEGIN:VEVENT").length - 1, 1);
  assert.match(body, new RegExp(`DTSTART:${starts.replace(/[-:]/g, "").replace(".000Z", "Z")}`));
  assert.doesNotMatch(body, /TZID/);
});

test("offer reads finish in at most three waves", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  harness.waveCount = 0;
  const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date() });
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
