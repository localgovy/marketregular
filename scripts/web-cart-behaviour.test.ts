import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type Stripe from "stripe";
import { checkoutAllowsVendor } from "../src/lib/checkout-mode.ts";
import { cartRefundState } from "../src/lib/vendor-order-refund.ts";
import { cartCheckoutIdentifier } from "../src/lib/cart-checkout-id.ts";
import { readWebRefunds } from "../src/lib/web-refund.ts";
import { restoreTestClock, todayPickup, startTestClock } from "./helpers/test-clock.ts";

const FILES = [
  "supabase/migrations/20261230010000_web_cart_checkout.sql",
  "supabase/migrations/20261230020000_checkout_settings.sql",
  "supabase/migrations/20261230050000_checkout_mail_limits.sql",
];

async function apply(db: PGlite) {
  for (const file of FILES) {
    const sql = (await readFile(new URL(`../${file}`, import.meta.url), "utf8")).replaceAll("notify pgrst, 'reload schema';", "");
    await db.exec(sql);
  }
}

async function database(t: TestContext) {
  startTestClock();
  const db = new PGlite();
  t.after(async () => {
    await db.close();
    restoreTestClock();
  });
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema if not exists auth;
    create table auth.session (role text not null, uid uuid);
    insert into auth.session (role, uid) values ('service_role', null);
    create function auth.role() returns text language sql stable as $$ select role from auth.session $$;
    create table public.profiles (id uuid primary key);
    create table public.markets (id uuid primary key);
    create table public.vendors (id uuid primary key, claimed_by uuid);
    create table public.purchases (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid references public.profiles (id) on delete restrict,
      created_at timestamptz not null default now()
    );
    create table public.vendor_charges (
      id uuid primary key default gen_random_uuid(),
      purchase_id uuid not null references public.purchases (id) on delete restrict,
      vendor_id uuid not null references public.vendors (id) on delete restrict,
      status text not null default 'pending',
      subtotal_cents integer not null default 0,
      service_fee_cents integer not null default 0,
      commission_cents integer not null default 0,
      commission_bps integer not null default 400,
      flat_fee_cents integer not null default 0,
      service_fee_refunded boolean not null default false,
      stripe_account_id text,
      stripe_checkout_session_id text,
      stripe_payment_intent_id text,
      paid_at timestamptz,
      created_at timestamptz not null default now(),
      constraint vendor_charges_status_check
        check (status in ('pending', 'paid', 'expired', 'reserved', 'refunded', 'partially_refunded', 'cancelled'))
    );
    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid,
      vendor_id uuid not null,
      seller_user_id uuid,
      menu_item_id uuid,
      item_name text not null default 'Item',
      unit_price_cents integer not null default 100,
      quantity integer not null default 1,
      charge_cents integer not null default 100,
      fulfillment text not null default 'pickup',
      fulfillment_note text,
      pickup_name text,
      market_name text,
      market_id uuid,
      terms_snapshot text,
      buyer_email text,
      vendor_charge_id uuid,
      purchase_id uuid,
      stripe_account_id text,
      status text not null default 'pending',
      paid_at timestamptz,
      refunded_cents integer not null default 0,
      confirmed_at timestamptz,
      declined_at timestamptz,
      disputed_at timestamptz,
      ready_at timestamptz,
      picked_up_at timestamptz,
      pickup_starts_at timestamptz,
      pickup_ends_at timestamptz,
      refund_cause text,
      service_fee_cents integer not null default 0,
      commission_cents integer not null default 0,
      commission_bps integer not null default 400,
      flat_fee_cents integer not null default 0,
      created_at timestamptz not null default now()
    );
    create table public.platform_fees (
      vendor_id uuid not null,
      order_id uuid,
      vendor_charge_id uuid,
      percent_cents integer not null,
      flat_cents integer not null,
      service_fee_cents integer not null default 0,
      voided boolean not null default false,
      collected_on_charge boolean not null default false,
      earned_on date not null
    );
    create unique index platform_fees_vendor_charge_key
      on public.platform_fees (vendor_charge_id)
      where vendor_charge_id is not null;
    create table public.mail_sends (
      id bigint generated always as identity primary key,
      kind text not null,
      key_hash text not null,
      created_at timestamptz not null default now()
    );
    alter table public.mail_sends add constraint mail_sends_kind_check
      check (kind = any (array['claim'::text, 'invite'::text]));
    grant select, insert, update, delete on public.purchases, public.vendor_charges, public.orders, public.platform_fees, public.mail_sends to service_role;
  `);
  await apply(db);
  return db;
}

function purchaseJson(attempt: string, hash = "hash-a") {
  return {
    buyer_id: null,
    guest_email: "guest@example.test",
    pickup_name: "Sam",
    attempt_id: attempt,
    request_hash: hash,
  };
}

function groupJson(vendor: string, seller: string, market: string, item: string, status = "pending") {
  return {
    vendor_id: vendor,
    seller_user_id: seller,
    market_id: market,
    market_name: "Fixture market",
    ...todayPickup(),
    pickup_code: "AB12CD",
    pickup_group_id: randomUUID(),
    fulfillment: "pickup",
    fulfillment_note: null,
    status,
    subtotal_cents: status === "reserved" ? 0 : 800,
    service_fee_cents: status === "reserved" ? 0 : 50,
    commission_cents: status === "reserved" ? 0 : 57,
    commission_bps: 400,
    flat_fee_cents: 25,
    stripe_account_id: status === "reserved" ? null : "acct_test",
    lines: [{
      menu_item_id: item,
      item_name: status === "reserved" ? "Cider" : "Sourdough",
      unit_price_cents: status === "reserved" ? 0 : 800,
      quantity: 1,
      charge_cents: status === "reserved" ? 0 : 800,
      terms_snapshot: null,
    }],
  };
}

async function seedCharge(db: PGlite, status = "pending") {
  const seller = randomUUID();
  const vendor = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2)", [vendor, seller]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const created = await db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [JSON.stringify(purchaseJson(randomUUID())), JSON.stringify([groupJson(vendor, seller, market, randomUUID(), status)])],
  );
  const charge = await db.query<{ id: string }>(
    "select id from public.vendor_charges where purchase_id = $1",
    [created.rows[0]?.out_purchase_id],
  );
  return { vendor, seller, chargeId: charge.rows[0]!.id, purchaseId: created.rows[0]!.out_purchase_id };
}

test("refused checkout: settings off never allows a vendor", () => {
  assert.equal(checkoutAllowsVendor({ mode: "off", testVendorIds: [] }, randomUUID()), false);
});

test("double Pay click reuses the same attempt and expiry", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  const expiry = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const first = await db.query<{ attempt: number; expires_at: string; session_id: string | null }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, expiry],
  );
  const second = await db.query<{ attempt: number; expires_at: string; session_id: string | null }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, new Date(Date.now() + 90 * 60 * 1000).toISOString()],
  );
  assert.equal(first.rows[0]?.attempt, 1);
  assert.equal(second.rows[0]?.attempt, 1);
  assert.equal(new Date(second.rows[0]!.expires_at).toISOString(), new Date(first.rows[0]!.expires_at).toISOString());
});

test("a crash after Stripe creates a session still returns that session", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  const expiry = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  await db.query("select * from public.begin_cart_payment($1, $2)", [chargeId, expiry]);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_live' where id = $1", [chargeId]);
  const again = await db.query<{ attempt: number; session_id: string | null }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, expiry],
  );
  assert.equal(again.rows[0]?.session_id, "cs_live");
  assert.equal(again.rows[0]?.attempt, 1);
});

test("lost expiry: a retry with more than 30 minutes left keeps the attempt", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  const expiry = new Date(Date.now() + 90 * 60 * 1000).toISOString();
  await db.query("select * from public.begin_cart_payment($1, $2)", [chargeId, expiry]);
  const retry = await db.query<{ attempt: number }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, new Date(Date.now() + 40 * 60 * 1000).toISOString()],
  );
  assert.equal(retry.rows[0]?.attempt, 1);
});

test("returning after 2 hours starts a new attempt once the session is released", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("select * from public.begin_cart_payment($1, $2)", [chargeId, new Date(Date.now() + 10 * 60 * 1000).toISOString()]);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_old', status = 'expired' where id = $1", [chargeId]);
  await db.query("update public.orders set status = 'expired' where vendor_charge_id = $1", [chargeId]);
  const released = await db.query<{ release_cart_session: boolean }>(
    "select public.release_cart_session($1, 'cs_old') as release_cart_session",
    [chargeId],
  );
  assert.equal(released.rows[0]?.release_cart_session, true);
  const next = await db.query<{ attempt: number; session_id: string | null }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()],
  );
  assert.equal(next.rows[0]?.attempt, 2);
  assert.equal(next.rows[0]?.session_id, null);
});

test("expired then paid records the payment", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'expired', stripe_checkout_session_id = 'cs_paid' where id = $1", [chargeId]);
  await db.query("update public.orders set status = 'expired' where vendor_charge_id = $1", [chargeId]);
  const recorded = await db.query<{ record_cart_charge_paid: boolean }>(
    "select public.record_cart_charge_paid($1, 'cs_paid', 'pi_1', now(), 107, 'guest@example.test') as record_cart_charge_paid",
    [chargeId],
  );
  assert.equal(recorded.rows[0]?.record_cart_charge_paid, true);
  const row = await db.query("select status, fee_pending from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "paid");
  assert.equal(row.rows[0]?.fee_pending, true);
});

test("the second vendor can be paid 90 minutes after the first", async (t) => {
  const db = await database(t);
  const seller = randomUUID();
  const firstVendor = randomUUID();
  const secondVendor = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $3), ($2, $3)", [firstVendor, secondVendor, seller]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const created = await db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify(purchaseJson(randomUUID())),
      JSON.stringify([
        groupJson(firstVendor, seller, market, randomUUID()),
        { ...groupJson(secondVendor, seller, market, randomUUID()), pickup_code: "ZZ99YY" },
      ]),
    ],
  );
  const charges = await db.query<{ id: string; vendor_id: string }>(
    "select id, vendor_id from public.vendor_charges where purchase_id = $1 order by vendor_id",
    [created.rows[0]?.out_purchase_id],
  );
  assert.equal(charges.rows.length, 2);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_a' where id = $1", [charges.rows[0]!.id]);
  await db.query(
    "select public.record_cart_charge_paid($1, 'cs_a', 'pi_a', $2, 107, 'guest@example.test')",
    [charges.rows[0]!.id, new Date().toISOString()],
  );
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_b' where id = $1", [charges.rows[1]!.id]);
  await db.query(
    "select public.record_cart_charge_paid($1, 'cs_b', 'pi_b', $2, 107, 'guest@example.test')",
    [charges.rows[1]!.id, new Date(Date.now() + 90 * 60 * 1000).toISOString()],
  );
  const paid = await db.query("select status from public.vendor_charges where purchase_id = $1", [created.rows[0]?.out_purchase_id]);
  assert.deepEqual(paid.rows.map((row) => row.status).sort(), ["paid", "paid"]);
});

test("seller change refuses the purchase", async (t) => {
  const db = await database(t);
  const seller = randomUUID();
  const other = randomUUID();
  const vendor = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2)", [vendor, seller]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  await assert.rejects(
    db.query("select * from public.create_web_purchase($1::jsonb, $2::jsonb)", [
      JSON.stringify(purchaseJson(randomUUID())),
      JSON.stringify([groupJson(vendor, other, market, randomUUID())]),
    ]),
    /seller_changed/,
  );
});

test("payment wins against cancel and records a cancelled charge", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'cancelled', stripe_checkout_session_id = 'cs_late' where id = $1", [chargeId]);
  await db.query("update public.orders set status = 'cancelled' where vendor_charge_id = $1", [chargeId]);
  const recorded = await db.query<{ record_cart_charge_paid: boolean }>(
    "select public.record_cart_charge_paid($1, 'cs_late', 'pi_late', now(), 107, 'guest@example.test') as record_cart_charge_paid",
    [chargeId],
  );
  assert.equal(recorded.rows[0]?.record_cart_charge_paid, true);
  const row = await db.query("select status from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "paid");
});

test("webhook delivered twice records the payment once", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_once' where id = $1", [chargeId]);
  const first = await db.query<{ record_cart_charge_paid: boolean }>(
    "select public.record_cart_charge_paid($1, 'cs_once', 'pi_once', now(), 107, 'guest@example.test') as record_cart_charge_paid",
    [chargeId],
  );
  const second = await db.query<{ record_cart_charge_paid: boolean }>(
    "select public.record_cart_charge_paid($1, 'cs_once', 'pi_once', now(), 107, 'guest@example.test') as record_cart_charge_paid",
    [chargeId],
  );
  assert.equal(first.rows[0]?.record_cart_charge_paid, true);
  assert.equal(second.rows[0]?.record_cart_charge_paid, false);
});

test("a refund claim stays until reconcile finishes it", async (t) => {
  const db = await database(t);
  const { chargeId, vendor, seller } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now(), stripe_checkout_session_id = 'cs_r' where id = $1", [chargeId]);
  await db.query("update public.orders set status = 'paid', seller_user_id = $2 where vendor_charge_id = $1", [chargeId, seller]);
  const claimed = await db.query<{ claim_cart_refund: string }>(
    "select public.claim_cart_refund($1, 'order', null, 'shopper', 'shopper') as claim_cart_refund",
    [chargeId],
  );
  assert.ok(claimed.rows[0]?.claim_cart_refund);
  const again = await db.query<{ claim_cart_refund: string }>(
    "select public.claim_cart_refund($1, 'order', null, 'shopper', 'shopper') as claim_cart_refund",
    [chargeId],
  );
  assert.equal(again.rows[0]?.claim_cart_refund, claimed.rows[0]?.claim_cart_refund);
  const row = await db.query("select status, refund_attempt_id from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "refund_pending");
  void vendor;
});

test("wrong refund split: item refunds stay on their lines", () => {
  const state = cartRefundState({
    lines: [
      { id: "a", chargeCents: 500 },
      { id: "b", chargeCents: 800 },
      { id: "c", chargeCents: 900 },
    ],
    serviceFeeCents: 99,
    refunds: [
      { id: "re_a", status: "succeeded", amount: 500, created: 1, metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } },
      { id: "re_b", status: "succeeded", amount: 800, created: 2, metadata: { scope: "item", order_id: "b", item_cents: "800", fee_cents: "0" } },
    ],
  });
  assert.deepEqual(state.lines.map((line) => line.refundedCents), [500, 800, 0]);
  assert.equal(state.serviceFeeRefundedCents, 0);
});

test("refund pending then succeeded, then a later failure puts cents back down", () => {
  const pending = cartRefundState({
    lines: [{ id: "a", chargeCents: 800 }],
    serviceFeeCents: 50,
    refunds: [{ id: "re_1", status: "pending", amount: 850, created: 1, metadata: { scope: "order" } }],
  });
  assert.equal(pending.pending, true);
  assert.equal(pending.full, false);
  const succeeded = cartRefundState({
    lines: [{ id: "a", chargeCents: 800 }],
    serviceFeeCents: 50,
    refunds: [{ id: "re_1", status: "succeeded", amount: 850, created: 1, metadata: { scope: "order" } }],
  });
  assert.equal(succeeded.full, true);
  const failed = cartRefundState({
    lines: [{ id: "a", chargeCents: 800 }],
    serviceFeeCents: 50,
    refunds: [{ id: "re_1", status: "failed", amount: 850, created: 1, metadata: { scope: "order" } }],
  });
  assert.equal(failed.lines[0]?.refundedCents, 0);
  assert.equal(failed.serviceFeeRefundedCents, 0);
});

test("dashboard refunds mix with item refunds", () => {
  const state = cartRefundState({
    lines: [
      { id: "a", chargeCents: 500 },
      { id: "b", chargeCents: 800 },
    ],
    serviceFeeCents: 50,
    refunds: [
      { id: "re_item", status: "succeeded", amount: 500, created: 1, metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } },
      { id: "re_dash", status: "succeeded", amount: 200, created: 2, metadata: null },
    ],
  });
  assert.equal(state.lines[0]?.refundedCents, 500);
  assert.equal(state.lines[1]?.refundedCents, 200);
  assert.equal(state.serviceFeeRefundedCents, 0);
});

test("more than 100 refunds are paged", async () => {
  const refunds = Array.from({ length: 120 }, (_, index) => ({
    id: `re_${index}`,
    status: "succeeded",
    amount: 1,
    created: index,
    metadata: null,
  }));
  const stripe = {
    refunds: {
      list: async function* () {
        for (const refund of refunds) yield refund;
      },
    },
  } as unknown as Stripe;
  const listed = await readWebRefunds(stripe, "pi_many", "acct_test");
  assert.equal(listed.length, 120);
});

test("alcohol reservation writes a reserved charge and never needs a Stripe account", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db, "reserved");
  const row = await db.query("select status, stripe_account_id, subtotal_cents from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "reserved");
  assert.equal(row.rows[0]?.stripe_account_id, null);
  assert.equal(Number(row.rows[0]?.subtotal_cents), 0);
});

test("random identifier stays the same for one charge", () => {
  const id = "a1b2c3d4-1111-4111-8111-111111111111";
  assert.equal(cartCheckoutIdentifier(id), cartCheckoutIdentifier(id));
  assert.match(cartCheckoutIdentifier(id), /^marketregular_stall_checkout_[a-z]{8}$/);
});

test("stuck fee stays pending until the real application fee is known", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_fee' where id = $1", [chargeId]);
  await db.query(
    "select public.record_cart_charge_paid($1, 'cs_fee', 'pi_fee', now(), null, 'guest@example.test')",
    [chargeId],
  );
  const row = await db.query("select fee_pending, payment_application_fee_cents from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.fee_pending, true);
  assert.equal(row.rows[0]?.payment_application_fee_cents, null);
});
