import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { loadCartModules, openHarness, seedPaidCatalog, type CartHarness } from "./helpers/cart-harness.ts";
import { clockDate, nextWeekdayPickup, openPickup, todayPickup } from "./helpers/test-clock.ts";

type Paid = {
  harness: CartHarness;
  modules: Awaited<ReturnType<typeof loadCartModules>>;
  catalog: Awaited<ReturnType<typeof seedPaidCatalog>>;
  purchaseId: string;
  chargeId: string;
  lineId: string;
  sessionId: string;
  intentId: string;
};

async function paidOrder(t: TestContext, lines: Array<{ name: string; cents: number }> = [{ name: "Sourdough", cents: 800 }]): Promise<Paid> {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  const fee = subtotal >= 1500 ? 99 : 50;
  const commission = Math.round(subtotal * 0.04) + 25;
  const itemIds = lines.map(() => randomUUID());
  for (const [index, line] of lines.entries()) {
    await harness.db.query(
      "insert into public.published_menus (id, vendor_id, name, price_cents, product_category, can_buy, offer_pickup) values ($1, $2, $3, $4, 'bread-and-bakery', true, true) on conflict (id) do nothing",
      [itemIds[index], catalog.vendor, line.name, line.cents],
    );
  }
  const created = await harness.db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify({
        buyer_id: null,
        guest_email: "guest@example.test",
        pickup_name: "Sam",
        attempt_id: randomUUID(),
        request_hash: randomUUID(),
      }),
      JSON.stringify([{
        vendor_id: catalog.vendor,
        seller_user_id: catalog.seller,
        market_id: catalog.market,
        market_name: "St. Lawrence Market",
        ...todayPickup(),
        pickup_code: "AB12CD",
        pickup_group_id: randomUUID(),
        fulfillment: "pickup",
        status: "pending",
        subtotal_cents: subtotal,
        service_fee_cents: fee,
        commission_cents: commission,
        commission_bps: 400,
        flat_fee_cents: 25,
        stripe_account_id: "acct_test",
        lines: lines.map((line, index) => ({
          menu_item_id: itemIds[index],
          item_name: line.name,
          unit_price_cents: line.cents,
          quantity: 1,
          charge_cents: line.cents,
        })),
      }]),
    ],
  );
  const purchaseId = created.rows[0]!.out_purchase_id;
  const charge = await harness.db.query<{ id: string }>("select id from public.vendor_charges where purchase_id = $1", [purchaseId]);
  const chargeId = charge.rows[0]!.id;
  const stored = await harness.db.query<{ id: string }>("select id from public.orders where vendor_charge_id = $1 order by item_name", [chargeId]);
  const session = await harness.stripe.client.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        ...lines.map((line) => ({ quantity: 1, price_data: { currency: "cad", unit_amount: line.cents, product_data: { name: line.name } } })),
        { quantity: 1, price_data: { currency: "cad", unit_amount: fee, product_data: { name: "Service fee" } } },
      ],
      metadata: { kind: "stall_cart_charge", vendor_charge_id: chargeId, vendor_id: catalog.vendor },
    },
    { stripeAccount: "acct_test", idempotencyKey: `pay-${chargeId}` },
  );
  await harness.db.query(
    "update public.vendor_charges set stripe_checkout_session_id = $2, payment_attempt = 1 where id = $1",
    [chargeId, session.id],
  );
  const paid = harness.stripe.pay(session.id, commission + fee);
  await modules.cartPayments.recordStallCartCheckout(paid, "acct_test");
  return {
    harness,
    modules,
    catalog,
    purchaseId,
    chargeId,
    lineId: stored.rows[0]!.id,
    sessionId: session.id,
    intentId: `pi_${session.id}`,
  };
}

