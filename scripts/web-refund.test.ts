import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type Stripe from "stripe";
import { webRefundProgress } from "../src/lib/selling.ts";
import {
  chargeRefundFeeReady, readWebRefunds, requestWebRefund, settleWebRefundFee, webRefundDecision, type FeeRefundAttempt,
} from "../src/lib/web-refund.ts";

type Refund = Awaited<ReturnType<typeof readWebRefunds>>[number];
const orderId = "order-a";
const attemptId = "attempt-a";
const context = { accountId: "acct_fixture", paymentIntent: "pi_fixture", orderId, attemptId };

function refund(id: string, status: Stripe.Refund["status"], amount: number, attempt = attemptId): Refund {
  return { id, status, amount, created: 0, metadata: { order_id: orderId, mr_refund_attempt: attempt } };
}

test("a platform fee waits until a succeeded card refund can no longer reverse", () => {
  const now = 1_800_000_000_000;
  const young = Math.floor(now / 1000) - 60;
  const settled = Math.floor((now - 16 * 60_000) / 1000);
  assert.equal(chargeRefundFeeReady([{ status: "succeeded", created: young }], now), false);
  assert.equal(chargeRefundFeeReady([{ status: "succeeded", created: settled }], now), true);
  assert.equal(chargeRefundFeeReady([{ status: "pending", created: settled }], now), false);
  assert.equal(chargeRefundFeeReady([{ status: "failed", created: young }], now), true);
  assert.equal(chargeRefundFeeReady([{ status: null, created: settled }], now), false);
  assert.equal(chargeRefundFeeReady([{ status: "succeeded", created: undefined }], now), false);
});

function decide(refunds: Refund[], chargeRefunded: number, age = 0, attempt: string | null = attemptId) {
  const now = Date.now();
  return webRefundDecision({
    refunds, chargeRefunded, expected: 150, orderId, attemptId: attempt,
    requestedAt: new Date(now - age).toISOString(), now,
  });
}

test("ambiguous response retries the same Stripe request and only counts a settled refund once", async () => {
  let visible = false;
  const writes: unknown[][] = [];
  const stripe = { refunds: {
    async *list(params: Stripe.RefundListParams, options: Stripe.RequestOptions) {
      assert.equal(params.payment_intent, context.paymentIntent);
      assert.equal(options.stripeAccount, context.accountId);
      yield refund("old-failure", "failed", 150, "previous-attempt");
      if (visible) yield refund("settled", "succeeded", 150);
    },
    async create(...args: unknown[]) {
      writes.push(args);
      if (writes.length === 1) throw new Error("transport timeout after capture");
      visible = true;
    },
  } } as unknown as Stripe;
  const read = () => readWebRefunds(stripe, context.paymentIntent, context.accountId);
  assert.equal(decide(await read(), 0).action, "create");
  await assert.rejects(requestWebRefund(stripe, context), /timeout/);
  assert.equal(decide(await read(), 0).action, "create");
  await requestWebRefund(stripe, context);
  assert.deepEqual(writes, [
    [{ payment_intent: context.paymentIntent, metadata: { order_id: orderId, mr_refund_attempt: attemptId } },
      { stripeAccount: context.accountId, idempotencyKey: `web-refund-${orderId}-${attemptId}` }],
    writes[0],
  ]);
  assert.deepEqual(decide(await read(), 150), { settled: 150, action: "complete" });
  assert.deepEqual(decide(await read(), 150), { settled: 150, action: "complete" });
});

test("partial returns and pending, historical, or legacy refunds never release a newer claim", () => {
  const partial = refund("external", "succeeded", 100, "outside");
  const old = refund("old", "failed", 50, "older-attempt");
  assert.deepEqual(decide([partial, old], 100), { settled: 100, action: "create" });
  assert.deepEqual(decide([partial, partial, old], 100), { settled: 100, action: "create" });
  assert.deepEqual(decide([partial, old, refund("in-flight", "pending", 50)], 150), { settled: 100, action: "wait" });
  assert.deepEqual(decide([partial, old], 150), { settled: 100, action: "wait" });
  assert.deepEqual(decide([old], 0, 0, null), { settled: 0, action: "review" });
  assert.deepEqual(decide([old], 0, 23 * 60 * 60 * 1000), { settled: 0, action: "review" });
  assert.deepEqual(decide([partial, old, refund("current", "failed", 50)], 100),
    { settled: 100, action: "release", refundId: "current" });
});

