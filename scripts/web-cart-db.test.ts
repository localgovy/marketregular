import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { clockDate, clockInstant, restoreTestClock, todayPickup, startTestClock } from "./helpers/test-clock.ts";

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
    create table public.vendors (
      id uuid primary key,
      claimed_by uuid
    );
    create table public.purchases (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid not null references public.profiles (id) on delete restrict,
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

function purchaseJson(attempt: string, hash = "hash-a", buyer: string | null = null) {
  return {
    buyer_id: buyer,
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
      item_name: "Sourdough",
      unit_price_cents: 800,
      quantity: 1,
      charge_cents: 800,
      terms_snapshot: null,
    }],
  };
}

test("cart migrations leave an existing paid order unchanged", async (t) => {
  const db = await database(t);
  const order = randomUUID();
  const vendor = randomUUID();
  await db.query("insert into public.vendors (id) values ($1)", [vendor]);
  await db.query(
    "insert into public.orders (id, vendor_id, status, paid_at, refunded_cents) values ($1, $2, 'paid', '2026-12-01', 0)",
    [order, vendor],
  );
  const row = await db.query("select status, paid_at, refunded_cents, pickup_code from public.orders where id = $1", [order]);
  assert.equal(row.rows[0]?.status, "paid");
  assert.equal(row.rows[0]?.pickup_code, null);
});

test("the five cart migrations apply twice", async (t) => {
  const db = await database(t);
  await apply(db);
  const settings = await db.query("select mode from public.checkout_settings");
  assert.equal(settings.rows[0]?.mode, "off");
});

test("browser roles cannot read purchases, charges, or checkout settings", async (t) => {
  const db = await database(t);
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(db.query("select id from public.purchases"), /permission denied|row-level security/i);
    await assert.rejects(db.query("select id from public.vendor_charges"), /permission denied|row-level security/i);
    await assert.rejects(db.query("select mode from public.checkout_settings"), /permission denied|row-level security/i);
    await assert.rejects(db.query("select public.create_web_purchase('{}'::jsonb, '[]'::jsonb)"), /permission denied/i);
    await db.exec("reset role");
  }
});

test("a purchase with no account and no guest email is rejected", async (t) => {
  const db = await database(t);
  await assert.rejects(
    db.query("insert into public.purchases (buyer_id, guest_email) values (null, null)"),
    /purchases_buyer_or_guest|check/i,
  );
  const guest = await db.query(
    "insert into public.purchases (guest_email, pickup_name, source) values ('guest@example.test', 'Sam', 'web') returning id",
  );
  assert.equal(guest.rows.length, 1);
});

test("create_web_purchase writes every group or none", async (t) => {
  const db = await database(t);
  const seller = randomUUID();
  const vendor = randomUUID();
  const other = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2), ($3, $2)", [vendor, seller, other]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const attempt = randomUUID();
  await assert.rejects(
    db.query("select * from public.create_web_purchase($1::jsonb, $2::jsonb)", [
      JSON.stringify(purchaseJson(attempt)),
      JSON.stringify([
        groupJson(vendor, seller, market, randomUUID()),
        { ...groupJson(other, seller, market, randomUUID()), lines: [] },
      ]),
    ]),
    /empty_group/,
  );
  const left = await db.query("select id from public.purchases where attempt_id = $1", [attempt]);
  assert.equal(left.rows.length, 0);

  const created = await db.query<{ out_purchase_id: string; out_created: boolean }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [JSON.stringify(purchaseJson(attempt)), JSON.stringify([groupJson(vendor, seller, market, randomUUID())])],
  );
  assert.equal(created.rows[0]?.out_created, true);
  const again = await db.query<{ out_purchase_id: string; out_created: boolean }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [JSON.stringify(purchaseJson(attempt)), JSON.stringify([groupJson(vendor, seller, market, randomUUID())])],
  );
  assert.equal(again.rows[0]?.out_created, false);
  assert.equal(again.rows[0]?.out_purchase_id, created.rows[0]?.out_purchase_id);
  await assert.rejects(
    db.query("select * from public.create_web_purchase($1::jsonb, $2::jsonb)", [
      JSON.stringify(purchaseJson(attempt, "hash-b")),
      JSON.stringify([groupJson(vendor, seller, market, randomUUID())]),
    ]),
    /attempt_conflict/,
  );
});