async function chargeRow(order: Paid) {
  const row = await order.harness.db.query<{ status: string; refund_version: number; fee_pending: boolean }>(
    "select status, refund_version, fee_pending from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  return row.rows[0]!;
}

test("a full refund stays refunded after later checks and sends one email", async (t) => {
  const order = await paidOrder(t);
  const cancelled = await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal(cancelled.error, null);
  const first = await chargeRow(order);
  assert.equal(first.status, "refunded");
  const version = first.refund_version;
  for (let index = 0; index < 5; index += 1) await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  for (let index = 0; index < 3; index += 1) await order.modules.vendorOrders.sweepVendorOrders(new Date());
  const later = await chargeRow(order);
  assert.equal(later.status, "refunded");
  assert.equal(later.refund_version, version);
  assert.equal(order.harness.mail.filter((item) => item.kind === "cancelled" || item.kind === "refunded" || item.kind === "declined").length, 1);
  assert.equal(order.harness.stripe.calls.filter((call) => call === "refunds.create").length, 1);
});

test("a two dollar dashboard refund leaves the order partly refunded and confirmable", async (t) => {
  const order = await paidOrder(t);
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  refunds.push({
    id: "re_dash",
    amount: 200,
    status: "succeeded",
    metadata: {},
    created: Math.floor(Date.now() / 1000),
    payment_intent: order.intentId,
  } as never);
  order.harness.stripe.refunds.set(order.intentId, refunds);
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  const row = await chargeRow(order);
  assert.equal(row.status, "partially_refunded");
  const confirmed = await order.modules.vendorOrders.confirmVendorOrder({
    vendorId: order.catalog.vendor,
    chargeId: order.chargeId,
    userId: order.catalog.seller,
  });
  assert.equal(confirmed.error, null);
});

test("a refund that succeeds and later fails returns the order to paid", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  assert.equal(refunds.length, 1);
  refunds[0]!.status = "failed";
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  const row = await order.harness.db.query<{ status: string; refunded: number }>(
    "select c.status, coalesce(sum(o.refunded_cents), 0)::int as refunded from public.vendor_charges c join public.orders o on o.vendor_charge_id = c.id where c.id = $1 group by c.status",
    [order.chargeId],
  );
  assert.equal(row.rows[0]?.status, "paid");
  assert.equal(row.rows[0]?.refunded, 0);
  assert.equal(order.harness.alerts.length, 1);
});

async function confirm(order: Paid) {
  const confirmed = await order.modules.vendorOrders.confirmVendorOrder({
    vendorId: order.catalog.vendor,
    chargeId: order.chargeId,
    userId: order.catalog.seller,
  });
  assert.equal(confirmed.error, null);
}

async function lineIds(order: Paid) {
  const rows = await order.harness.db.query<{ id: string; item_name: string; refunded_cents: number }>(
    "select id, item_name, refunded_cents from public.orders where vendor_charge_id = $1 order by item_name",
    [order.chargeId],
  );
  return rows.rows;
}

function backdateRefunds(order: Paid) {
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  for (const refund of refunds) refund.created = Math.floor(Date.now() / 1000) - 16 * 60;
}

async function feeReturned(order: Paid) {
  const fee = [...order.harness.stripe.fees.values()][0];
  return fee?.amount_refunded ?? 0;
}