test("a fee-only remainder advances an already fully returned item and duplicate deliveries are no-ops", () => {
  const initial = {
    status: "refund_pending", subtotal: 100, serviceFee: 50, failedCurrentAttempt: false,
    refunded: 0, serviceFeeReturned: false,
  };
  assert.deepEqual(webRefundProgress({ ...initial, verifiedReturn: 100 }), {
    refunded: 100, feeReturned: false, full: false, release: false, status: "refund_pending", amountsChanged: true,
  });
  assert.deepEqual(webRefundProgress({ ...initial, refunded: 100, verifiedReturn: 150 }), {
    refunded: 100, feeReturned: true, full: true, release: true, status: "refunded", amountsChanged: true,
  });
  assert.deepEqual(webRefundProgress({ ...initial, status: "refunded", refunded: 100, serviceFeeReturned: true, verifiedReturn: 150 }), {
    refunded: 100, feeReturned: true, full: true, release: false, status: "refunded", amountsChanged: false,
  });
  assert.deepEqual(webRefundProgress({
    ...initial, status: "refunded", refunded: 100, serviceFeeReturned: true, verifiedReturn: 0, matchVerifiedReturn: true,
  }), {
    refunded: 0, feeReturned: false, full: false, release: false, status: "paid", amountsChanged: true,
  });
});

test("a lost Stripe fee response and then a failed ledger write leave recoverable work", async () => {
  let pending: FeeRefundAttempt | null = null;
  let returned = 0;
  let writes = 0;
  const settle = () => settleWebRefundFee({
    attempt: pending,
    async read() { return { returned, due: 50 - returned }; },
    async start(before, amount) {
      pending = { id: "fee-work", before, amount, at: new Date().toISOString() };
      return pending;
    },
    async send(attempt) {
      writes += 1;
      returned += attempt.amount;
      throw new Error("fee response lost");
    },
    async complete() { pending = null; },
  });
  await assert.rejects(settle(), /fee response lost/);
  assert.ok(pending);
  assert.equal(await settle(), true);
  assert.equal(pending, null);
  // The actual RPC below then fails; the next sweep can re-read the correct
  // Stripe balance without sending another application fee refund.
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table public.orders (
        id uuid primary key, vendor_id uuid, paid_at timestamptz, vendor_charge_id uuid,
        refunded_cents integer, service_fee_refunded boolean, refund_cause text
      );
      create table public.platform_fees (
        vendor_id uuid, order_id uuid unique, percent_cents integer check (percent_cents >= 0),
        flat_cents integer, service_fee_cents integer, voided boolean, collected_on_charge boolean,
        earned_on date
      );
      create table public.vendor_stripe_accounts (vendor_id uuid, card_payments_active boolean);
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261204001635_web_refund_recovery.sql", import.meta.url), "utf8"));
    const order = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const work = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await db.query(`insert into public.orders
      (id, paid_at, refunded_cents, service_fee_refunded, refund_cause, refund_fee_work_id)
      values ($1, now(), 100, true, 'shopper', $2)`, [order, work]);
    const post = (id: string, percent: number) => db.query<{ recorded: boolean }>(
      `select public.record_web_order_fee($1, $2, 100, true, 'shopper', $3, 25, 0, false, current_date) as recorded`,
      [order, id, percent],
    );
    assert.equal((await post(order, 4)).rows[0]?.recorded, false);
    await assert.rejects(post(work, -1), /check constraint/);
    assert.deepEqual((await db.query("select refund_fee_work_id from public.orders")).rows, [{ refund_fee_work_id: work }]);
    assert.equal(await settle(), true);
    assert.equal((await post(work, 4)).rows[0]?.recorded, true);
    assert.equal((await post(work, 5)).rows[0]?.recorded, false);
    assert.deepEqual((await db.query("select refund_fee_work_id from public.orders")).rows, [{ refund_fee_work_id: null }]);
    assert.deepEqual((await db.query("select percent_cents, flat_cents, service_fee_cents from public.platform_fees")).rows,
      [{ percent_cents: 4, flat_cents: 25, service_fee_cents: 0 }]);
    assert.equal(writes, 1);
  } finally {
    await db.close();
  }
});
