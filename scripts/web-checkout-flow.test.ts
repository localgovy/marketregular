import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { before, test, type TestContext } from "node:test";
import { createClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

export { capabilityFlags, CONNECT_PREVIEW_API_VERSION } from "../src/lib/stripe.ts";

const handlerUrl = import.meta.resolve("../src/lib/stall-payments.ts");
const vendorOrdersUrl = import.meta.resolve("../src/lib/vendor-orders.ts");
const cartPaymentsUrl = import.meta.resolve("../src/lib/app-cart-payments.ts");
const boundaries = new Set([
  "next/server",
  "@/lib/app-cart-payments",
  "@/lib/ops-mail",
  "@/lib/order-mail",
  "@/lib/revalidate-directory",
  "@/lib/stripe",
  "@/lib/supabase/admin",
]);
const vendorOrderBoundaries = new Set([
  "@/lib/order-mail",
  "@/lib/stripe",
  "@/lib/supabase/admin",
]);
let handlers: typeof import("../src/lib/stall-payments.ts");
let fixture: Fixture;

before(async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === handlerUrl && boundaries.has(specifier)) {
        return { url: import.meta.url, shortCircuit: true };
      }
      const parent = context.parentURL ?? "";
      if (
        (parent === vendorOrdersUrl || parent === cartPaymentsUrl || parent.includes("/vendor-orders.ts") || parent.includes("/app-cart-payments.ts")) &&
        vendorOrderBoundaries.has(specifier)
      ) {
        return { url: import.meta.url, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    handlers = await import("../src/lib/stall-payments.ts");
    await import("../src/lib/vendor-orders.ts");
    await import("../src/lib/app-cart-payments.ts");
  } finally {
    hooks.deregister();
  }
});

export const createServiceClient = () => fixture.db;
export const getStripe = () => fixture.stripe;
export const after = (callback: () => void) => callback();
export const expirePublishedDirectory = () => {};
export async function sendOrderMail(mail: { kind: string; order: { id: string }; confirmBy: string | null }) {
  fixture.mail.push({ kind: mail.kind, orderId: mail.order.id, confirmBy: mail.confirmBy });
}
export async function sendRefundFailedAlert() {
  fixture.refundAlerts++;
}
function unexpectedIO(): never {
  return assert.fail("Unexpected out-of-scope payment I/O");
}
export {
  unexpectedIO as applyCartChargeReturn,
  unexpectedIO as cartLineRefundCents,
  unexpectedIO as clearCartDispute,
  unexpectedIO as markCartDispute,
};
export async function reconcileOpenCartCheckouts() {
  return 0;
}

const NOW = "2026-12-05T15:15:00.000Z";
const OPENS = "2026-12-05T14:00:00.000Z";
const CLOSES = "2026-12-05T17:00:00.000Z";
const ACCOUNT = "acct_fixture";
const VENDOR = "vendor-fixture";
const OWNER = "owner-fixture";
const ITEM = "item-fixture";
const MARKET = "market-fixture";
type CheckoutInput = Parameters<typeof handlers.startStallCheckout>[0];
type Row = Record<string, unknown>;

function checkoutInput(): CheckoutInput {
  return {
    buyerId: "buyer-fixture",
    email: "buyer@example.invalid",
    attemptId: randomUUID(),
    shownPickupEndsAt: CLOSES,
    sellable: {
      id: ITEM, vendor_id: VENDOR, name: "Fixture jam", price_cents: 500,
      offer_pickup: true, offer_preorder: true, offer_delivery: false, offer_terms: null,
      can_buy: true, vendor_name: "Fixture stall", vendor_slug: VENDOR, stripe_account_id: ACCOUNT,
      image_url: null, product_category: null, reserve: false,
    },
    details: {
      fulfillment: "pickup", quantity: 2, note: null, pickupName: "Buyer",
      marketId: MARKET, marketName: "Fixture market", delivery: null,
    },
  };
}

function defaults() {
  return {
    id: randomUUID(), status: "pending", created_at: new Date().toISOString(),
    stripe_checkout_session_id: null, stripe_payment_intent_id: null, paid_at: null,
    confirmed_at: null, declined_at: null, disputed_at: null, picked_up_at: null, confirm_reminded_at: null,
    vendor_charge_id: null, refunded_cents: 0, service_fee_refunded: false, refund_cause: null,
    refund_fee_work_id: null, refund_pending_at: null, refund_attempt_id: null, refund_fee_attempt: null, web_fee_pending: false,
    web_payment_application_fee_cents: null,
    pickup_starts_at: null, pickup_ends_at: null, web_checkout_expires_at: null,
    web_checkout_request_hash: null,
  };
}