test("item refunds stay on their lines and return the service fee only with the last item", async (t) => {
  const order = await paidOrder(t, [
    { name: "Jam", cents: 500 },
    { name: "Sourdough", cents: 800 },
  ]);
  await confirm(order);
  const lines = await lineIds(order);
  const jam = lines.find((line) => line.item_name === "Jam")!;
  const bread = lines.find((line) => line.item_name === "Sourdough")!;
  assert.equal((await order.modules.vendorOrders.refundVendorOrder({
    vendorId: order.catalog.vendor, chargeId: order.chargeId, userId: order.catalog.seller, orderId: jam.id, cause: "vendor",
  })).error, null);
  assert.deepEqual((await lineIds(order)).map((line) => [line.item_name, line.refunded_cents]), [["Jam", 500], ["Sourdough", 0]]);
  assert.equal((await order.modules.vendorOrders.refundVendorOrder({
    vendorId: order.catalog.vendor, chargeId: order.chargeId, userId: order.catalog.seller, orderId: bread.id, cause: "vendor",
  })).error, null);
  const after = await lineIds(order);
  assert.deepEqual(after.map((line) => [line.item_name, line.refunded_cents]), [["Jam", 500], ["Sourdough", 800]]);
  const charge = await order.harness.db.query<{ service_fee_refunded_cents: number; status: string }>(
    "select service_fee_refunded_cents, status from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  assert.equal(charge.rows[0]?.service_fee_refunded_cents, 50);
  assert.equal(charge.rows[0]?.status, "refunded");
  const refundMails = order.harness.mail.filter((item) => item.kind === "refunded");
  assert.deepEqual(refundMails.map((item) => item.refundCents), [500, 1350]);
});

test("120 refunds are all counted", async (t) => {
  const order = await paidOrder(t);
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  for (let index = 0; index < 120; index += 1) {
    refunds.push({
      id: `re_many_${index}`,
      amount: 1,
      status: "succeeded",
      metadata: {},
      created: Math.floor(Date.now() / 1000),
      payment_intent: order.intentId,
    } as never);
  }
  order.harness.stripe.refunds.set(order.intentId, refunds);
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  const row = await order.harness.db.query<{ refunded: number }>(
    "select coalesce(sum(refunded_cents), 0)::int as refunded from public.orders where vendor_charge_id = $1",
    [order.chargeId],
  );
  assert.equal(row.rows[0]?.refunded, 120);
  assert.equal((await chargeRow(order)).status, "partially_refunded");
});

test("a pending refund waits, then settles once", async (t) => {
  const order = await paidOrder(t);
  order.harness.setRefundStatus("pending");
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal((await chargeRow(order)).status, "refund_pending");
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  refunds[0]!.status = "succeeded";
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  assert.equal((await chargeRow(order)).status, "refunded");
  assert.equal(order.harness.mail.filter((item) => item.kind === "cancelled").length, 1);
});

test("a shopper-cause refund keeps the platform fee and a vendor-cause refund returns it", async (t) => {
  const shopper = await paidOrder(t);
  await confirm(shopper);
  await shopper.modules.vendorOrders.refundVendorOrder({
    vendorId: shopper.catalog.vendor, chargeId: shopper.chargeId, userId: shopper.catalog.seller, cause: "shopper",
  });
  backdateRefunds(shopper);
  await shopper.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(await feeReturned(shopper), 50);
  const kept = await shopper.harness.db.query<{ percent_cents: number; flat_cents: number; service_fee_cents: number }>(
    "select percent_cents, flat_cents, service_fee_cents from public.platform_fees where vendor_charge_id = $1",
    [shopper.chargeId],
  );
  assert.equal(Number(kept.rows[0]?.percent_cents), 32);
  assert.equal(Number(kept.rows[0]?.flat_cents), 25);
  assert.equal(Number(kept.rows[0]?.service_fee_cents), 0);

  const vendor = await paidOrder(t);
  await confirm(vendor);
  await vendor.modules.vendorOrders.refundVendorOrder({
    vendorId: vendor.catalog.vendor, chargeId: vendor.chargeId, userId: vendor.catalog.seller, cause: "vendor",
  });
  backdateRefunds(vendor);
  await vendor.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(await feeReturned(vendor), 107);
});

test("a no-show on a confirmed order refunds in full, and a report outside the window is refused", async (t) => {
  const order = await paidOrder(t);
  await confirm(order);
  await order.harness.db.query(
    "update public.vendor_charges set pickup_starts_at = now() - interval '3 hours', pickup_ends_at = now() - interval '1 hour' where id = $1",
    [order.chargeId],
  );
  const outside = await order.modules.vendorOrders.reportOrderNoShow({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal(outside.error, "That report is closed.");
  await order.harness.db.query(
    "update public.vendor_charges set pickup_starts_at = now() - interval '1 hour', pickup_ends_at = now() + interval '1 hour' where id = $1",
    [order.chargeId],
  );
  const reported = await order.modules.vendorOrders.reportOrderNoShow({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal(reported.error, null);
  assert.equal((await chargeRow(order)).status, "refunded");
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  assert.equal(refunds.reduce((sum, refund) => sum + refund.amount, 0), 850);
});

test("a lost dispute refunds the order without a new Stripe refund or a shopper email", async (t) => {
  const order = await paidOrder(t);
  const session = order.harness.stripe.sessions.get(order.sessionId)!;
  await order.modules.cartPayments.applyCartChargeReturn({
    id: `ch_${order.intentId}`,
    payment_intent: order.intentId,
    amount: session.amount_total,
    amount_refunded: 0,
    currency: "cad",
  } as never, 850, "acct_test", 850);
  assert.equal((await chargeRow(order)).status, "refunded");
  assert.equal(order.harness.stripe.calls.filter((call) => call === "refunds.create").length, 0);
  assert.equal(order.harness.mail.filter((item) => item.kind !== "paid").length, 0);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal((await chargeRow(order)).status, "refunded");
  assert.equal(order.harness.stripe.calls.filter((call) => call === "refunds.create").length, 0);
});

test("a failed application fee refund stays pending and the next sweep returns it once", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal(await feeReturned(order), 0);
  backdateRefunds(order);
  order.harness.failStripe("applicationFees.createRefund");
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(await feeReturned(order), 0);
  assert.equal((await chargeRow(order)).fee_pending, true);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(await feeReturned(order), 50);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(await feeReturned(order), 50);
});

test("two reconciles at the same time return the application fee once", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  backdateRefunds(order);
  await Promise.all([
    order.modules.vendorOrders.reconcileVendorOrder(order.chargeId),
    order.modules.vendorOrders.reconcileVendorOrder(order.chargeId),
  ]);
  assert.equal(await feeReturned(order), 50);
});

async function unpaidCharge(t: TestContext) {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  const created = await harness.db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify({ buyer_id: null, guest_email: "guest@example.test", pickup_name: "Sam", attempt_id: randomUUID(), request_hash: randomUUID() }),
      JSON.stringify([{
        vendor_id: catalog.vendor,
        seller_user_id: catalog.seller,
        market_id: catalog.market,
        market_name: "St. Lawrence Market",
        ...openPickup(),
        pickup_code: "AB12CD",
        pickup_group_id: randomUUID(),
        fulfillment: "pickup",
        status: "pending",
        subtotal_cents: 800,
        service_fee_cents: 50,
        commission_cents: 57,
        commission_bps: 400,
        flat_fee_cents: 25,
        stripe_account_id: "acct_test",
        lines: [{ menu_item_id: catalog.item, item_name: "Sourdough", unit_price_cents: 800, quantity: 1, charge_cents: 800 }],
      }]),
    ],
  );
  const purchaseId = created.rows[0]!.out_purchase_id;
  const chargeId = (await harness.db.query<{ id: string }>("select id from public.vendor_charges where purchase_id = $1", [purchaseId])).rows[0]!.id;
  return { harness, modules, catalog, purchaseId, chargeId };
}

test("a double Pay click opens one Checkout Session", async (t) => {
  const order = await unpaidCharge(t);
  const first = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  const second = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(first.status, "redirect");
  assert.equal(second.status, "redirect");
  assert.equal(first.url, second.url);
  assert.equal(order.harness.stripe.sessions.size, 1);
});

test("a crash after Stripe creates a session still returns that session", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.failNext("PATCH vendor_charges");
  const failed = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(failed.status, "error");
  const again = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  assert.equal(order.harness.stripe.sessions.size, 1);
});

