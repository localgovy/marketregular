import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const LEGACY_ORDER = "11111111-1111-4111-8111-111111111111";
const VENDOR = "22222222-2222-4222-8222-222222222222";
const BASE = "20261204001635_web_refund_recovery.sql";
const PILOT = "20261205154757_web_checkout_pilot_order_state.sql";

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.markets (id uuid primary key);
    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid,
      vendor_id uuid not null,
      menu_item_id uuid,
      vendor_charge_id uuid,
      status text not null default 'pending',
      paid_at timestamptz,
      refunded_cents integer not null default 0,
      service_fee_refunded boolean not null default false,
      refund_cause text
    );
    create table public.platform_fees (
      vendor_id uuid not null,
      order_id uuid unique references public.orders (id) on delete restrict,
      percent_cents integer not null check (percent_cents >= 0),
      flat_cents integer not null check (flat_cents >= 0),
      service_fee_cents integer not null check (service_fee_cents >= 0),
      voided boolean not null,
      collected_on_charge boolean not null,
      earned_on date not null
    );
    create table public.vendor_stripe_accounts (
      vendor_id uuid primary key, card_payments_active boolean not null default false
    );
    grant select, insert, update on public.orders, public.platform_fees to service_role;
    insert into public.orders (id, vendor_id, status, paid_at)
    values ('${LEGACY_ORDER}', '${VENDOR}', 'paid', now());
  `);
  for (const migration of [BASE, PILOT]) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  return db;
}

async function recordFee(db: PGlite, overrides: {
  order?: string;
  work?: string | null;
  refunded?: number;
  serviceReturned?: boolean;
  cause?: string | null;
  percent?: number;
  flat?: number;
  service?: number;
} = {}) {
  const result = await db.query<{ recorded: boolean }>(`
    select public.record_web_order_fee(
      p_order_id => $1, p_work_id => $2, p_refunded_cents => $3, p_service_fee_refunded => $4,
      p_refund_cause => $5, p_percent_cents => $6, p_flat_cents => $7, p_service_fee_cents => $8,
      p_voided => false, p_earned_on => current_date
    ) as recorded
  `, [
    overrides.order ?? LEGACY_ORDER, overrides.work ?? null, overrides.refunded ?? 0,
    overrides.serviceReturned ?? false, overrides.cause ?? null,
    overrides.percent ?? 4, overrides.flat ?? 25, overrides.service ?? 50,
  ]);
  return result.rows[0]?.recorded;
}

async function ledger(db: PGlite, order = LEGACY_ORDER) {
  return (await db.query(`
    select percent_cents, flat_cents, service_fee_cents, collected_on_charge
    from public.platform_fees where order_id = $1
  `, [order])).rows;
}

async function flags(db: PGlite, order = LEGACY_ORDER) {
  return (await db.query(`
    select web_fee_pending, web_payment_application_fee_cents, refund_fee_work_id
    from public.orders where id = $1
  `, [order])).rows[0];
}

test("web checkout attempts are unique per buyer, vendor and item without changing existing orders", async (t) => {
  const db = await database(t);
  const [buyer, item, attempt, market] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const expiry = "2026-12-05 16:00:00+00";
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const initial = await db.query(`
    select web_checkout_attempt_id, web_checkout_request_hash, market_id, web_checkout_expires_at,
           web_payment_application_fee_cents, web_fee_pending, status
    from public.orders where id = $1
  `, [LEGACY_ORDER]);
  assert.deepEqual(initial.rows, [{
    web_checkout_attempt_id: null, web_checkout_request_hash: null, market_id: null,
    web_checkout_expires_at: null, web_payment_application_fee_cents: null, web_fee_pending: false,
    status: "paid",
  }]);

  const insert = (scope: [string, string, string], state: string, hash = "request") => db.query(`
    insert into public.orders (buyer_id, vendor_id, menu_item_id, status,
      web_checkout_attempt_id, web_checkout_request_hash, market_id, web_checkout_expires_at)
    values ($1, $2, $3, $4, $5, $6, $7, $8)
  `, [...scope, state, attempt, hash, market, expiry]);
  await insert([buyer, VENDOR, item], "pending");
  await assert.rejects(insert([buyer, VENDOR, item], "reserved", "different"), { code: "23505" });
  await insert([randomUUID(), VENDOR, item], "reserved");
  await insert([buyer, randomUUID(), item], "reserved");
  await insert([buyer, VENDOR, randomUUID()], "reserved");
  await db.query(`insert into public.orders (buyer_id, vendor_id, menu_item_id)
    values ($1, $2, $3), ($1, $2, $3)`, [buyer, VENDOR, item]);

  await db.query("delete from public.markets where id = $1", [market]);
  const matching = await db.query(`
    select market_id, web_checkout_request_hash, web_checkout_expires_at = $5::timestamptz as expiry_matches
    from public.orders
    where buyer_id = $1 and vendor_id = $2 and menu_item_id = $3 and web_checkout_attempt_id = $4
  `, [buyer, VENDOR, item, attempt, expiry]);
  assert.deepEqual(matching.rows, [{ market_id: market, web_checkout_request_hash: "request", expiry_matches: true }]);
  const pendingIndex = await db.query<{ indexdef: string }>(`
    select indexdef from pg_indexes where schemaname = 'public' and indexname = 'orders_web_fee_pending_idx'
  `);
  assert.match(pendingIndex.rows[0]?.indexdef ?? "", /where web_fee_pending/i);
});

test("initial fee work requires the stored actual amount, including zero", async (t) => {
  const db = await database(t);
  await db.query("update public.orders set web_fee_pending = true where id = $1", [LEGACY_ORDER]);
  assert.equal(await recordFee(db), false);
  assert.deepEqual(await ledger(db), []);
  await db.query(`update public.orders set web_payment_application_fee_cents = 0 where id = $1`, [LEGACY_ORDER]);

  assert.equal(await recordFee(db), false);
  assert.deepEqual(await ledger(db), []);
  assert.deepEqual(await flags(db), {
    web_fee_pending: true, web_payment_application_fee_cents: 0, refund_fee_work_id: null,
  });
  const zeroFee = { percent: 0, flat: 0, service: 0 };
  assert.equal(await recordFee(db, zeroFee), true);
  assert.equal(await recordFee(db, zeroFee), true);
  // An old retry must not replace the verified amount after acknowledgement.
  assert.equal(await recordFee(db), false);
  assert.deepEqual(await flags(db), {
    web_fee_pending: false, web_payment_application_fee_cents: 0, refund_fee_work_id: null,
  });
  assert.deepEqual(await ledger(db), [{
    percent_cents: 0, flat_cents: 0, service_fee_cents: 0, collected_on_charge: true,
  }]);
});

test("matching refund work clears both markers only if the ledger write commits", async (t) => {
  const db = await database(t);
  await db.exec("set role authenticated");
  await assert.rejects(recordFee(db), { code: "42501" });
  await db.exec("reset role");
  await db.exec("set role service_role");
  // Legacy orders can still be recorded with the original named arguments.
  assert.equal(await recordFee(db), true);

  const work = randomUUID();
  const refund = { work, refunded: 100, serviceReturned: true, cause: "shopper", service: 0 };
  await db.query(`
    update public.orders set refund_fee_work_id = $2, web_fee_pending = true, refunded_cents = 100,
      service_fee_refunded = true, refund_cause = 'shopper', refund_fee_attempt = '{}'
    where id = $1
  `, [LEGACY_ORDER, work]);
  assert.equal(await recordFee(db, refund), false);
  await db.query(`update public.orders set refund_fee_attempt = null where id = $1`, [LEGACY_ORDER]);
  for (const stale of [
    { work: null }, { work: randomUUID() }, { refunded: 90 }, { serviceReturned: false }, { cause: "vendor" },
  ]) {
    assert.equal(await recordFee(db, { ...refund, ...stale }), false);
  }
  await assert.rejects(recordFee(db, { ...refund, percent: -1 }), { code: "23514" });

  await db.exec(`
    reset role;
    create function public.ignore_fee_ack() returns trigger language plpgsql as $$ begin return null; end; $$;
    create trigger ignore_fee_ack before update of web_fee_pending on public.orders
      for each row execute function public.ignore_fee_ack();
    set role service_role;
  `);
  await assert.rejects(recordFee(db, refund), /Could not acknowledge web order fee/);
  assert.deepEqual(await flags(db), {
    web_fee_pending: true, web_payment_application_fee_cents: null, refund_fee_work_id: work,
  });
  assert.deepEqual(await ledger(db), [{
    percent_cents: 4, flat_cents: 25, service_fee_cents: 50, collected_on_charge: true,
  }]);

  await db.exec("reset role; drop trigger ignore_fee_ack on public.orders; set role service_role");
  assert.equal(await recordFee(db, refund), true);
  assert.equal(await recordFee(db, { ...refund, percent: 5 }), false);
  assert.deepEqual(await flags(db), {
    web_fee_pending: false, web_payment_application_fee_cents: null, refund_fee_work_id: null,
  });
  assert.deepEqual(await ledger(db), [{
    percent_cents: 4, flat_cents: 25, service_fee_cents: 0, collected_on_charge: true,
  }]);
});

test("unpaid drafts and app cart lines never acknowledge web fee work", async (t) => {
  const db = await database(t);
  const appOrder = randomUUID();
  const pendingOrder = randomUUID();
  await db.query(`
    insert into public.orders (id, vendor_id, vendor_charge_id, status, paid_at, web_fee_pending,
      web_payment_application_fee_cents)
    values ($1, $3, gen_random_uuid(), 'paid', now(), true, 79), ($2, $3, null, 'pending', null, true, 79)
  `, [appOrder, pendingOrder, VENDOR]);
  for (const order of [appOrder, pendingOrder]) {
    assert.equal(await recordFee(db, { order }), false);
    assert.deepEqual(await ledger(db, order), []);
    assert.deepEqual(await flags(db, order), {
      web_fee_pending: true, web_payment_application_fee_cents: 79, refund_fee_work_id: null,
    });
  }
});