// Only the PostgREST operations needed by these handlers are emulated. The
// actual supabase-js client still serializes and executes every query locally.
function matches(row: Row, column: string, filter: string): boolean {
  if (column === "or" || column === "and") {
    const results = filter.slice(1, -1).split(/,(?![^()]*\))/).map((part) => {
      const group = /^(and|or)(\(.*\))$/.exec(part);
      if (group) return matches(row, group[1], group[2]);
      const dot = part.indexOf(".");
      return matches(row, part.slice(0, dot), part.slice(dot + 1));
    });
    return column === "or" ? results.some(Boolean) : results.every(Boolean);
  }
  const value = column.split(/\.|->>/).reduce<unknown>((object, key) => (object as Row)?.[key], row);
  if (filter.startsWith("not.")) return !matches(row, column, filter.slice(4));
  const dot = filter.indexOf(".");
  const operand = filter.slice(dot + 1);
  switch (filter.slice(0, dot)) {
    case "eq": return value != null && String(value) === operand;
    case "is": return operand === "null" ? value === null : String(value) === operand;
    case "in": return value != null && operand.slice(1, -1).split(",").includes(String(value));
    case "gt": return value != null && String(value) > operand;
    case "lt": return value != null && String(value) < operand;
    case "lte": return value != null && String(value) <= operand;
    default: return assert.fail(`Unexpected PostgREST filter ${column}=${filter}`);
  }
}

type CreateCall = { params: Stripe.Checkout.SessionCreateParams; options: Stripe.RequestOptions };
type FeeCall = {
  p_order_id: string; p_work_id: string | null; p_refunded_cents: number;
  p_service_fee_refunded: boolean; p_refund_cause: string | null; p_percent_cents: number;
  p_flat_cents: number; p_service_fee_cents: number; p_voided: boolean; p_earned_on: string;
};

function rendezvous() {
  const gate = Promise.withResolvers<void>();
  let arrived = 0;
  return async () => {
    if (++arrived === 2) gate.resolve();
    await gate.promise;
  };
}

class Fixture {
  orders: Row[] = [];
  account = {
    vendor_id: VENDOR, stripe_account_id: ACCOUNT, owner_user_id: OWNER,
    card_payments_active: true, payouts_active: true,
  };
  vendor = {
    id: VENDOR, name: "Fixture stall", slug: VENDOR, claimed_by: OWNER, email: null,
    status: "published", selling_approved: true, vendor_stripe_accounts: this.account,
  };
  feeOverride = { vendor_id: VENDOR, intro_bps: 200, standard_bps: 400, flat_cents: 25, intro_until: null };
  schedules = [{ market_id: MARKET, weekday: 6, opens_at: "09:00", closes_at: "12:00", season_start: null, season_end: null }];
  mail: Array<{ kind: string; orderId: string; confirmBy: string | null }> = [];
  feeCalls: FeeCall[] = [];
  ledger = new Map<string, FeeCall>();
  createCalls: CreateCall[] = [];
  sessions = new Map<string, Stripe.Checkout.Session>();
  providerRequests = new Map<string, { call: CreateCall; sessionId: string }>();
  retrieved: string[] = [];
  expired: string[] = [];
  paymentReads: string[] = [];
  failLink = false;
  failInitialFee = false;
  feeAvailable = true;
  actualFeeCents = 95;
  feeRefunded = 0;
  refundRequestKeys = new Set<string>();
  feeRefundRequestKeys = new Set<string>();
  refundsByIntent = new Map<string, Stripe.Refund[]>();
  refundStatus = "succeeded";
  refundCreateError = "";
  refundAlerts = 0;
  payWhileExpiring = "";
  insertConflicts = 0;
  emptyAttemptReads?: () => Promise<void>;
  concurrentCreates?: () => Promise<void>;