test("recording a paid cart charge updates the charge and every line together", async (t) => {
  const db = await database(t);
  const vendor = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id) values ($1)", [vendor]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const purchase = await db.query(
    "insert into public.purchases (guest_email, source) values ('guest@example.test', 'web') returning id",
  );
  const charge = await db.query(
    `insert into public.vendor_charges (purchase_id, vendor_id, status, subtotal_cents, stripe_checkout_session_id, pickup_code)
     values ($1, $2, 'pending', 1600, 'cs_test_1', 'AB12CD') returning id`,
    [purchase.rows[0]?.id, vendor],
  );
  const chargeId = charge.rows[0]?.id;
  await db.query(
    "insert into public.orders (vendor_id, vendor_charge_id, status) values ($1, $2, 'pending'), ($1, $2, 'pending')",
    [vendor, chargeId],
  );
  const first = await db.query(
    "select public.record_cart_charge_paid($1, 'cs_test_1', 'pi_1', now(), 189, 'guest@example.test') as recorded",
    [chargeId],
  );
  assert.equal(first.rows[0]?.recorded, true);
  const again = await db.query(
    "select public.record_cart_charge_paid($1, 'cs_test_1', 'pi_1', now(), 189, 'guest@example.test') as recorded",
    [chargeId],
  );
  assert.equal(again.rows[0]?.recorded, false);
  const lines = await db.query("select status, pickup_code from public.orders where vendor_charge_id = $1", [chargeId]);
  assert.deepEqual(lines.rows.map((row) => row.status), ["paid", "paid"]);
  assert.equal(lines.rows[0]?.pickup_code, "AB12CD");
});

test("confirm checks the current owner, every seller, 24 hours and pickup close", async (t) => {
  const db = await database(t);
  const owner = randomUUID();
  const nextOwner = randomUUID();
  const vendor = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2)", [vendor, owner]);
  const purchase = await db.query(
    "insert into public.purchases (guest_email, source) values ('guest@example.test', 'web') returning id",
  );
  const paidAt = clockInstant(clockDate(-1), "11:00");
  const charge = await db.query(
    `insert into public.vendor_charges (purchase_id, vendor_id, status, subtotal_cents, paid_at, pickup_ends_at)
     values ($1, $2, 'paid', 800, $3, $4) returning id`,
    [purchase.rows[0]?.id, vendor, paidAt, clockInstant(clockDate(0), "17:00")],
  );
  const chargeId = charge.rows[0]?.id;
  await db.query(
    "insert into public.orders (vendor_id, vendor_charge_id, seller_user_id, status, paid_at) values ($1, $2, $3, 'paid', $4)",
    [vendor, chargeId, owner, paidAt],
  );

  const stranger = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, nextOwner, clockInstant(clockDate(-1), "12:00")],
  );
  assert.equal(stranger.rows[0]?.confirm_cart_charge, "not_yours");

  await db.query("update public.vendors set claimed_by = $1 where id = $2", [nextOwner, vendor]);
  const previous = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(-1), "12:00")],
  );
  assert.equal(previous.rows[0]?.confirm_cart_charge, "not_yours");
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [owner, vendor]);

  const expired = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(0), "11:00")],
  );
  assert.equal(expired.rows[0]?.confirm_cart_charge, "expired");

  await db.query("update public.vendor_charges set pickup_ends_at = $2 where id = $1", [chargeId, clockInstant(clockDate(-1), "13:00")]);
  const closed = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(-1), "13:00")],
  );
  assert.equal(closed.rows[0]?.confirm_cart_charge, "closed");

  await db.query("update public.vendor_charges set pickup_ends_at = $2 where id = $1", [chargeId, clockInstant(clockDate(0), "17:00")]);
  const ok = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(-1), "12:00")],
  );
  assert.equal(ok.rows[0]?.confirm_cart_charge, "confirmed");
  const again = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(-1), "13:00")],
  );
  assert.equal(again.rows[0]?.confirm_cart_charge, "already");
  const ready = await db.query("select ready_at from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(ready.rows[0]?.ready_at, null);
});

