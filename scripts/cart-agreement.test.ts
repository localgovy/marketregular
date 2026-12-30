import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { loadCartModules, openHarness, seedPaidCatalog } from "./helpers/cart-harness.ts";
import { clockDate, restoreTestClock, startTestClock } from "./helpers/test-clock.ts";

startTestClock();
after(() => restoreTestClock());

async function fillSlots(harness: Awaited<ReturnType<typeof openHarness>>, kind: "offers" | "market_products", key: string, count: number) {
  const { hashMailKey } = await import("../src/lib/mail-limit.ts");
  const hash = hashMailKey(key);
  for (let index = 0; index < count; index += 1) {
    await harness.db.query("insert into public.mail_sends (kind, key_hash) values ($1, $2)", [kind, hash]);
  }
}

async function offersGet(path: string) {
  const { GET } = await import("../src/app/api/offers/route.ts");
  return GET(new Request(path));
}

async function marketApi() {
  return import("../src/lib/market-api.ts");
}

async function apiOpen(itemId: string) {
  const response = await offersGet(`https://www.marketregular.com/api/offers?ids=${itemId}&market=st-lawrence-market`);
  const body = await response.json() as { offers?: Record<string, { cart?: boolean; reserve?: boolean }> };
  const offer = body.offers?.[itemId];
  return { status: response.status, open: Boolean(offer && (offer.reserve || offer.cart)) };
}

async function agree(
  label: string,
  setup: (harness: Awaited<ReturnType<typeof openHarness>>, catalog: Awaited<ReturnType<typeof seedPaidCatalog>>) => Promise<void>,
  expectOpen: boolean,
) {
  const harness = await openHarness();
  try {
    await loadCartModules();
    const modules = await loadCartModules();
    const catalog = await seedPaidCatalog(harness);
    const payload = {
      attemptId: randomUUID(),
      pickupName: "Sam",
      email: "guest@example.test",
      groups: [{
        vendorSlug: "kind-bakery",
        marketSlug: "st-lawrence-market",
        date: clockDate(0),
        kind: "pickup" as const,
        note: null,
        lines: [{ menuItemId: catalog.item, quantity: 1, priceCents: 800 }],
      }],
    };
    const started = expectOpen ? null : await modules.webCart.startWebCart({ payload, buyerId: null });
    await setup(harness, catalog);
    const api = await apiOpen(catalog.item);
    const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date() });
    const offer = offers.get(catalog.item);
    const offerOpen = Boolean(offer && (offer.reserve || offer.cart));
    const quoted = await modules.webCart.quoteWebCart({
      ...payload,
      groups: [{
        ...payload.groups[0]!,
        lines: [{ menuItemId: catalog.item, quantity: 1, priceCents: offer?.reserve ? null : 800 }],
      }],
    });
    const quoteOpen = !quoted.error && quoted.groups.length === 1;
    assert.equal(api.status, 200, `${label} api status`);
    assert.equal(api.open, expectOpen, `${label} api`);
    assert.equal(offerOpen, expectOpen, `${label} offer`);
    assert.equal(quoteOpen, expectOpen, `${label} quote ${quoted.error ?? ""}`);
    if (expectOpen) {
      const created = await modules.webCart.startWebCart({
        payload: {
          ...payload,
          groups: [{
            ...payload.groups[0]!,
            lines: [{ menuItemId: catalog.item, quantity: 1, priceCents: offer?.reserve ? null : 800 }],
          }],
        },
        buyerId: null,
      });
      assert.ok(created.purchaseId, `${label} start`);
      const charge = await harness.db.query<{ id: string; status: string }>(
        "select id, status from public.vendor_charges where purchase_id = $1",
        [created.purchaseId],
      );
      if (charge.rows[0]?.status !== "reserved") {
        const paid = await modules.webCart.payWebCharge({
          purchaseId: created.purchaseId!,
          chargeId: charge.rows[0]!.id,
          buyerId: null,
          access: true,
        });
        assert.equal(paid.status, "redirect", `${label} pay ${paid.error ?? ""}`);
      }
    } else if (started?.purchaseId) {
      const charge = await harness.db.query<{ id: string }>(
        "select id from public.vendor_charges where purchase_id = $1",
        [started.purchaseId],
      );
      const paid = await modules.webCart.payWebCharge({
        purchaseId: started.purchaseId,
        chargeId: charge.rows[0]!.id,
        buyerId: null,
        access: true,
      });
      assert.notEqual(paid.status, "redirect", `${label} pay stayed closed`);
    }
  } finally {
    await harness.close();
  }
}

test("offers, quote and Pay agree for card, alcohol, paused, unclaimed, no account, closed date and out of season", async () => {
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
});

test("offer and market reads return 429 when limited and 503 when the database fails", async () => {
  const missing = await offersGet("https://www.marketregular.com/api/offers?ids=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(missing.status, 503);
  const market = await marketApi();
  const productsMissing = await market.marketProductsResponse(new Request("https://www.marketregular.com/api/markets/st-lawrence-market/products"), "st-lawrence-market");
  assert.equal(productsMissing.status, 503);

  const harness = await openHarness();
  try {
    await loadCartModules();
    const catalog = await seedPaidCatalog(harness);
    const { MAIL_LIMITS } = await import("../src/lib/mail-limit.ts");
    await fillSlots(harness, "offers", "offers:unknown", MAIL_LIMITS.offers.hour);
    const limited = await offersGet(`https://www.marketregular.com/api/offers?ids=${catalog.item}`);
    assert.equal(limited.status, 429);
    await fillSlots(harness, "market_products", "market-products:unknown", MAIL_LIMITS.market_products.hour);
    const productsLimited = await market.marketProductsResponse(
      new Request("https://www.marketregular.com/api/markets/st-lawrence-market/products"),
      "st-lawrence-market",
    );
    assert.equal(productsLimited.status, 429);
    harness.failNext("take_mail_slot");
    const failed = await offersGet(`https://www.marketregular.com/api/offers?ids=${catalog.item}`);
    assert.equal(failed.status, 503);
  } finally {
    await harness.close();
  }
});

test("hidden markets return 404 with no database requests", async () => {
  const harness = await openHarness();
  try {
    const market = await marketApi();
    harness.dbRequests.length = 0;
    for (const slug of ["the-leslieville-farmers-market", "leslieville-farmers-market-east-end-food-hub"]) {
      const products = await market.marketProductsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/products`), slug);
      const vendors = await market.marketVendorsResponse(new Request(`https://www.marketregular.com/api/markets/${slug}/vendors`), slug);
      assert.equal(products.status, 404);
      assert.equal(vendors.status, 404);
    }
    assert.equal(harness.dbRequests.length, 0, harness.dbRequests.join("\n"));
  } finally {
    await harness.close();
  }
});

test("offer reads use real delays and still finish in three waves", async () => {
  const harness = await openHarness();
  try {
    const modules = await loadCartModules();
    const catalog = await seedPaidCatalog(harness);
    harness.waveCount = 0;
    const started = performance.now();
    const offers = await modules.offers.resolveOffers([catalog.item], { marketSlug: "st-lawrence-market", now: new Date() });
    const elapsed = performance.now() - started;
    assert.ok(offers.has(catalog.item));
    assert.ok(harness.waveCount <= 3, `offer reads used ${harness.waveCount} waves`);
    assert.ok(elapsed >= 15, `offer reads finished in ${elapsed} ms`);
  } finally {
    await harness.close();
  }
});