  db = createClient("https://checkout-db.invalid", "synthetic-only", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => this.postgrest(new URL(String(input)), init) },
  });

  async postgrest(url: URL, init?: RequestInit) {
    assert.equal(url.origin, "https://checkout-db.invalid");
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    const query = url.searchParams;
    const method = init?.method ?? "GET";
    const body = init?.body == null ? null : JSON.parse(String(init.body));
    if (path === "rpc/record_web_order_fee") {
      const fee = body as FeeCall;
      this.feeCalls.push(fee);
      if (this.failInitialFee) return Response.json({ code: "XX000", message: "Synthetic ledger failure" }, { status: 400 });
      const order = this.orders.find((row) => row.id === fee.p_order_id);
      assert.ok(order?.paid_at && order.vendor_charge_id === null);
      assert.equal(fee.p_work_id, order.refund_fee_work_id);
      assert.equal(fee.p_refunded_cents, order.refunded_cents);
      assert.equal(fee.p_service_fee_refunded, order.service_fee_refunded);
      assert.equal(fee.p_refund_cause, order.refund_cause);
      assert.equal(fee.p_percent_cents + fee.p_flat_cents + fee.p_service_fee_cents,
        fee.p_work_id ? this.actualFeeCents - this.feeRefunded : order.web_payment_application_fee_cents);
      this.ledger.set(fee.p_order_id, fee);
      order.web_fee_pending = false;
      order.refund_fee_work_id = null;
      return Response.json(true);
    }
    if (url.pathname === `/auth/v1/admin/users/${OWNER}`) {
      return Response.json({ user: { email: "owner@example.invalid" } });
    }

    const tables: Record<string, Row[]> = {
      orders: this.orders, vendor_charges: [], vendor_stripe_accounts: [this.account], vendors: [this.vendor],
      vendor_fee_overrides: [this.feeOverride], market_schedules: this.schedules,
      market_vendors: [{ vendor_id: VENDOR, market_id: MARKET, days: [6] }],
      published_stalls: [{ vendor_id: VENDOR, market_id: MARKET }],
      published_markets: [{ id: MARKET, name: "Fixture market" }],
    };
    const rows = tables[path];
    assert.ok(rows, `Unexpected PostgREST table ${path}`);
    if (method === "POST") {
      assert.equal(path, "orders");
      const key = ["buyer_id", "vendor_id", "menu_item_id", "web_checkout_attempt_id"];
      if (this.orders.some((row) => key.every((field) => row[field] === body[field]))) {
        this.insertConflicts++;
        return Response.json({ code: "23505", message: "Duplicate web checkout attempt" }, { status: 409 });
      }
      const row = { ...defaults(), ...body };
      this.orders.push(row);
      return Response.json(row, { status: 201 });
    }

    let matching = rows.filter((row) => [...query].every(([column, filter]) =>
      ["select", "order", "limit"].includes(column) || matches(row, column, filter)));
    if (query.has("order")) {
      assert.equal(query.get("order"), "id.asc");
      matching.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    }
    if (query.has("limit")) matching = matching.slice(0, Number(query.get("limit")));
    if (method === "PATCH") {
      if (this.failLink && path === "orders" && body.stripe_checkout_session_id && !body.status) {
        this.failLink = false;
        return Response.json({ code: "XX000", message: "Synthetic failed session link" }, { status: 400 });
      }
      for (const row of matching) Object.assign(row, body);
      if (!query.has("select")) return new Response(null, { status: 204 });
    } else {
      assert.equal(method, "GET");
      if (path === "orders" && query.has("web_checkout_attempt_id") && !matching.length) {
        await this.emptyAttemptReads?.();
      }
    }
    return Response.json(matching);
  }

  session(id: string) {
    const session = this.sessions.get(id);
    assert.ok(session, `Unknown synthetic Checkout Session: ${id}`);
    return session;
  }

  pay(id: string) {
    const session = this.session(id);
    session.status = "complete";
    session.payment_status = "paid";
    session.payment_intent = `pi_${id}`;
    session.customer_details = { email: "stripe-buyer@example.invalid" } as Stripe.Checkout.Session.CustomerDetails;
    return structuredClone(session);
  }

  charge(intentId: string) {
    const session = this.session(intentId.replace(/^pi_/, ""));
    const refunds = this.refundsByIntent.get(intentId) ?? [];
    return {
      id: `ch_${intentId}`, payment_intent: intentId, amount: session.amount_total, currency: "cad",
      amount_refunded: refunds.reduce((sum, refund) => sum + (refund.status === "succeeded" ? refund.amount : 0), 0),
      paid: true, disputed: false, created: Date.parse(NOW) / 1000, application_fee: "fee_fixture",
    };
  }

  // There is no Stripe client or transport behind this object.
  stripe = {
    v2: { core: { accounts: { retrieve: async (id: string) => {
      assert.equal(id, ACCOUNT);
      return { configuration: { merchant: { capabilities: {
        card_payments: { status: "active" }, stripe_balance: { payouts: { status: "active" } },
      } } } };
    } } } },
    checkout: { sessions: {
      create: async (params: CreateCall["params"], options: CreateCall["options"]) => {
        assert.equal(options.stripeAccount, ACCOUNT);
        assert.ok(options.idempotencyKey);
        const call = structuredClone({ params, options });
        this.createCalls.push(call);
        const prior = this.providerRequests.get(options.idempotencyKey);
        if (prior) {
          assert.deepEqual(call, prior.call, "Stripe replay must use the same request parameters");
          await this.concurrentCreates?.();
          return structuredClone(this.session(prior.sessionId));
        }
        const id = `cs_fixture_${this.sessions.size + 1}`;
        const total = params.line_items?.reduce((sum, item) =>
          sum + (item.quantity ?? 0) * (item.price_data?.unit_amount ?? 0), 0);
        this.sessions.set(id, {
          id, url: `https://checkout.invalid/${id}`, metadata: params.metadata,
          status: "open", payment_status: "unpaid", payment_intent: null,
          currency: "cad", amount_subtotal: total, amount_total: total,
        } as Stripe.Checkout.Session);
        this.providerRequests.set(options.idempotencyKey, { call, sessionId: id });
        await this.concurrentCreates?.();
        return structuredClone(this.session(id));
      },
      retrieve: async (id: string, params: object, options: Stripe.RequestOptions) => {
        assert.deepEqual(options, { stripeAccount: ACCOUNT });
        assert.deepEqual(params, {});
        this.retrieved.push(id);
        return structuredClone(this.session(id));
      },
      expire: async (id: string, params: object, options: Stripe.RequestOptions) => {
        assert.deepEqual(options, { stripeAccount: ACCOUNT });
        assert.deepEqual(params, {});
        this.expired.push(id);
        if (id === this.payWhileExpiring) {
          this.pay(id);
          throw Object.assign(new Error("Synthetic payment won expiration race"), { code: "checkout_session_not_open" });
        }
        const session = this.session(id);
        assert.equal(session.status, "open");
        session.status = "expired";
        session.url = null;
        return structuredClone(session);
      },
    } },
    paymentIntents: { retrieve: async (id: string, params: object, options: Stripe.RequestOptions) => {
      assert.deepEqual(params, { expand: ["latest_charge"] });
      assert.deepEqual(options, { stripeAccount: ACCOUNT });
      const session = this.session(id.replace(/^pi_/, ""));
      assert.equal(session.payment_status, "paid");
      this.paymentReads.push(id);
      return {
        application_fee_amount: this.actualFeeCents,
        latest_charge: this.charge(id),
      };
    } },
    charges: { retrieve: async (id: string) => this.charge(id.replace(/^ch_/, "")) },
    disputes: { list: async function* () {} },
    refunds: {
      list: ({ payment_intent }: { payment_intent: string }) => this.refundsByIntent.get(payment_intent) ?? [],
      create: async (params: Stripe.RefundCreateParams, options: Stripe.RequestOptions) => {
        assert.ok(params.payment_intent && options.idempotencyKey);
        assert.equal(options.stripeAccount, ACCOUNT);
        const refunds = this.refundsByIntent.get(params.payment_intent) ?? [];
        if (this.refundCreateError) throw new Error(this.refundCreateError);
        if (this.refundRequestKeys.has(options.idempotencyKey)) return;
        this.refundRequestKeys.add(options.idempotencyKey);
        const charge = this.charge(params.payment_intent);
        assert.ok(charge.amount);
        this.refundsByIntent.set(params.payment_intent, [...refunds, {
          id: `re_${params.payment_intent}_${refunds.length}`, amount: charge.amount - charge.amount_refunded,
          status: this.refundStatus, metadata: params.metadata, created: Math.floor(Date.now() / 1000),
        } as Stripe.Refund]);
      },
    },
    applicationFees: {
      retrieve: async (id: string) => {
        assert.equal(id, "fee_fixture");
        if (!this.feeAvailable) throw Object.assign(new Error("Synthetic fee is not visible yet"), { code: "resource_missing" });
        return { amount: this.actualFeeCents, amount_refunded: this.feeRefunded };
      },
      createRefund: async (id: string, params: Stripe.ApplicationFeeCreateRefundParams, options: Stripe.RequestOptions) => {
        assert.equal(id, "fee_fixture");
        assert.ok(params.amount && options.idempotencyKey);
        if (this.feeRefundRequestKeys.has(options.idempotencyKey)) return;
        this.feeRefundRequestKeys.add(options.idempotencyKey);
        this.feeRefunded += params.amount;
      },
    },
  };
}

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  fixture = new Fixture();
  return fixture;
}