test("an expired unlinked session starts attempt 2 with a new key", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.failNext("PATCH vendor_charges");
  const first = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(first.status, "error");
  const session = [...order.harness.stripe.sessions.values()][0]!;
  session.status = "expired";
  session.url = null;
  const again = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  const attempt = await order.harness.db.query<{ payment_attempt: number }>("select payment_attempt from public.vendor_charges where id = $1", [order.chargeId]);
  assert.equal(attempt.rows[0]?.payment_attempt, 2);
  assert.equal(order.harness.stripe.sessions.size, 2);
});

test("payment that wins a race with expiry is recorded", async (t) => {
  const order = await unpaidCharge(t);
  const started = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(started.status, "redirect");
  const session = [...order.harness.stripe.sessions.values()][0]!;
  order.harness.stripe.pay(session.id, 107);
  await order.modules.cartPayments.expireCartChargeSession(order.chargeId, session.id);
  const row = await order.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [order.chargeId]);
  assert.equal(row.rows[0]?.status, "paid");
});

test("a card line with no price is a price conflict", async (t) => {
  const order = await unpaidCharge(t);
  const quoted = await order.modules.webCart.quoteWebCart({
    attemptId: randomUUID(),
    pickupName: "Sam",
    email: "guest@example.test",
    groups: [{
      vendorSlug: "kind-bakery",
      marketSlug: "st-lawrence-market",
      date: clockDate(0),
      kind: "pickup",
      note: null,
      lines: [{ menuItemId: order.catalog.item, quantity: 1, priceCents: null }],
    }],
  });
  assert.equal(quoted.conflicts[0]?.reason, "price");
  assert.equal(quoted.conflicts[0]?.marketSlug, "st-lawrence-market");
});

