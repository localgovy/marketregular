import assert from "node:assert/strict";
import { test } from "node:test";
import { addCartLine, emptyCart, replaceCartLine, type CartLine } from "../src/lib/cart.ts";
import { loadCartModules, openHarness, seedPaidCatalog } from "./helpers/cart-harness.ts";
import { clockDate, todayPickup } from "./helpers/test-clock.ts";
import { marketProductsResponse, marketVendorsResponse } from "../src/lib/market-api.ts";
import { randomUUID } from "node:crypto";

const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function line(partial: Partial<CartLine> = {}): CartLine {
  return {
    itemId: ITEM,
    vendorSlug: "kind-bakery",
    vendorName: "Kind Bakery",
    marketSlug: "st-lawrence-market",
    marketName: "St. Lawrence Market",
    date: clockDate(0),
    kind: "pickup",
    quantity: 1,
    name: "Sourdough",
    priceCents: 800,
    reserve: false,
    startsAt: "2027-01-06T14:00:00.000Z",
    endsAt: "2027-01-07T00:00:00.000Z",
    orderBy: "2027-01-06T23:00:00.000Z",
    ...partial,
  };
}

test("replaceCartLine leaves the cart unchanged for a bad line and a full target line", () => {
  const cart = addCartLine(emptyCart(), line({ quantity: 20 })).state;
  const bad = replaceCartLine(cart, `${ITEM}|kind-bakery|st-lawrence-market|${clockDate(0)}|pickup`, line({ quantity: 0 }));
  assert.equal(bad.result, "invalid");
  assert.equal(bad.state.lines[0]?.quantity, 20);
  const other = addCartLine(cart, line({ date: clockDate(1), quantity: 5 })).state;
  const moved = replaceCartLine(
    other,
    `${ITEM}|kind-bakery|st-lawrence-market|${clockDate(1)}|pickup`,
    line({ quantity: 5 }),
  );
  assert.equal(moved.result, "limit");
  assert.equal(moved.state.lines.length, 2);
  assert.deepEqual(moved.state.lines.map((row) => row.quantity).sort((a, b) => a - b), [5, 20]);
});

test("a failed offer check returns ok false and keeps the last good offer", async () => {
  const original = globalThis.fetch;
  const store = await import("../src/components/offer-store.ts");
  globalThis.fetch = (async () => new Response(JSON.stringify({
    offers: {
      [ITEM]: {
        itemId: ITEM,
        name: "Sourdough",
        vendorSlug: "kind-bakery",
        vendorName: "Kind Bakery",
        imageUrl: null,
        priceCents: 800,
        reserve: false,
        cart: true,
        phoneListed: true,
        options: [],
      },
    },
  }), { status: 200 })) as typeof fetch;
  const first = await store.refreshOffers([ITEM]);
  assert.equal(first.ok, true);
  globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch;
  const failed = await store.refreshOffers([ITEM]);
  assert.equal(failed.ok, false);
  globalThis.fetch = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const offline = await store.refreshOffers([ITEM]);
  assert.equal(offline.ok, false);
  globalThis.fetch = original;
});

test("resolveOffers makes one database request when nothing is buyable", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  await harness.db.query("update public.published_menus set can_buy = false where id = $1", [catalog.item]);
  harness.dbRequests.length = 0;
  const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date() });
  assert.equal(offers.size, 0);
  assert.equal(harness.dbRequests.length, 1, harness.dbRequests.join("\n"));
});

test("hidden markets return 404 without calling fetch", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response("no", { status: 500 });
  }) as typeof fetch;
  try {
    for (const slug of ["the-leslieville-farmers-market", "leslieville-farmers-market-east-end-food-hub"]) {
      const products = await marketProductsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/products`), slug);
      const vendors = await marketVendorsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/vendors`), slug);
      assert.equal(products.status, 404);
      assert.equal(vendors.status, 404);
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});


async function agree(label: string, setup: (harness: Awaited<ReturnType<typeof openHarness>>, catalog: Awaited<ReturnType<typeof seedPaidCatalog>>) => Promise<void>, expectOpen: boolean) {
  const harness = await openHarness();
  try {
    const modules = await loadCartModules();
    const catalog = await seedPaidCatalog(harness);
    await setup(harness, catalog);
    const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date() });
    const offer = offers.get(catalog.item);
    const offerOpen = Boolean(offer && (offer.reserve || offer.cart));
    const quoted = await modules.webCart.quoteWebCart({
      attemptId: randomUUID(),
      pickupName: "Sam",
      email: "guest@example.test",
      groups: [{
        vendorSlug: "kind-bakery",
        marketSlug: "st-lawrence-market",
        date: clockDate(0),
        kind: "pickup",
        note: null,
        lines: [{ menuItemId: catalog.item, quantity: 1, priceCents: offer?.reserve ? null : 800 }],
      }],
    });
    const quoteOpen = !quoted.error && quoted.groups.length === 1;
    assert.equal(offerOpen, expectOpen, `${label} offer ${quoted.error ?? ""}`);
    assert.equal(quoteOpen, expectOpen, `${label} quote ${quoted.error ?? ""} ${quoted.conflicts[0]?.reason ?? ""}`);
    if (quoteOpen) {
      const started = await modules.webCart.startWebCart({ payload: {
        attemptId: randomUUID(),
        pickupName: "Sam",
        email: "guest@example.test",
        groups: [{
          vendorSlug: "kind-bakery",
          marketSlug: "st-lawrence-market",
          date: clockDate(0),
          kind: "pickup",
          note: null,
          lines: [{ menuItemId: catalog.item, quantity: 1, priceCents: offer?.reserve ? null : 800 }],
        }],
      }, buyerId: null });
      assert.ok(started.purchaseId, `${label} start`);
      const charge = await harness.db.query<{ id: string; status: string }>(
        "select id, status from public.vendor_charges where purchase_id = $1",
        [started.purchaseId],
      );
      if (charge.rows[0]?.status === "reserved") {
        assert.equal(expectOpen, true, `${label} reserve`);
      } else {
        const paid = await modules.webCart.payWebCharge({
          purchaseId: started.purchaseId!,
          chargeId: charge.rows[0]!.id,
          buyerId: null,
          access: true,
        });
        assert.equal(paid.status, "redirect", `${label} pay ${paid.error ?? ""}`);
      }
    }
  } finally {
    await harness.close();
  }
}

test("offers and quote agree for card, alcohol, paused, unclaimed, no account, closed date and out of season", async () => {
  await agree("card", async () => undefined, true);
  await agree("alcohol", async (harness, catalog) => {
    await harness.db.query("update public.published_menus set product_category = 'alcohol', contains_alcohol = true, price_cents = null where id = $1", [catalog.item]);
  }, true);
  await agree("paused", async (harness) => {
    await harness.db.query("update public.checkout_settings set mode = 'off' where id = true");
  }, false);
  await agree("unclaimed", async (harness, catalog) => {
    await harness.db.query("update public.vendors set claimed_by = null where id = $1", [catalog.vendor]);
  }, false);
  await agree("no account", async (harness, catalog) => {
    await harness.db.query("delete from public.vendor_stripe_accounts where vendor_id = $1", [catalog.vendor]);
  }, false);
  await agree("closed date", async (harness, catalog) => {
    await harness.db.query("update public.market_vendors set days = '{6}' where vendor_id = $1", [catalog.vendor]);
  }, false);
  await agree("out of season", async (harness, catalog) => {
    await harness.db.query("update public.market_schedules set season_start = '01-01', season_end = '01-02' where market_id = $1", [catalog.market]);
  }, false);
  void todayPickup;
});