function onlyOrder(db: Fixture) {
  assert.equal(db.orders.length, 1);
  return db.orders[0];
}

async function openCheckout(input = checkoutInput()) {
  const result = await handlers.startStallCheckout(input);
  assert.equal(result.error, null);
  assert.match(result.url ?? "", /^https:\/\/checkout\.invalid\/cs_fixture_\d+$/);
  return result;
}

test("repeating a linked attempt reuses its order and Checkout Session; changed details cannot reuse it", async (t) => {
  const db = setup(t);
  const input = checkoutInput();
  const opened = await openCheckout(input);
  const order = onlyOrder(db);
  assert.equal(order.web_checkout_attempt_id, input.attemptId);
  assert.equal(order.market_id, MARKET);
  assert.equal(order.pickup_starts_at, OPENS);
  assert.equal(order.pickup_ends_at, CLOSES);
  assert.equal(order.web_checkout_expires_at, CLOSES);
  assert.equal(order.stripe_checkout_session_id, "cs_fixture_1");
  assert.equal(db.createCalls[0]?.params.expires_at, Date.parse(CLOSES) / 1000);
  assert.equal(db.createCalls[0]?.params.client_reference_id, order.id);
  assert.equal(db.createCalls[0]?.options.idempotencyKey, `stall-order-${order.id}`);

  t.mock.timers.setTime(Date.parse(NOW) + 60_000);
  assert.deepEqual(await handlers.startStallCheckout(input), opened);
  const changed = await handlers.startStallCheckout({ ...input, details: { ...input.details, quantity: 3 } });
  assert.match(changed.error ?? "", /different details/i);
  assert.equal(onlyOrder(db), order);
  assert.equal(order.quantity, 2);
  assert.equal(db.createCalls.length, 1);
  assert.deepEqual(db.retrieved, ["cs_fixture_1"]);
});