test("a reservation gets one reminder at 18 hours and closes at 24", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  const created = await harness.db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify({ buyer_id: null, guest_email: "guest@example.test", pickup_name: "Sam", attempt_id: randomUUID(), request_hash: randomUUID() }),
      JSON.stringify([{
        vendor_id: catalog.vendor, seller_user_id: catalog.seller, market_id: catalog.market, market_name: "St. Lawrence Market",
        ...nextWeekdayPickup(6), pickup_code: "AB12CD", pickup_group_id: randomUUID(), fulfillment: "preorder",
        status: "reserved", subtotal_cents: 0, service_fee_cents: 0, commission_cents: 0, commission_bps: 400, flat_fee_cents: 25,
        stripe_account_id: null,
        lines: [{ menu_item_id: catalog.item, item_name: "Cider", unit_price_cents: 0, quantity: 1, charge_cents: 0 }],
      }]),
    ],
  );
  const chargeId = (await harness.db.query<{ id: string }>("select id from public.vendor_charges where purchase_id = $1", [created.rows[0]!.out_purchase_id])).rows[0]!.id;
  await harness.db.query("update public.vendor_charges set created_at = $2 where id = $1", [chargeId, new Date().toISOString()]);
  harness.advance(18 * 60 * 60 * 1000);
  await modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(harness.mail.filter((item) => item.kind === "reminder").length, 1);
  harness.advance(30 * 60 * 1000);
  await modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(harness.mail.filter((item) => item.kind === "reminder").length, 1);
  harness.advance(5.5 * 60 * 60 * 1000);
  await modules.vendorOrders.sweepVendorOrders(new Date());
  const row = await harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "cancelled");
});

test("500 finished orders do not make the sweep read every charge", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  for (let index = 0; index < 500; index += 1) {
    const purchase = await harness.db.query<{ id: string }>(
      "insert into public.purchases (guest_email, source) values ('guest@example.test', 'web') returning id",
    );
    await harness.db.query(
      "insert into public.vendor_charges (purchase_id, vendor_id, status, subtotal_cents, confirmed_at, paid_at) values ($1, $2, 'paid', 800, now(), now())",
      [purchase.rows[0]!.id, catalog.vendor],
    );
  }
  const before = harness.dbRequests.length;
  await modules.vendorOrders.sweepVendorOrders(new Date());
  const reads = harness.dbRequests.slice(before).filter((item) => item.startsWith("GET /rest/v1/vendor_charges"));
  assert.ok(reads.length <= 5, reads.join("\n"));
});

test("a failed database write during Pay still records the payment after the webhook is replayed", async (t) => {
  for (const target of ["PATCH vendor_charges", "rpc:begin_cart_payment"]) {
    const order = await unpaidCharge(t);
    order.harness.failNext(target);
    await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
    const session = [...order.harness.stripe.sessions.values()].find((row) => row.status === "open") ?? [...order.harness.stripe.sessions.values()][0];
    if (!session) continue;
    const paid = order.harness.stripe.pay(session.id, 107);
    await order.harness.db.query(
      "update public.vendor_charges set stripe_checkout_session_id = coalesce(stripe_checkout_session_id, $2) where id = $1",
      [order.chargeId, session.id],
    );
    await order.modules.cartPayments.recordStallCartCheckout(paid, "acct_test");
    await order.modules.cartPayments.recordStallCartCheckout(paid, "acct_test");
    const row = await order.harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [order.chargeId]);
    assert.equal(row.rows[0]?.status, "paid", target);
  }
});

test("a failed refund is retried at most once a day", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  refunds[0]!.status = "failed";
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  const creates = order.harness.stripe.calls.filter((call) => call === "refunds.create").length;
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(order.harness.stripe.calls.filter((call) => call === "refunds.create").length, creates);
});

test("a paid webhook replayed after a refund leaves the fee ledger unchanged", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  backdateRefunds(order);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  const before = await order.harness.db.query("select percent_cents, flat_cents, service_fee_cents, voided from public.platform_fees where vendor_charge_id = $1", [order.chargeId]);
  const session = order.harness.stripe.sessions.get(order.sessionId)!;
  await order.modules.cartPayments.recordStallCartCheckout(session, "acct_test");
  const after = await order.harness.db.query("select percent_cents, flat_cents, service_fee_cents, voided from public.platform_fees where vendor_charge_id = $1", [order.chargeId]);
  assert.deepEqual(after.rows, before.rows);
});

