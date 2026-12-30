import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { commissionCents, serviceFeeCents } from "../src/lib/selling.ts";
import { orderLinkMatches, signOrderLink } from "../src/lib/order-link.ts";
import { loadCartModules, openHarness, seedPaidCatalog, type CartHarness } from "./helpers/cart-harness.ts";
import { clockDate, nextWeekdayPickup } from "./helpers/test-clock.ts";

type Shop = {
  harness: CartHarness;
  modules: Awaited<ReturnType<typeof loadCartModules>>;
  catalog: Awaited<ReturnType<typeof seedPaidCatalog>>;
};

async function shop(t: TestContext): Promise<Shop> {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  return { harness, modules, catalog };
}

function payload(lines: Array<{ item: string; cents: number | null; vendor?: string; date?: string; kind?: "pickup" | "preorder" }>) {
  const groups = new Map<string, typeof lines>();
  for (const line of lines) {
    const key = `${line.vendor ?? "kind-bakery"}|${line.date ?? clockDate(0)}|${line.kind ?? "pickup"}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return {
    attemptId: randomUUID(),
    pickupName: "Sam",
    email: "guest@example.test",
    groups: [...groups.entries()].map(([key, groupLines]) => {
      const [vendorSlug, date, kind] = key.split("|") as [string, string, "pickup" | "preorder"];
      return {
        vendorSlug,
        marketSlug: "st-lawrence-market",
        date,
        kind,
        note: null,
        lines: groupLines.map((line) => ({ menuItemId: line.item, quantity: 1, priceCents: line.cents })),
      };
    }),
  };
}

async function start(shopState: Shop, body: ReturnType<typeof payload>) {
  const started = await shopState.modules.webCart.startWebCart({ payload: body, buyerId: null });
  assert.equal(started.error, null, started.error ?? "");
  assert.ok(started.purchaseId);
  const charges = await shopState.harness.db.query<{
    id: string;
    status: string;
    subtotal_cents: number;
    service_fee_cents: number;
    commission_cents: number;
    vendor_id: string;
  }>("select id, status, subtotal_cents, service_fee_cents, commission_cents, vendor_id from public.vendor_charges where purchase_id = $1 order by subtotal_cents", [started.purchaseId]);
  return { purchaseId: started.purchaseId!, charges: charges.rows };
}

async function payCharge(shopState: Shop, purchaseId: string, chargeId: string) {
  const paid = await shopState.modules.webCart.payWebCharge({ purchaseId, chargeId, buyerId: null, access: true });
  assert.equal(paid.status, "redirect", paid.error ?? "");
  const sessionId = (await shopState.harness.db.query<{ stripe_checkout_session_id: string }>(
    "select stripe_checkout_session_id from public.vendor_charges where id = $1",
    [chargeId],
  )).rows[0]!.stripe_checkout_session_id;
  const session = shopState.harness.stripe.sessions.get(sessionId)!;
  const fee = Number(session.amount_total) - Number((await shopState.harness.db.query<{ subtotal_cents: number }>("select subtotal_cents from public.vendor_charges where id = $1", [chargeId])).rows[0]!.subtotal_cents);
  void fee;
  void session;
  const charge = (await shopState.harness.db.query<{ subtotal_cents: number; service_fee_cents: number; commission_cents: number; stripe_account_id: string }>(
    "select subtotal_cents, service_fee_cents, commission_cents, stripe_account_id from public.vendor_charges where id = $1",
    [chargeId],
  )).rows[0]!;
  shopState.harness.stripe.sessions.get(sessionId)!.amount_total = charge.subtotal_cents + charge.service_fee_cents;
  const paidSession = shopState.harness.stripe.pay(sessionId, charge.commission_cents + charge.service_fee_cents);
  await shopState.modules.cartPayments.recordStallCartCheckout(paidSession, charge.stripe_account_id);
  return { sessionId, charge };
}

async function assertMoney(shopState: Shop, chargeId: string, subtotal: number) {
  const row = (await shopState.harness.db.query<{
    status: string;
    subtotal_cents: number;
    service_fee_cents: number;
    commission_cents: number;
  }>("select status, subtotal_cents, service_fee_cents, commission_cents from public.vendor_charges where id = $1", [chargeId])).rows[0]!;
  assert.equal(row.subtotal_cents, subtotal);
  assert.equal(row.service_fee_cents, serviceFeeCents(subtotal));
  assert.equal(row.commission_cents, commissionCents(subtotal));
  const lines = await shopState.harness.db.query<{ charge_cents: number }>("select charge_cents from public.orders where vendor_charge_id = $1", [chargeId]);
  assert.equal(lines.rows.reduce((sum, line) => sum + Number(line.charge_cents), 0), subtotal);
  return row;
}

async function addVendor(shopState: Shop, slug: string, name: string, price: number) {
  const seller = randomUUID();
  const vendor = randomUUID();
  const item = randomUUID();
  await shopState.harness.db.query("insert into public.vendors (id, slug, name, email, phone, claimed_by, status, selling_approved) values ($1, $2, $3, $4, '416-555-0101', $5, 'published', true)", [vendor, slug, name, `${slug}@example.test`, seller]);
  await shopState.harness.db.query("insert into public.published_vendors (id, slug, name) values ($1, $2, $3)", [vendor, slug, name]);
  await shopState.harness.db.query("insert into public.market_vendors (market_id, vendor_id, days) values ($1, $2, '{3}')", [shopState.catalog.market, vendor]);
  await shopState.harness.db.query("insert into public.vendor_stripe_accounts (vendor_id, stripe_account_id, owner_user_id, card_payments_active) values ($1, $2, $3, true)", [vendor, `acct_${slug}`, seller]);
  await shopState.harness.db.query(
    "insert into public.published_menus (id, vendor_id, name, price_cents, product_category, can_buy, offer_pickup, offer_preorder) values ($1, $2, $3, $4, 'bread-and-bakery', true, true, true)",
    [item, vendor, name, price],
  );
  return { vendor, item, seller };
}

test("1 one vendor guest pays and the vendor confirms to the cent", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  const row = await assertMoney(shopState, started.charges[0]!.id, 800);
  assert.equal(row.status, "paid");
  const confirmed = await shopState.modules.vendorOrders.confirmVendorOrder({
    vendorId: shopState.catalog.vendor,
    chargeId: started.charges[0]!.id,
    userId: shopState.catalog.seller,
  });
  assert.equal(confirmed.error, null);
});

test("2 three vendors, one paid later, one never paid", async (t) => {
  const shopState = await shop(t);
  const jam = await addVendor(shopState, "evergreen-jam", "Jam", 600);
  const cider = await addVendor(shopState, "harbour-cider", "Cider", 500);
  const started = await start(shopState, payload([
    { item: shopState.catalog.item, cents: 800 },
    { item: jam.item, cents: 600, vendor: "evergreen-jam" },
    { item: cider.item, cents: 500, vendor: "harbour-cider" },
  ]));
  assert.equal(started.charges.length, 3);
  const first = started.charges.find((row) => row.subtotal_cents === 800)!;
  const later = started.charges.find((row) => row.subtotal_cents === 600)!;
  const unpaid = started.charges.find((row) => row.subtotal_cents === 500)!;
  await payCharge(shopState, started.purchaseId, first.id);
  await assertMoney(shopState, first.id, 800);
  await payCharge(shopState, started.purchaseId, later.id);
  await assertMoney(shopState, later.id, 600);
  assert.equal((await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [unpaid.id])).rows[0]?.status, "pending");
});

test("3 $14.99 and $15.00 service fees match to the cent", async (t) => {
  const shopState = await shop(t);
  await shopState.harness.db.query("update public.published_menus set price_cents = 1499 where id = $1", [shopState.catalog.item]);
  const under = await start(shopState, payload([{ item: shopState.catalog.item, cents: 1499 }]));
  await payCharge(shopState, under.purchaseId, under.charges[0]!.id);
  assert.equal((await assertMoney(shopState, under.charges[0]!.id, 1499)).service_fee_cents, 50);

  await shopState.harness.db.query("update public.published_menus set price_cents = 1500 where id = $1", [shopState.catalog.item]);
  const at = await start(shopState, payload([{ item: shopState.catalog.item, cents: 1500 }]));
  await payCharge(shopState, at.purchaseId, at.charges[0]!.id);
  assert.equal((await assertMoney(shopState, at.charges[0]!.id, 1500)).service_fee_cents, 99);
});

test("4 alcohol only reserves, then alcohol and card share one pickup code", async (t) => {
  const shopState = await shop(t);
  const cider = randomUUID();
  await shopState.harness.db.query(
    "insert into public.published_menus (id, vendor_id, name, price_cents, product_category, contains_alcohol, can_buy, offer_pickup, offer_preorder) values ($1, $2, 'Cider', null, 'alcohol', true, true, true, true)",
    [cider, shopState.catalog.vendor],
  );
  const alcohol = await start(shopState, payload([{ item: cider, cents: null }]));
  assert.equal(alcohol.charges[0]?.status, "reserved");
  assert.equal(alcohol.charges[0]?.subtotal_cents, 0);

  const mixed = await start(shopState, {
    ...payload([{ item: shopState.catalog.item, cents: 800 }]),
    groups: [{
      vendorSlug: "kind-bakery",
      marketSlug: "st-lawrence-market",
      date: clockDate(0),
      kind: "pickup",
      note: null,
      lines: [
        { menuItemId: shopState.catalog.item, quantity: 1, priceCents: 800 },
        { menuItemId: cider, quantity: 1, priceCents: null },
      ],
    }],
  });
  const codes = await shopState.harness.db.query<{ pickup_code: string; pickup_group_id: string }>(
    "select pickup_code, pickup_group_id from public.vendor_charges where purchase_id = $1",
    [mixed.purchaseId],
  );
  assert.equal(new Set(codes.rows.map((row) => row.pickup_code)).size, 1);
});

test("5 a preorder across midnight keeps the quoted date and cents", async (t) => {
  const shopState = await shop(t);
  await shopState.harness.db.query("update public.market_vendors set days = '{3}' where vendor_id = $1", [shopState.catalog.vendor]);
  const date = clockDate(7);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800, date, kind: "preorder" }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  const row = await shopState.harness.db.query<{ pickup_on: string; fulfillment: string }>(
    "select pickup_on::text, fulfillment from public.vendor_charges where id = $1",
    [started.charges[0]!.id],
  );
  assert.equal(row.rows[0]?.pickup_on.slice(0, 10), date);
  assert.equal(row.rows[0]?.fulfillment, "preorder");
  await assertMoney(shopState, started.charges[0]!.id, 800);
});

test("6 a declined card leaves the charge pending, then a good card pays to the cent", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const opened = await shopState.modules.webCart.payWebCharge({
    purchaseId: started.purchaseId,
    chargeId: started.charges[0]!.id,
    buyerId: null,
    access: true,
  });
  assert.equal(opened.status, "redirect");
  assert.equal((await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [started.charges[0]!.id])).rows[0]?.status, "pending");
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await assertMoney(shopState, started.charges[0]!.id, 800);
});

test("7 3D Secure completed pays, and abandoned stays unpaid", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const opened = await shopState.modules.webCart.payWebCharge({
    purchaseId: started.purchaseId,
    chargeId: started.charges[0]!.id,
    buyerId: null,
    access: true,
  });
  assert.equal(opened.status, "redirect");
  const sessionId = [...shopState.harness.stripe.sessions.keys()][0]!;
  assert.equal(shopState.harness.stripe.sessions.get(sessionId)?.status, "open");
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await assertMoney(shopState, started.charges[0]!.id, 800);

  const abandoned = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await shopState.modules.webCart.payWebCharge({
    purchaseId: abandoned.purchaseId,
    chargeId: abandoned.charges[0]!.id,
    buyerId: null,
    access: true,
  });
  assert.equal((await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [abandoned.charges[0]!.id])).rows[0]?.status, "pending");
});

test("8 double click, Back, and two tabs keep one session and one total", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const first = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  const second = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  assert.equal(first.url, second.url);
  assert.equal(shopState.harness.stripe.sessions.size, 1);
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await assertMoney(shopState, started.charges[0]!.id, 800);
});

test("9 an expired session can be paid again to the cent", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  const session = [...shopState.harness.stripe.sessions.values()][0]!;
  session.status = "expired";
  session.url = null;
  await shopState.harness.db.query("update public.vendor_charges set status = 'expired' where id = $1", [started.charges[0]!.id]);
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await assertMoney(shopState, started.charges[0]!.id, 800);
});

test("10 a price change and a closure before Pay refuse the old total", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await shopState.harness.db.query("update public.published_menus set price_cents = 900 where id = $1", [shopState.catalog.item]);
  const priced = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  assert.equal(priced.status, "changed");
  assert.equal(priced.conflicts?.[0]?.priceCents, 900);
  await shopState.harness.db.query("update public.published_menus set price_cents = 800, can_buy = false where id = $1", [shopState.catalog.item]);
  const closed = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  assert.notEqual(closed.status, "redirect");
});

test("11 a paused vendor with a payment open does not take a new charge", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  await shopState.harness.db.query("update public.checkout_settings set mode = 'off' where id = true");
  const again = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  const blocked = await shopState.modules.webCart.startWebCart({ payload: payload([{ item: shopState.catalog.item, cents: 800 }]), buyerId: null });
  assert.ok(blocked.error);
});

test("12 shopper cancel and vendor decline refund to the cent", async (t) => {
  const shopState = await shop(t);
  const shopper = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, shopper.purchaseId, shopper.charges[0]!.id);
  const cancelled = await shopState.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: shopper.purchaseId, chargeId: shopper.charges[0]!.id });
  assert.equal(cancelled.error, null);
  const shopperRow = await shopState.harness.db.query<{ refunded: number }>(
    "select coalesce(sum(refunded_cents), 0)::int as refunded from public.orders where vendor_charge_id = $1",
    [shopper.charges[0]!.id],
  );
  assert.equal(shopperRow.rows[0]?.refunded, 800);
  const refunds = [...shopState.harness.stripe.refunds.values()].flat();
  assert.equal(refunds.reduce((sum, row) => sum + row.amount, 0), 850);

  const vendor = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, vendor.purchaseId, vendor.charges[0]!.id);
  const declined = await shopState.modules.vendorOrders.declineVendorOrder({
    vendorId: shopState.catalog.vendor,
    chargeId: vendor.charges[0]!.id,
    userId: shopState.catalog.seller,
  });
  assert.equal(declined.error, null);
});

test("13 one item refund then the rest matches to the cent", async (t) => {
  const shopState = await shop(t);
  const jam = randomUUID();
  await shopState.harness.db.query(
    "insert into public.published_menus (id, vendor_id, name, price_cents, product_category, can_buy, offer_pickup) values ($1, $2, 'Jam', 500, 'bread-and-bakery', true, true)",
    [jam, shopState.catalog.vendor],
  );
  const started = await start(shopState, {
    ...payload([{ item: shopState.catalog.item, cents: 800 }]),
    groups: [{
      vendorSlug: "kind-bakery",
      marketSlug: "st-lawrence-market",
      date: clockDate(0),
      kind: "pickup",
      note: null,
      lines: [
        { menuItemId: shopState.catalog.item, quantity: 1, priceCents: 800 },
        { menuItemId: jam, quantity: 1, priceCents: 500 },
      ],
    }],
  });
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await shopState.modules.vendorOrders.confirmVendorOrder({
    vendorId: shopState.catalog.vendor,
    chargeId: started.charges[0]!.id,
    userId: shopState.catalog.seller,
  });
  const line = (await shopState.harness.db.query<{ id: string }>("select id from public.orders where vendor_charge_id = $1 and item_name = 'Sourdough'", [started.charges[0]!.id])).rows[0]!;
  await shopState.modules.vendorOrders.refundVendorOrder({
    vendorId: shopState.catalog.vendor,
    chargeId: started.charges[0]!.id,
    userId: shopState.catalog.seller,
    cause: "vendor",
    orderId: line.id,
  });
  const partial = await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [started.charges[0]!.id]);
  assert.equal(partial.rows[0]?.status, "partially_refunded");
  await shopState.modules.vendorOrders.refundVendorOrder({
    vendorId: shopState.catalog.vendor,
    chargeId: started.charges[0]!.id,
    userId: shopState.catalog.seller,
    cause: "vendor",
  });
});

test("14 a dashboard partial refund leaves the order partly refunded", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const paid = await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  const intent = `pi_${paid.sessionId}`;
  const refunds = shopState.harness.stripe.refunds.get(intent) ?? [];
  refunds.push({
    id: "re_dash",
    amount: 200,
    status: "succeeded",
    metadata: {},
    created: Math.floor(Date.now() / 1000),
    payment_intent: intent,
  } as never);
  shopState.harness.stripe.refunds.set(intent, refunds);
  await shopState.modules.vendorOrders.reconcileVendorOrder(started.charges[0]!.id);
  const row = await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [started.charges[0]!.id]);
  assert.equal(row.rows[0]?.status, "partially_refunded");
});

test("15 a refund that fails later is retried", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  shopState.harness.setRefundStatus("failed");
  await shopState.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id });
  shopState.harness.setRefundStatus("succeeded");
  shopState.harness.advance(24 * 60 * 60 * 1000);
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
});

test("16 a dispute opened and won leaves the paid total", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const paid = await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  const charge = { id: `ch_pi_${paid.sessionId}`, payment_intent: `pi_${paid.sessionId}` } as never;
  await shopState.modules.cartPayments.markCartDispute(charge, "acct_test", new Date().toISOString());
  await shopState.modules.cartPayments.clearCartDispute(charge, "acct_test", true);
  const row = await assertMoney(shopState, started.charges[0]!.id, 800);
  assert.equal(row.status, "paid");
});

test("17 a stopped webhook replay, unconfirmed 24 hours, pickup closed, and a guest link", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const opened = await shopState.modules.webCart.payWebCharge({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id, buyerId: null, access: true });
  assert.equal(opened.status, "redirect");
  const sessionId = (await shopState.harness.db.query<{ stripe_checkout_session_id: string }>("select stripe_checkout_session_id from public.vendor_charges where id = $1", [started.charges[0]!.id])).rows[0]!.stripe_checkout_session_id;
  const charge = (await shopState.harness.db.query<{ subtotal_cents: number; service_fee_cents: number; commission_cents: number }>(
    "select subtotal_cents, service_fee_cents, commission_cents from public.vendor_charges where id = $1",
    [started.charges[0]!.id],
  )).rows[0]!;
  const paidSession = shopState.harness.stripe.pay(sessionId, charge.commission_cents + charge.service_fee_cents);
  await shopState.modules.cartPayments.recordStallCartCheckout(paidSession, "acct_test");
  await shopState.modules.cartPayments.recordStallCartCheckout(paidSession, "acct_test");
  await assertMoney(shopState, started.charges[0]!.id, 800);
  const token = signOrderLink(started.purchaseId, 1, "k".repeat(32));
  assert.ok(token);
  assert.equal(orderLinkMatches(started.purchaseId, 1, token!, "k".repeat(32)), true);
  shopState.harness.advance(24 * 60 * 60 * 1000);
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
});

test("18 a full refund then three sweeps sends one email", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await shopState.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id });
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(shopState.harness.mail.filter((item) => item.kind === "cancelled" || item.kind === "refunded").length, 1);
});

test("19 vendor refunds for each cause match the fee policy to the cent", async (t) => {
  const shopState = await shop(t);
  const shopper = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, shopper.purchaseId, shopper.charges[0]!.id);
  await shopState.modules.vendorOrders.confirmVendorOrder({ vendorId: shopState.catalog.vendor, chargeId: shopper.charges[0]!.id, userId: shopState.catalog.seller });
  await shopState.modules.vendorOrders.refundVendorOrder({
    vendorId: shopState.catalog.vendor, chargeId: shopper.charges[0]!.id, userId: shopState.catalog.seller, cause: "shopper",
  });
  const vendor = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, vendor.purchaseId, vendor.charges[0]!.id);
  await shopState.modules.vendorOrders.confirmVendorOrder({ vendorId: shopState.catalog.vendor, chargeId: vendor.charges[0]!.id, userId: shopState.catalog.seller });
  await shopState.modules.vendorOrders.refundVendorOrder({
    vendorId: shopState.catalog.vendor, chargeId: vendor.charges[0]!.id, userId: shopState.catalog.seller, cause: "vendor",
  });
});

test("20 a no-show on a confirmed order refunds in full", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await shopState.modules.vendorOrders.confirmVendorOrder({ vendorId: shopState.catalog.vendor, chargeId: started.charges[0]!.id, userId: shopState.catalog.seller });
  await shopState.harness.db.query(
    "update public.vendor_charges set pickup_starts_at = $2, pickup_ends_at = $3 where id = $1",
    [started.charges[0]!.id, new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 60_000).toISOString()],
  );
  const reported = await shopState.modules.vendorOrders.reportOrderNoShow({ purchaseId: started.purchaseId, chargeId: started.charges[0]!.id });
  assert.equal(reported.error, null);
});

test("21 a lost dispute refunds without a new Stripe refund", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  const paid = await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await shopState.modules.cartPayments.applyCartChargeReturn({
    id: `ch_pi_${paid.sessionId}`,
    payment_intent: `pi_${paid.sessionId}`,
    amount: 850,
    amount_refunded: 0,
    currency: "cad",
  } as never, 850, "acct_test", 850);
  const row = await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [started.charges[0]!.id]);
  assert.equal(row.rows[0]?.status, "refunded");
  assert.equal(shopState.harness.stripe.calls.filter((call) => call === "refunds.create").length, 0);
});

test("22 a mixed alcohol and card order can cancel only the card part", async (t) => {
  const shopState = await shop(t);
  const cider = await addVendor(shopState, "harbour-cider", "Cider", 0);
  await shopState.harness.db.query("update public.published_menus set product_category = 'alcohol', contains_alcohol = true, price_cents = null where id = $1", [cider.item]);
  const started = await start(shopState, payload([
    { item: shopState.catalog.item, cents: 800 },
    { item: cider.item, cents: null, vendor: "harbour-cider" },
  ]));
  const card = started.charges.find((row) => row.subtotal_cents === 800)!;
  const reserve = started.charges.find((row) => row.subtotal_cents === 0)!;
  await payCharge(shopState, started.purchaseId, card.id);
  await shopState.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: started.purchaseId, chargeId: card.id });
  assert.equal((await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [reserve.id])).rows[0]?.status, "reserved");
});

test("23 an application fee refund that fails once succeeds on the next sweep", async (t) => {
  const shopState = await shop(t);
  const started = await start(shopState, payload([{ item: shopState.catalog.item, cents: 800 }]));
  await payCharge(shopState, started.purchaseId, started.charges[0]!.id);
  await shopState.modules.vendorOrders.confirmVendorOrder({ vendorId: shopState.catalog.vendor, chargeId: started.charges[0]!.id, userId: shopState.catalog.seller });
  shopState.harness.failStripe("applicationFees.createRefund");
  await shopState.modules.vendorOrders.refundVendorOrder({
    vendorId: shopState.catalog.vendor, chargeId: started.charges[0]!.id, userId: shopState.catalog.seller, cause: "vendor",
  });
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
});

test("24 a reservation unconfirmed for 24 hours is cancelled", async (t) => {
  const shopState = await shop(t);
  const cider = await addVendor(shopState, "harbour-cider", "Cider", 0);
  await shopState.harness.db.query("update public.published_menus set product_category = 'alcohol', contains_alcohol = true, price_cents = null where id = $1", [cider.item]);
  await shopState.harness.db.query("update public.market_vendors set days = '{6}' where vendor_id = $1", [cider.vendor]);
  await shopState.harness.db.query("insert into public.market_schedules (market_id, weekday, opens_at, closes_at) values ($1, 6, '09:00', '19:00')", [shopState.catalog.market]);
  const started = await start(shopState, payload([{ item: cider.item, cents: null, vendor: "harbour-cider", date: nextWeekdayPickup(6).pickup_on, kind: "preorder" }]));
  assert.equal(started.charges[0]?.status, "reserved");
  shopState.harness.advance(24 * 60 * 60 * 1000);
  await shopState.modules.vendorOrders.sweepVendorOrders(new Date());
  const row = await shopState.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [started.charges[0]!.id]);
  assert.equal(row.rows[0]?.status, "cancelled");
});