test("retry after a Stripe session was created but not linked replays the original request snapshot", async (t) => {
  const db = setup(t);
  t.mock.method(console, "error", () => {});
  const input = checkoutInput();
  db.failLink = true;
  assert.match((await handlers.startStallCheckout(input)).error ?? "", /reuse the checkout/i);
  const order = onlyOrder(db);
  assert.equal(order.stripe_checkout_session_id, null);
  assert.equal(db.sessions.size, 1);

  t.mock.timers.setTime(Date.parse(NOW) + 5 * 60_000);
  db.feeOverride.intro_bps = 800;
  await openCheckout({ ...input, email: "changed@example.invalid", sellable: { ...input.sellable, name: "Renamed jam" } });
  assert.equal(onlyOrder(db), order);
  assert.equal(order.stripe_checkout_session_id, "cs_fixture_1");
  assert.equal(db.createCalls.length, 2);
  assert.deepEqual(db.createCalls[1], db.createCalls[0]);
  assert.equal(db.sessions.size, 1);
});

test("concurrent same-attempt starts resolve the draft collision and use one provider session", { timeout: 5000 }, async (t) => {
  const db = setup(t);
  db.emptyAttemptReads = rendezvous();
  db.concurrentCreates = rendezvous();
  const input = checkoutInput();
  const [first, second] = await Promise.all([openCheckout(input), openCheckout(input)]);
  assert.deepEqual(second, first);
  const order = onlyOrder(db);
  assert.equal(db.insertConflicts, 1);
  assert.equal(db.createCalls.length, 2);
  assert.deepEqual(db.createCalls[1], db.createCalls[0]);
  assert.equal(db.createCalls[0]?.options.idempotencyKey, `stall-order-${order.id}`);
  assert.equal(db.sessions.size, 1);
  assert.equal(order.stripe_checkout_session_id, "cs_fixture_1");
});

test("a stale displayed pickup window and a nearly expired unlinked draft cannot open Checkout", async (t) => {
  const db = setup(t);
  const input = checkoutInput();
  db.schedules[0].closes_at = "11:50";
  assert.match((await handlers.startStallCheckout(input)).error ?? "", /pickup window changed or is closing/i);
  assert.equal(db.orders.length, 0);
  assert.equal(db.createCalls.length, 0);

  db.schedules[0].closes_at = "12:00";
  db.failLink = true;
  t.mock.method(console, "error", () => {});
  assert.match((await handlers.startStallCheckout(input)).error ?? "", /reuse the checkout/i);
  const order = onlyOrder(db);
  t.mock.timers.setTime(Date.parse("2026-12-05T16:30:01.000Z"));
  assert.match((await handlers.startStallCheckout(input)).error ?? "", /checkout window is closing/i);
  assert.equal(onlyOrder(db), order);
  assert.equal(db.createCalls.length, 1);
  assert.equal(order.stripe_checkout_session_id, null);
});

