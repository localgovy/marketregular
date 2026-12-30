import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptCartCheck, cartDrawerCheckKey, cartDrawerOrdering, cartDrawerShownOrdering } from "../src/lib/cart-check.ts";
import { emptyCart, mergeLiveOffers } from "../src/lib/cart.ts";
import { orderConflictLines } from "../src/lib/order-view.ts";
import { buyState } from "../src/lib/buy-state.ts";
import { vendorPageFromBuyHref } from "../src/lib/buy-href.ts";
import { quickViewAction, quickViewHistory, quickViewPopAction, quickViewReplaceQuantity, quickViewShouldClose } from "../src/lib/quick-view.ts";
import type { LiveOffer } from "../src/lib/offer-types.ts";

test("leaving the buying preview lets live offer checks fetch again", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ offers: {} }), { status: 200 });
  }) as typeof fetch;
  const store = await import("../src/components/offer-store.ts");
  store.setPreviewOffers(true);
  store.primeOffers([{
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
  }]);
  store.requestOffer("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(calls.length, 0);
  store.setPreviewOffers(false);
  store.requestOffer("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  store.requestOffer("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  await new Promise((resolve) => setTimeout(resolve, 80));
  globalThis.fetch = original;
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
  assert.match(calls[0]!, /bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/);
});

test("opening quick view pushes history so Back can close it", () => {
  assert.equal(quickViewHistory(true), "push");
  assert.equal(quickViewHistory(false), "replace");
  assert.equal(quickViewShouldClose(""), true);
  assert.equal(quickViewShouldClose("?item=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), false);
  assert.equal(quickViewPopAction(false, ""), "ignore");
  assert.equal(quickViewPopAction(true, ""), "close");
});

test("a paused offer is not a buy link", () => {
  assert.equal(buyState({
    mounted: true,
    offerState: "ready",
    offer: {
      itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Paused loaf",
      vendorSlug: "kind-bakery",
      vendorName: "Kind Bakery",
      imageUrl: null,
      priceCents: 800,
      reserve: false,
      cart: false,
      phoneListed: true,
      options: [],
    },
    lines: [],
  }).kind, "paused");
});

test("See vendor from a missing buy link opens the vendor page", () => {
  assert.equal(
    vendorPageFromBuyHref("/vendors/kind-bakery/buy/dddddddd-dddd-4ddd-8ddd-ddddddddddd2"),
    "/vendors/kind-bakery",
  );
});

test("an unavailable quick view has no Add or Buy", () => {
  assert.equal(quickViewAction(null), "none");
  assert.equal(quickViewAction({ cart: false }), "unavailable");
  assert.equal(quickViewAction({ cart: true }), "add");
});

test("a stale cart check never replaces a newer one", () => {
  assert.equal(acceptCartCheck(1, 2, false), false);
  assert.equal(acceptCartCheck(2, 2, true), false);
  assert.equal(acceptCartCheck(2, 2, false), true);
  assert.equal(cartDrawerOrdering({ ok: false, offers: {} }), "error");
  assert.equal(cartDrawerOrdering({ ok: true, offers: { a: { cart: false } } }), "paused");
  assert.equal(cartDrawerOrdering({ ok: true, offers: { a: { cart: true } } }), "open");
  assert.equal(cartDrawerOrdering({ ok: true, offers: {} }), "open");
});

test("reopening the cart keeps Checkout in checking until this opening finishes", () => {
  const lines = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:1";
  const first = cartDrawerCheckKey(true, 1, lines);
  const second = cartDrawerCheckKey(true, 2, lines);
  assert.equal(cartDrawerShownOrdering(first, first, 1, "open"), "open");
  assert.equal(cartDrawerShownOrdering(second, first, 1, "open"), "checking");
  assert.equal(cartDrawerShownOrdering(second, second, 1, "error"), "error");
  assert.equal(cartDrawerCheckKey(false, 2, lines), "");
});

test("replacing a date keeps the cart quantity", () => {
  const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa|kind-bakery|st-lawrence-market|2026-12-30|pickup";
  assert.equal(quickViewReplaceQuantity(key, [{
    itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    vendorSlug: "kind-bakery",
    marketSlug: "st-lawrence-market",
    date: "2026-12-30",
    kind: "pickup",
    quantity: 4,
  }]), 4);
  assert.equal(quickViewReplaceQuantity(undefined, []), 1);
});

test("preview cart fixtures keep a new date and an unavailable item after a recheck", async () => {
  const fixtures = await import("../src/lib/buying-preview-fixtures.ts");
  const offers = new Map<string, LiveOffer | null>();
  for (const offer of fixtures.buyingPreviewOffers()) offers.set(offer.itemId, offer);
  for (const itemId of fixtures.buyingPreviewMissingIds()) offers.set(itemId, null);

  const changed = mergeLiveOffers(
    { ...emptyCart(), lines: fixtures.previewChangedCartLines() },
    offers,
  );
  assert.equal(changed.lines[0]?.needsNewDate, true);
  assert.equal(changed.lines[1]?.newPriceCents, 600);

  const gone = mergeLiveOffers(
    { ...emptyCart(), lines: fixtures.previewUnavailableCartLines() },
    offers,
  );
  assert.equal(gone.lines[0]?.unavailable, true);
});

test("order Pay conflicts list each item with the new price or date", () => {
  const lines = orderConflictLines([
    { menuItemId: "a", name: "Sourdough", reason: "price", priceCents: 900, dates: [], marketSlug: "st-lawrence-market", date: "2027-01-06", kind: "pickup" },
    { menuItemId: "b", name: "Jam", reason: "date", priceCents: 600, dates: [], marketSlug: "st-lawrence-market", date: "2027-01-06", kind: "pickup" },
  ]);
  assert.deepEqual(lines, [
    "Sourdough: Use the new price, $9",
    "Jam: Choose a new date",
  ]);
});