test("two Pay clicks at once both return the same open session", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.delayStripe(20);
  const [first, second] = await Promise.all([
    order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true }),
    order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true }),
  ]);
  assert.equal(first.status, "redirect");
  assert.equal(second.status, "redirect");
  assert.equal(first.url, second.url);
  assert.equal(order.harness.stripe.sessions.size, 1);
  const session = [...order.harness.stripe.sessions.values()][0]!;
  assert.equal(session.status, "open");
  assert.equal(first.url, session.url);
});

test("a failed link write then Pay again returns an open session", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.failWrite("vendor_charges");
  const failed = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(failed.status, "error");
  const again = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  const session = [...order.harness.stripe.sessions.values()].find((row) => row.url === again.url);
  assert.equal(session?.status, "open");
});

test("a lost create response then Pay again still uses one session", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.loseNextCreate();
  const failed = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(failed.status, "error");
  const again = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  assert.equal(order.harness.stripe.sessions.size, 1);
  const session = [...order.harness.stripe.sessions.values()][0]!;
  assert.equal(session.status, "open");
  assert.equal(again.url, session.url);
});

test("a sweep between begin and link on a 3-hour-old order still lets Pay succeed", async (t) => {
  const order = await unpaidCharge(t);
  await order.harness.db.query(
    "update public.vendor_charges set created_at = $2 where id = $1",
    [order.chargeId, new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()],
  );
  order.harness.delayStripe(80);
  const paying = order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  for (let step = 0; step < 40; step += 1) {
    const row = await order.harness.db.query<{ checkout_expires_at: string | null; stripe_checkout_session_id: string | null }>(
      "select checkout_expires_at, stripe_checkout_session_id from public.vendor_charges where id = $1",
      [order.chargeId],
    );
    if (row.rows[0]?.checkout_expires_at && !row.rows[0]?.stripe_checkout_session_id) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  const paid = await paying;
  assert.equal(paid.status, "redirect");
  const session = [...order.harness.stripe.sessions.values()][0];
  assert.equal(session?.status, "open");
  assert.equal(paid.url, session?.url);
});

test("a refund saved before the email is claimed is sent once by the next sweep", async (t) => {
  const order = await paidOrder(t);
  order.harness.failMail();
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  assert.equal((await chargeRow(order)).status, "refunded");
  assert.equal(order.harness.mail.filter((item) => item.kind === "cancelled" || item.kind === "refunded" || item.kind === "declined").length, 0);
  order.harness.advance(11 * 60 * 1000);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(order.harness.mail.filter((item) => item.kind === "cancelled" || item.kind === "refunded" || item.kind === "declined").length, 1);
});

test("a paid email that fails once is sent by the next sweep, once per recipient", async (t) => {
  const order = await unpaidCharge(t);
  const started = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(started.status, "redirect");
  const session = [...order.harness.stripe.sessions.values()][0]!;
  order.harness.failMail();
  const paid = order.harness.stripe.pay(session.id, 107);
  await order.modules.cartPayments.recordStallCartCheckout(paid, "acct_test");
  assert.equal(order.harness.mail.filter((item) => item.kind === "paid").length, 0);
  order.harness.advance(11 * 60 * 1000);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(order.harness.mail.filter((item) => item.kind === "paid").length, 1);
});

test("a vendor decline whose refund fails is retried after 24 hours and settles", async (t) => {
  const order = await paidOrder(t);
  order.harness.setRefundStatus("failed");
  const declined = await order.modules.vendorOrders.declineVendorOrder({
    vendorId: order.catalog.vendor,
    chargeId: order.chargeId,
    userId: order.catalog.seller,
  });
  assert.equal(declined.error, null);
  const waiting = await order.harness.db.query<{ status: string; declined_at: string | null }>(
    "select status, declined_at from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  assert.equal(waiting.rows[0]?.status, "paid");
  assert.ok(waiting.rows[0]?.declined_at);
  order.harness.setRefundStatus("succeeded");
  order.harness.advance(24 * 60 * 60 * 1000);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal((await chargeRow(order)).status, "refunded");
});

test("two different refund failures send two alerts, and success clears the failure mark", async (t) => {
  const order = await paidOrder(t);
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  refunds[0]!.status = "failed";
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  assert.equal(order.harness.alerts.length, 1);
  order.harness.setRefundStatus("failed");
  await order.modules.vendorOrders.cancelPurchaseOrder({ purchaseId: order.purchaseId, chargeId: order.chargeId });
  const later = order.harness.stripe.refunds.get(order.intentId) ?? [];
  for (const refund of later) {
    if (refund.status !== "failed") refund.status = "failed";
  }
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  assert.equal(order.harness.alerts.length, 2);
  const newest = later[later.length - 1];
  if (newest) newest.status = "succeeded";
  await order.modules.vendorOrders.reconcileVendorOrder(order.chargeId);
  const mark = await order.harness.db.query<{ refund_failed_at: string | null; status: string }>(
    "select refund_failed_at, status from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  assert.equal(mark.rows[0]?.status, "refunded");
  assert.equal(mark.rows[0]?.refund_failed_at, null);
});

test("a seller change does not expire a session another request already linked", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.delayStripe(40);
  const paying = order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  for (let step = 0; step < 40; step += 1) {
    if (order.harness.stripe.sessions.size > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await order.harness.db.query("update public.vendor_stripe_accounts set owner_user_id = $2 where vendor_id = $1", [order.catalog.vendor, randomUUID()]);
  const result = await paying;
  const linked = await order.harness.db.query<{ stripe_checkout_session_id: string | null }>(
    "select stripe_checkout_session_id from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  if (linked.rows[0]?.stripe_checkout_session_id) {
    const session = order.harness.stripe.sessions.get(linked.rows[0].stripe_checkout_session_id);
    assert.equal(session?.status, "open");
  } else {
    assert.equal(result.status, "error");
  }
});

test("a changed Stripe request starts a new attempt", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.loseNextCreate();
  const failed = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(failed.status, "error");
  await order.harness.db.query("update public.orders set buyer_email = 'other@example.test' where vendor_charge_id = $1", [order.chargeId]);
  const again = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(again.status, "redirect");
  const attempt = await order.harness.db.query<{ payment_attempt: number }>("select payment_attempt from public.vendor_charges where id = $1", [order.chargeId]);
  assert.equal(attempt.rows[0]?.payment_attempt, 2);
  const session = [...order.harness.stripe.sessions.values()].find((row) => row.url === again.url);
  assert.equal(session?.status, "open");
});

test("a checkout settings read failure returns a plain message", async (t) => {
  const order = await unpaidCharge(t);
  order.harness.failNext("checkout_settings");
  const result = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(result.url, null);
  assert.ok(result.error);
});

test("a capability failure returns a plain message", async (t) => {
  const order = await unpaidCharge(t);
  (order.harness as typeof order.harness & { cardsOff?: boolean }).cardsOff = true;
  const result = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(result.status, "error");
  assert.equal(result.error, "This vendor cannot take a card yet.");
});

test("a repeat submit returns the same order after a price change", async (t) => {
  const order = await unpaidCharge(t);
  const attemptId = randomUUID();
  const payload = {
    attemptId,
    pickupName: "Sam",
    email: "guest@example.test",
    groups: [{
      vendorSlug: "kind-bakery",
      marketSlug: "st-lawrence-market",
      date: clockDate(0),
      kind: "pickup",
      note: null,
      lines: [{ menuItemId: order.catalog.item, quantity: 1, priceCents: 800 }],
    }],
  };
  const first = await order.modules.webCart.startWebCart({ payload, buyerId: null });
  assert.ok(first.purchaseId);
  await order.harness.db.query("update public.published_menus set price_cents = 900 where id = $1", [order.catalog.item]);
  const second = await order.modules.webCart.startWebCart({
    payload: { ...payload, groups: [{ ...payload.groups[0]!, lines: [{ menuItemId: order.catalog.item, quantity: 1, priceCents: 900 }] }] },
    buyerId: null,
  });
  assert.equal(second.purchaseId, first.purchaseId);
  assert.equal(second.error, null);
});

test("one failed recipient does not resend the recipient who already got the mail", async (t) => {
  const order = await unpaidCharge(t);
  const started = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(started.status, "redirect");
  const session = [...order.harness.stripe.sessions.values()][0]!;
  (order.harness as typeof order.harness & { failRecipient?: string | null }).failRecipient = "stall@example.test";
  await order.modules.cartPayments.recordStallCartCheckout(order.harness.stripe.pay(session.id, 107), "acct_test");
  (order.harness as typeof order.harness & { failRecipient?: string | null }).failRecipient = null;
  order.harness.advance(11 * 60 * 1000);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  const paid = order.harness.mail.filter((item) => item.kind === "paid");
  assert.equal(paid.length, 1);
});

test("a late payment on a cancelled order sends no paid email", async (t) => {
  const order = await unpaidCharge(t);
  const started = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(started.status, "redirect");
  await order.harness.db.query("update public.vendor_charges set status = 'cancelled' where id = $1", [order.chargeId]);
  await order.harness.db.query("update public.orders set status = 'cancelled' where vendor_charge_id = $1", [order.chargeId]);
  const session = [...order.harness.stripe.sessions.values()][0]!;
  await order.modules.cartPayments.recordStallCartCheckout(order.harness.stripe.pay(session.id, 107), "acct_test");
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(order.harness.mail.filter((item) => item.kind === "paid").length, 0);
});

test("an item refund failure alerts and is not retried", async (t) => {
  const order = await paidOrder(t, [
    { name: "Jam", cents: 500 },
    { name: "Sourdough", cents: 800 },
  ]);
  await confirm(order);
  const lines = await lineIds(order);
  const jam = lines.find((line) => line.item_name === "Jam")!;
  order.harness.setRefundStatus("failed");
  await order.modules.vendorOrders.refundVendorOrder({
    vendorId: order.catalog.vendor, chargeId: order.chargeId, userId: order.catalog.seller, orderId: jam.id, cause: "vendor",
  });
  assert.equal(order.harness.alerts.length, 1);
  const retry = await order.harness.db.query<{ refund_retry_at: string | null }>(
    "select refund_retry_at from public.vendor_charges where id = $1",
    [order.chargeId],
  );
  assert.equal(retry.rows[0]?.refund_retry_at, null);
  const creates = order.harness.stripe.calls.filter((call) => call === "refunds.create").length;
  order.harness.advance(24 * 60 * 60 * 1000);
  await order.modules.vendorOrders.sweepVendorOrders(new Date());
  assert.equal(order.harness.stripe.calls.filter((call) => call === "refunds.create").length, creates);
});

test("mixed vendor and shopper refunds match to the cent", async (t) => {
  const order = await paidOrder(t, [
    { name: "Jam", cents: 500 },
    { name: "Sourdough", cents: 800 },
  ]);
  await confirm(order);
  const lines = await lineIds(order);
  const jam = lines.find((line) => line.item_name === "Jam")!;
  const bread = lines.find((line) => line.item_name === "Sourdough")!;
  await order.modules.vendorOrders.refundVendorOrder({
    vendorId: order.catalog.vendor, chargeId: order.chargeId, userId: order.catalog.seller, orderId: jam.id, cause: "vendor",
  });
  await order.modules.vendorOrders.refundVendorOrder({
    vendorId: order.catalog.vendor, chargeId: order.chargeId, userId: order.catalog.seller, orderId: bread.id, cause: "shopper",
  });
  const refunds = order.harness.stripe.refunds.get(order.intentId) ?? [];
  const stripeTotal = refunds.filter((refund) => refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
  const ledger = await order.harness.db.query<{ refunded: number; fee: number }>(
    "select coalesce(sum(refunded_cents), 0)::int as refunded, (select service_fee_refunded_cents from public.vendor_charges where id = $1) as fee from public.orders where vendor_charge_id = $1",
    [order.chargeId],
  );
  assert.equal(stripeTotal, Number(ledger.rows[0]?.refunded) + Number(ledger.rows[0]?.fee));
  assert.equal(stripeTotal, 1350);
});

test("a paused item conflict names the market", async (t) => {
  const order = await unpaidCharge(t);
  await order.harness.db.query("update public.checkout_settings set mode = 'off' where id = true");
  const result = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(result.status, "closed");
  await order.harness.db.query("update public.checkout_settings set mode = 'open' where id = true");
  await order.harness.db.query("update public.published_menus set can_buy = false where id = $1", [order.catalog.item]);
  const changed = await order.modules.webCart.payWebCharge({ purchaseId: order.purchaseId, chargeId: order.chargeId, buyerId: null, access: true });
  assert.equal(changed.status, "changed");
  assert.equal(changed.conflicts?.[0]?.marketSlug, "st-lawrence-market");
});