test("a paid delivery survives an initial ledger failure; redelivery records the actual fee and sends mail only once", async (t) => {
  const db = setup(t);
  t.mock.method(console, "error", () => {});
  const input = checkoutInput();
  await openCheckout(input);
  const order = onlyOrder(db);
  const paid = db.pay("cs_fixture_1");
  await assert.rejects(handlers.recordStallCheckout(paid, "acct_wrong"), /session mismatch/i);
  assert.equal(order.status, "pending");
  assert.deepEqual(db.paymentReads, []);

  db.actualFeeCents = 63; // Stripe kept less than the requested 95 cents.
  db.failInitialFee = true;
  await assert.rejects(handlers.recordStallCheckout(paid, ACCOUNT), /fee was not recorded/i);
  assert.equal(order.status, "paid");
  assert.equal(order.paid_at, NOW);
  assert.equal(order.stripe_payment_intent_id, paid.payment_intent);
  assert.equal(order.web_fee_pending, true);
  assert.equal(order.web_payment_application_fee_cents, 63);
  assert.equal(db.ledger.size, 0);
  assert.deepEqual(db.mail, [{ kind: "paid", orderId: order.id, confirmBy: CLOSES }]);

  db.failInitialFee = false;
  await handlers.recordStallCheckout(paid, ACCOUNT);
  assert.equal(order.web_fee_pending, false);
  assert.equal(db.ledger.size, 1);
  assert.equal(db.feeCalls.length, 2);
  assert.deepEqual(db.feeCalls[1], db.feeCalls[0]);
  assert.equal(db.feeCalls[1]?.p_percent_cents, 63);
  assert.equal(db.mail.length, 1);
  const retry = await handlers.startStallCheckout(input);
  assert.equal(retry.error, null);
  assert.ok("local" in retry && retry.local);
  assert.ok(retry.url.endsWith(`/vendors/${VENDOR}/orders/${order.id}`));
  assert.equal(db.createCalls.length, 1);
});

test("the deadline sweep retries a paid order whose actual Stripe fee was not visible", async (t) => {
  const db = setup(t);
  t.mock.method(console, "error", () => {});
  await openCheckout();
  const order = onlyOrder(db);
  const paid = db.pay("cs_fixture_1");
  db.feeAvailable = false;
  await assert.rejects(handlers.recordStallCheckout(paid, ACCOUNT), /application fee is not available/i);
  assert.equal(order.status, "paid");
  assert.equal(order.web_fee_pending, true);
  assert.equal(order.web_payment_application_fee_cents, null);
  assert.deepEqual(db.feeCalls, []);

  db.feeAvailable = true;
  db.actualFeeCents = 0;
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(order.web_payment_application_fee_cents, 0);
  assert.equal(order.web_fee_pending, false);
  assert.deepEqual(db.retrieved, [paid.id]);
  assert.deepEqual(db.paymentReads, [paid.payment_intent, paid.payment_intent]);
  assert.equal(db.ledger.size, 1);
  assert.deepEqual(db.feeCalls.map((fee) => [fee.p_percent_cents, fee.p_flat_cents, fee.p_service_fee_cents]), [[0, 0, 0]]);
  assert.equal(db.mail.length, 1);

  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(db.feeCalls.length, 1);
});

test("pausing expires open sessions and stale drafts, but records payment that wins an expiration race", async (t) => {
  const db = setup(t);
  await openCheckout();
  await openCheckout();
  const [unpaid, paying] = db.orders;
  const stale = { ...defaults(), vendor_id: VENDOR, web_checkout_expires_at: "2026-12-05T15:00:00.000Z" };
  const outsideVendor = { ...defaults(), vendor_id: "other-vendor", stripe_checkout_session_id: "cs_other_vendor" };
  db.orders.push(stale, outsideVendor);
  db.vendor.selling_approved = false;
  db.payWhileExpiring = String(paying.stripe_checkout_session_id);

  await handlers.pauseStallCheckouts(VENDOR);
  assert.deepEqual(db.expired.sort(), ["cs_fixture_1", "cs_fixture_2"]);
  assert.equal(db.retrieved.filter((id) => id === db.payWhileExpiring).length, 2);
  assert.equal(unpaid.status, "expired");
  assert.equal(stale.status, "expired");
  assert.equal(outsideVendor.status, "pending");
  assert.equal(paying.status, "paid");
  assert.equal(paying.paid_at, NOW);
  assert.equal(paying.web_fee_pending, false);
  assert.deepEqual([...db.ledger.keys()], [paying.id]);
  assert.deepEqual(db.mail, [{ kind: "paid", orderId: paying.id, confirmBy: CLOSES }]);

  await handlers.pauseStallCheckouts(VENDOR);
  assert.equal(db.expired.length, 2);
  assert.equal(db.mail.length, 1);
});