test("a stale refund version is refused and refunded cents can go down", async (t) => {
  const db = await database(t);
  const vendor = randomUUID();
  await db.query("insert into public.vendors (id) values ($1)", [vendor]);
  const purchase = await db.query(
    "insert into public.purchases (guest_email, source) values ('guest@example.test', 'web') returning id",
  );
  const charge = await db.query(
    `insert into public.vendor_charges (purchase_id, vendor_id, status, subtotal_cents, service_fee_cents)
     values ($1, $2, 'paid', 800, 50) returning id`,
    [purchase.rows[0]?.id, vendor],
  );
  const chargeId = charge.rows[0]?.id as string;
  const line = await db.query(
    "insert into public.orders (vendor_id, vendor_charge_id, status, charge_cents, refunded_cents) values ($1, $2, 'paid', 800, 0) returning id",
    [vendor, chargeId],
  );
  const lineId = line.rows[0]?.id;
  const first = await db.query<{ apply_cart_refund: boolean }>(
    "select public.apply_cart_refund($1, 0, $2::jsonb, 0, 'partially_refunded', true) as apply_cart_refund",
    [chargeId, JSON.stringify([{ id: lineId, refunded_cents: 300, status: "partially_refunded" }])],
  );
  assert.equal(first.rows[0]?.apply_cart_refund, true);
  const stale = await db.query<{ apply_cart_refund: boolean }>(
    "select public.apply_cart_refund($1, 0, $2::jsonb, 0, 'paid', true) as apply_cart_refund",
    [chargeId, JSON.stringify([{ id: lineId, refunded_cents: 0, status: "paid" }])],
  );
  assert.equal(stale.rows[0]?.apply_cart_refund, false);
  const down = await db.query<{ apply_cart_refund: boolean }>(
    "select public.apply_cart_refund($1, 1, $2::jsonb, 0, 'paid', true) as apply_cart_refund",
    [chargeId, JSON.stringify([{ id: lineId, refunded_cents: 0, status: "paid" }])],
  );
  assert.equal(down.rows[0]?.apply_cart_refund, true);
  const stored = await db.query("select refunded_cents from public.orders where id = $1", [lineId]);
  assert.equal(Number(stored.rows[0]?.refunded_cents), 0);
});

test("shopper cancel and vendor confirm cannot both win", async (t) => {
  const db = await database(t);
  const owner = randomUUID();
  const vendor = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2)", [vendor, owner]);
  const purchase = await db.query(
    "insert into public.purchases (guest_email, source) values ('guest@example.test', 'web') returning id",
  );
  const charge = await db.query(
    `insert into public.vendor_charges (purchase_id, vendor_id, status, subtotal_cents, paid_at, pickup_ends_at)
     values ($1, $2, 'paid', 800, $3, $4) returning id`,
    [purchase.rows[0]?.id, vendor, clockInstant(clockDate(-1), "11:00"), clockInstant(clockDate(0), "17:00")],
  );
  const chargeId = charge.rows[0]?.id;
  await db.query(
    "insert into public.orders (vendor_id, vendor_charge_id, seller_user_id, status) values ($1, $2, $3, 'paid')",
    [vendor, chargeId, owner],
  );
  const claimed = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'order', null, 'shopper', 'shopper') as claim_cart_refund",
    [chargeId],
  );
  assert.ok(claimed.rows[0]?.claim_cart_refund);
  const confirm = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, $4) as confirm_cart_charge",
    [chargeId, vendor, owner, clockInstant(clockDate(-1), "12:00")],
  );
  assert.equal(confirm.rows[0]?.confirm_cart_charge, "not_open");
});

test("checkout settings start off and take_mail_slot accepts the new kinds", async (t) => {
  const db = await database(t);
  const settings = await db.query("select mode from public.checkout_settings");
  assert.equal(settings.rows[0]?.mode, "off");
  for (const kind of ["checkout", "checkout_ip", "offers", "market_products"]) {
    const taken = await db.query<{ take_mail_slot: boolean }>(
      "select public.take_mail_slot($1, $2, 1, 1) as take_mail_slot",
      [kind, [`${kind}-key`]],
    );
    assert.equal(taken.rows[0]?.take_mail_slot, true);
    const again = await db.query<{ take_mail_slot: boolean }>(
      "select public.take_mail_slot($1, $2, 1, 1) as take_mail_slot",
      [kind, [`${kind}-key`]],
    );
    assert.equal(again.rows[0]?.take_mail_slot, false);
  }
});