test("alcohol reservations reuse the local order and never create Stripe payment or fee work", async (t) => {
  const db = setup(t);
  const input = checkoutInput();
  input.sellable.reserve = true;
  const first = await handlers.startStallCheckout(input);
  const replay = await handlers.startStallCheckout(input);
  assert.equal(first.error, null);
  assert.deepEqual(replay, first);
  const order = onlyOrder(db);
  assert.equal(order.status, "reserved");
  assert.equal(order.pickup_ends_at, CLOSES);
  assert.equal(order.service_fee_cents, 0);
  assert.deepEqual(db.createCalls, []);
  assert.deepEqual(db.feeCalls, []);
  assert.deepEqual(db.mail.map((mail) => mail.kind), ["reserved"]);
});

test("a paid preorder needs a pickup time inside the stall's hours before it can be confirmed", async (t) => {
  const db = setup(t);
  const input = checkoutInput();
  input.details.fulfillment = "preorder";
  input.shownPickupEndsAt = null;
  await openCheckout(input);
  const order = onlyOrder(db);
  await handlers.recordStallCheckout(db.pay("cs_fixture_1"), ACCOUNT);
  assert.match((await handlers.confirmStallOrder(VENDOR, String(order.id), OWNER)).error ?? "", /save a pickup time/i);
  assert.match((await handlers.setOrderPickupStart(VENDOR, String(order.id), OWNER, "2026-12-05T12:15")).error ?? "",
    /during this stall’s market hours/i);
  assert.equal((await handlers.setOrderPickupStart(VENDOR, String(order.id), OWNER, "2026-12-05T11:00")).error, null);
  assert.equal(order.pickup_starts_at, "2026-12-05T16:00:00.000Z");
  assert.equal(order.pickup_ends_at, CLOSES);
  assert.equal((await handlers.confirmStallOrder(VENDOR, String(order.id), OWNER)).error, null);
  assert.equal(order.confirmed_at, NOW);
});

for (const cause of ["shopper", "vendor"] as const) {
  test(`confirmed $1 web order refunds the full $1.50 and applies the ${cause} fee policy`, async (t) => {
    const db = setup(t);
    db.actualFeeCents = 79;
    db.feeOverride.intro_bps = 400;
    const input = checkoutInput();
    input.sellable.price_cents = 100;
    input.details.quantity = 1;
    await openCheckout(input);
    const order = onlyOrder(db);
    const paid = db.pay("cs_fixture_1");
    const paymentIntent = String(paid.payment_intent);
    assert.equal(paid.amount_total, 150);
    assert.equal(db.createCalls[0]?.params.payment_intent_data?.application_fee_amount, 79);
    await handlers.recordStallCheckout(paid, ACCOUNT);
    assert.equal((await handlers.confirmStallOrder(VENDOR, String(order.id), OWNER)).error, null);
    assert.equal((await handlers.refundConfirmedStallOrder(VENDOR, String(order.id), OWNER, cause)).error, null);
    assert.equal(order.status, "refunded");
    assert.equal(order.refund_cause, cause);
    assert.equal(order.refunded_cents, 100);
    assert.equal(order.service_fee_refunded, true);
    assert.equal(db.refundsByIntent.get(paymentIntent)?.[0]?.amount, 150);
    assert.equal(db.feeRefunded, 0);
    t.mock.timers.setTime(Date.parse(NOW) + 16 * 60_000);
    await handlers.sweepOrderDeadlines(new Date(), VENDOR);
    assert.equal(db.feeRefunded, cause === "vendor" ? 79 : 50);
    assert.equal(db.ledger.size, 1);
    const fee = db.ledger.get(String(order.id));
    assert.ok(fee);
    assert.equal(fee.p_percent_cents + fee.p_flat_cents + fee.p_service_fee_cents, cause === "vendor" ? 0 : 29);
    assert.equal(fee.p_voided, cause === "vendor");
    await handlers.recordStallCheckout(paid, ACCOUNT);
    await handlers.sweepOrderDeadlines(new Date(), VENDOR);
    assert.equal(db.refundRequestKeys.size, 1);
    assert.equal(db.feeRefundRequestKeys.size, 1);
    assert.equal(db.ledger.size, 1);
  });
}

test("a failed refund after the order was marked refunded reopens it and keeps the retained fee", async (t) => {
  const db = setup(t);
  db.actualFeeCents = 79;
  db.feeOverride.intro_bps = 400;
  const input = checkoutInput();
  input.sellable.price_cents = 100;
  input.details.quantity = 1;
  await openCheckout(input);
  const order = onlyOrder(db);
  const paid = db.pay("cs_fixture_1");
  const paymentIntent = String(paid.payment_intent);
  await handlers.recordStallCheckout(paid, ACCOUNT);
  assert.equal((await handlers.confirmStallOrder(VENDOR, String(order.id), OWNER)).error, null);
  assert.equal((await handlers.refundConfirmedStallOrder(VENDOR, String(order.id), OWNER, "vendor")).error, null);
  assert.equal(order.status, "refunded");
  const refund = db.refundsByIntent.get(paymentIntent)?.[0];
  assert.ok(refund);
  refund.status = "failed";
  refund.charge = `ch_${paymentIntent}`;
  await handlers.applyFailedRefund(refund, ACCOUNT);
  assert.equal(order.status, "paid");
  assert.equal(order.refunded_cents, 0);
  assert.equal(order.service_fee_refunded, false);
  assert.equal(order.refund_cause, null);
  assert.equal(db.feeRefunded, 0);
  const fee = db.ledger.get(String(order.id));
  assert.ok(fee);
  assert.equal(fee.p_voided ? 0 : fee.p_percent_cents + fee.p_flat_cents + fee.p_service_fee_cents, 79);
  t.mock.timers.setTime(Date.parse(NOW) + 16 * 60_000);
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(db.feeRefunded, 0);
  assert.equal(db.refundAlerts, 1);
});

test("a card that can never be refunded reopens the order and lets the sweep finish", async (t) => {
  const db = setup(t);
  db.actualFeeCents = 79;
  db.feeOverride.intro_bps = 400;
  const input = checkoutInput();
  input.sellable.price_cents = 100;
  input.details.quantity = 1;
  await openCheckout(input);
  const order = onlyOrder(db);
  await handlers.recordStallCheckout(db.pay("cs_fixture_1"), ACCOUNT);
  assert.equal((await handlers.confirmStallOrder(VENDOR, String(order.id), OWNER)).error, null);
  db.refundCreateError = "A previous attempt to refund charge ch_fixture to card card_fixture failed";
  assert.match((await handlers.refundConfirmedStallOrder(VENDOR, String(order.id), OWNER, "shopper")).error ?? "", /could not refund/i);
  assert.equal(order.status, "paid");
  await handlers.sweepOrderDeadlines(new Date(Date.now() + 16 * 60 * 1000), VENDOR);
  assert.equal(order.status, "paid");
  assert.equal(order.refunded_cents, 0);
  assert.equal(order.refund_cause, null);
});

test("a missed payment delivery discovered at pickup close is refunded, never confirmed or marked picked up", async (t) => {
  const db = setup(t);
  await openCheckout();
  const order = onlyOrder(db);
  db.pay("cs_fixture_1");
  t.mock.timers.setTime(Date.parse(CLOSES));
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(order.status, "refunded");
  assert.equal(order.confirmed_at, null);
  assert.equal(order.picked_up_at, null);
  assert.equal(db.refundRequestKeys.size, 1);
  assert.equal(db.feeRefunded, 0);
  t.mock.timers.setTime(Date.parse(CLOSES) + 16 * 60_000);
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(db.feeRefunded, db.actualFeeCents);
  assert.deepEqual(db.mail.map((mail) => mail.kind), ["declined"]);
});

test("a partial refund followed by a pending refund never triggers another movement; failure releases the order", async (t) => {
  const db = setup(t);
  await openCheckout();
  const order = onlyOrder(db);
  const paid = db.pay("cs_fixture_1");
  const intentId = String(paid.payment_intent);
  await handlers.recordStallCheckout(paid, ACCOUNT);
  const partial = { id: "re_partial", amount: 200, status: "succeeded", metadata: {} } as Stripe.Refund;
  db.refundsByIntent.set(intentId, [partial]);
  await handlers.applyStallRefund(db.charge(intentId) as Stripe.Charge, ACCOUNT);
  assert.equal(order.status, "partially_refunded");
  assert.equal(order.refunded_cents, 200);
  assert.equal(order.service_fee_refunded, false);

  db.refundStatus = "pending";
  assert.equal((await handlers.declineStallOrder(VENDOR, String(order.id), OWNER)).error, null);
  assert.equal(order.status, "refund_pending");
  const pending = db.refundsByIntent.get(intentId)?.[1];
  assert.ok(pending);
  assert.equal(pending.amount, 850);
  t.mock.timers.setTime(Date.parse(NOW) + 16 * 60_000);
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(order.status, "refund_pending");
  assert.equal(db.refundRequestKeys.size, 1);
  pending.status = "failed";
  await handlers.sweepOrderDeadlines(new Date(), VENDOR);
  assert.equal(order.status, "partially_refunded");
  assert.equal(order.refunded_cents, 200);
  assert.equal(db.refundAlerts, 1);
  assert.equal(db.refundRequestKeys.size, 1);
  assert.equal(db.ledger.size, 1);
});
