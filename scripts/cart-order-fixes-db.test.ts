import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { clockDate, restoreTestClock, todayPickup, startTestClock } from "./helpers/test-clock.ts";

const FILES = [
  "supabase/migrations/20261230010000_web_cart_checkout.sql",
  "supabase/migrations/20261230020000_checkout_settings.sql",
  "supabase/migrations/20261230030000_market_date_overrides.sql",
  "supabase/migrations/20261230040000_list_market_products.sql",
  "supabase/migrations/20261230050000_checkout_mail_limits.sql",
  "supabase/migrations/20261230060000_cart_order_fixes.sql",
  "supabase/migrations/20261231000000_search_word_rules.sql",
  "supabase/migrations/20261231000100_market_search_words.sql",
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
    create function public.fold_search_text(input text)
    returns text language sql immutable strict as $$
      select replace(translate(lower(input),
        'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÝŸýÿÑñÇçø’',
        'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuYYyyNnCco'''), '/', ' ')
    $$;
    create table public.markets (
      id uuid primary key,
      slug text,
      status text not null default 'published'
    );
    create table public.vendors (
      id uuid primary key,
      slug text,
      name text,
      status text not null default 'published',
      claimed_by uuid
    );
    create table public.market_vendors (
      market_id uuid not null,
      vendor_id uuid not null,
      stall text,
      days smallint[] not null default '{6}'
    );
    create table public.vendor_menus (
      id uuid primary key,
      vendor_id uuid not null,
      name text not null,
      description text,
      price_cents integer,
      dietary text[] not null default '{}',
      product_category text,
      product_slug text,
      contains_alcohol boolean not null default false,
      offer_pickup boolean not null default true,
      offer_preorder boolean not null default false,
      menu_section_order integer
    );
    create table public.published_menus (
      id uuid primary key,
      can_buy boolean not null default false
    );
    create table public.menu_item_photos (
      menu_id uuid primary key,
      image_url text not null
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

function purchaseJson(attempt: string) {
  return {
    buyer_id: null,
    guest_email: "guest@example.test",
    pickup_name: "Sam",
    attempt_id: attempt,
    request_hash: "hash-a",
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
  const line = await db.query<{ id: string }>(
    "select id from public.orders where vendor_charge_id = $1",
    [charge.rows[0]!.id],
  );
  return { vendor, seller, chargeId: charge.rows[0]!.id, lineId: line.rows[0]!.id };
}

test("the cart order fixes apply twice after the five live migrations", async (t) => {
  const db = await database(t);
  await apply(db);
  const columns = await db.query(
    "select refund_actor, refund_mailed_cents, refund_failed_at, dispute_lost_cents from public.vendor_charges limit 0",
  );
  assert.equal(columns.fields.length, 4);
});

test("browser roles cannot run the new cart order functions", async (t) => {
  const db = await database(t);
  const id = randomUUID();
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(db.query("select public.expire_cart_charge($1, null)", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.abandon_cart_payment($1, 1)", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.cancel_cart_reservation($1, 'shopper', 'shopper', now())", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.claim_cart_refund_mail($1, 500)", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.claim_cart_refund($1, 'order', null, 'shopper', 'shopper')", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.record_cart_fee($1, 0, 32, 25, 50, false, $2)", [id, clockDate(0)]), /permission denied/i);
    await assert.rejects(db.query("select public.market_query_matches('creme', 'Creme', 'Bakery')"), /permission denied/i);
    await db.exec("reset role");
  }
});

test("expire_cart_charge closes the charge and its lines, and refuses a wrong session or a paid charge", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set stripe_checkout_session_id = 'cs_open' where id = $1", [chargeId]);
  const wrong = await db.query<{ expire_cart_charge: boolean }>(
    "select public.expire_cart_charge($1, 'cs_other') as expire_cart_charge",
    [chargeId],
  );
  assert.equal(wrong.rows[0]?.expire_cart_charge, false);
  const closed = await db.query<{ expire_cart_charge: boolean }>(
    "select public.expire_cart_charge($1, 'cs_open') as expire_cart_charge",
    [chargeId],
  );
  assert.equal(closed.rows[0]?.expire_cart_charge, true);
  const charge = await db.query("select status, stripe_checkout_session_id from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(charge.rows[0]?.status, "expired");
  assert.equal(charge.rows[0]?.stripe_checkout_session_id, null);
  const lines = await db.query("select status from public.orders where vendor_charge_id = $1", [chargeId]);
  assert.deepEqual(lines.rows.map((row) => row.status), ["expired"]);

  const paid = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now(), stripe_checkout_session_id = 'cs_paid' where id = $1", [paid.chargeId]);
  const refused = await db.query<{ expire_cart_charge: boolean }>(
    "select public.expire_cart_charge($1, 'cs_paid') as expire_cart_charge",
    [paid.chargeId],
  );
  assert.equal(refused.rows[0]?.expire_cart_charge, false);
});

test("abandon_cart_payment lets the next Pay start attempt 2, and refuses a linked or paid charge", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  const first = await db.query<{ attempt: number }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()],
  );
  assert.equal(first.rows[0]?.attempt, 1);
  const abandoned = await db.query<{ abandon_cart_payment: boolean }>(
    "select public.abandon_cart_payment($1, 1) as abandon_cart_payment",
    [chargeId],
  );
  assert.equal(abandoned.rows[0]?.abandon_cart_payment, true);
  const next = await db.query<{ attempt: number; session_id: string | null }>(
    "select * from public.begin_cart_payment($1, $2)",
    [chargeId, new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()],
  );
  assert.equal(next.rows[0]?.attempt, 2);
  assert.equal(next.rows[0]?.session_id, null);

  const linked = await seedCharge(db);
  await db.query(
    "update public.vendor_charges set payment_attempt = 1, stripe_checkout_session_id = 'cs_live', checkout_expires_at = now() + interval '1 hour' where id = $1",
    [linked.chargeId],
  );
  const linkedRefuse = await db.query<{ abandon_cart_payment: boolean }>(
    "select public.abandon_cart_payment($1, 1) as abandon_cart_payment",
    [linked.chargeId],
  );
  assert.equal(linkedRefuse.rows[0]?.abandon_cart_payment, false);

  const paid = await seedCharge(db);
  await db.query(
    "update public.vendor_charges set status = 'paid', paid_at = now(), payment_attempt = 1 where id = $1",
    [paid.chargeId],
  );
  const paidRefuse = await db.query<{ abandon_cart_payment: boolean }>(
    "select public.abandon_cart_payment($1, 1) as abandon_cart_payment",
    [paid.chargeId],
  );
  assert.equal(paidRefuse.rows[0]?.abandon_cart_payment, false);
});

test("a shopper or the platform cannot cancel a confirmed reservation, and a vendor can", async (t) => {
  const db = await database(t);
  const shopper = await seedCharge(db, "reserved");
  await db.query("update public.vendor_charges set confirmed_at = now() where id = $1", [shopper.chargeId]);
  await db.query("update public.orders set confirmed_at = now(), status = 'reserved' where vendor_charge_id = $1", [shopper.chargeId]);
  const shopperCancel = await db.query<{ cancel_cart_reservation: boolean }>(
    "select public.cancel_cart_reservation($1, 'shopper', 'shopper', now()) as cancel_cart_reservation",
    [shopper.chargeId],
  );
  assert.equal(shopperCancel.rows[0]?.cancel_cart_reservation, false);

  const platform = await seedCharge(db, "reserved");
  await db.query("update public.vendor_charges set confirmed_at = now() where id = $1", [platform.chargeId]);
  const platformCancel = await db.query<{ cancel_cart_reservation: boolean }>(
    "select public.cancel_cart_reservation($1, 'platform', 'vendor', now()) as cancel_cart_reservation",
    [platform.chargeId],
  );
  assert.equal(platformCancel.rows[0]?.cancel_cart_reservation, false);

  const vendor = await seedCharge(db, "reserved");
  await db.query("update public.vendor_charges set confirmed_at = now() where id = $1", [vendor.chargeId]);
  await db.query("update public.orders set confirmed_at = now() where vendor_charge_id = $1", [vendor.chargeId]);
  const vendorCancel = await db.query<{ cancel_cart_reservation: boolean }>(
    "select public.cancel_cart_reservation($1, 'vendor', 'vendor', now()) as cancel_cart_reservation",
    [vendor.chargeId],
  );
  assert.equal(vendorCancel.rows[0]?.cancel_cart_reservation, true);
  const row = await db.query("select status, refund_actor from public.vendor_charges where id = $1", [vendor.chargeId]);
  assert.equal(row.rows[0]?.status, "cancelled");
  assert.equal(row.rows[0]?.refund_actor, "vendor");
});

test("a no-show claim works on a confirmed order, and a shopper claim does not", async (t) => {
  const db = await database(t);
  const { chargeId, seller } = await seedCharge(db);
  await db.query(
    "update public.vendor_charges set status = 'paid', paid_at = now(), confirmed_at = now(), stripe_checkout_session_id = 'cs_ns' where id = $1",
    [chargeId],
  );
  await db.query(
    "update public.orders set status = 'paid', confirmed_at = now(), seller_user_id = $2 where vendor_charge_id = $1",
    [chargeId, seller],
  );
  const shopper = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'order', null, 'shopper', 'shopper') as claim_cart_refund",
    [chargeId],
  );
  assert.equal(shopper.rows[0]?.claim_cart_refund, null);
  const noShow = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'order', null, 'vendor', 'no_show') as claim_cart_refund",
    [chargeId],
  );
  assert.ok(noShow.rows[0]?.claim_cart_refund);
  const row = await db.query("select status, refund_actor from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "refund_pending");
  assert.equal(row.rows[0]?.refund_actor, "no_show");
});

test("while item A is being refunded, a claim for item B returns null, and a repeat claim for A returns the same attempt", async (t) => {
  const db = await database(t);
  const seller = randomUUID();
  const vendor = randomUUID();
  const market = randomUUID();
  await db.query("insert into public.vendors (id, claimed_by) values ($1, $2)", [vendor, seller]);
  await db.query("insert into public.markets (id) values ($1)", [market]);
  const created = await db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify(purchaseJson(randomUUID())),
      JSON.stringify([{
        ...groupJson(vendor, seller, market, randomUUID()),
        subtotal_cents: 1300,
        lines: [
          { menu_item_id: randomUUID(), item_name: "Sourdough", unit_price_cents: 800, quantity: 1, charge_cents: 800, terms_snapshot: null },
          { menu_item_id: randomUUID(), item_name: "Jam", unit_price_cents: 500, quantity: 1, charge_cents: 500, terms_snapshot: null },
        ],
      }]),
    ],
  );
  const charge = await db.query<{ id: string }>(
    "select id from public.vendor_charges where purchase_id = $1",
    [created.rows[0]?.out_purchase_id],
  );
  const chargeId = charge.rows[0]!.id;
  const lines = await db.query<{ id: string; item_name: string }>(
    "select id, item_name from public.orders where vendor_charge_id = $1 order by item_name",
    [chargeId],
  );
  const itemA = lines.rows.find((row) => row.item_name === "Jam")!.id;
  const itemB = lines.rows.find((row) => row.item_name === "Sourdough")!.id;
  await db.query(
    "update public.vendor_charges set status = 'paid', paid_at = now(), confirmed_at = now() where id = $1",
    [chargeId],
  );
  await db.query(
    "update public.orders set status = 'paid', confirmed_at = now(), seller_user_id = $2 where vendor_charge_id = $1",
    [chargeId, seller],
  );
  const first = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'item', $2, 'vendor', 'vendor') as claim_cart_refund",
    [chargeId, itemA],
  );
  assert.ok(first.rows[0]?.claim_cart_refund);
  const other = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'item', $2, 'vendor', 'vendor') as claim_cart_refund",
    [chargeId, itemB],
  );
  assert.equal(other.rows[0]?.claim_cart_refund, null);
  const again = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'item', $2, 'vendor', 'vendor') as claim_cart_refund",
    [chargeId, itemA],
  );
  assert.equal(again.rows[0]?.claim_cart_refund, first.rows[0]?.claim_cart_refund);
});

test("a platform claim leaves declined_at null", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [chargeId]);
  await db.query("update public.orders set status = 'paid' where vendor_charge_id = $1", [chargeId]);
  const claimed = await db.query<{ claim_cart_refund: string | null }>(
    "select public.claim_cart_refund($1, 'order', null, 'vendor', 'platform') as claim_cart_refund",
    [chargeId],
  );
  assert.ok(claimed.rows[0]?.claim_cart_refund);
  const row = await db.query("select declined_at, refund_actor from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.declined_at, null);
  assert.equal(row.rows[0]?.refund_actor, "platform");
});

test("record_cart_fee with an old version returns false and leaves platform_fees unchanged", async (t) => {
  const db = await database(t);
  const { chargeId, vendor } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now(), refund_version = 1 where id = $1", [chargeId]);
  await db.query(
    "insert into public.platform_fees (vendor_id, vendor_charge_id, percent_cents, flat_cents, service_fee_cents, voided, collected_on_charge, earned_on) values ($1, $2, 32, 25, 50, false, true, $3)",
    [vendor, chargeId, clockDate(0)],
  );
  const stale = await db.query<{ record_cart_fee: boolean }>(
    "select public.record_cart_fee($1, 0, 0, 0, 0, true, $2) as record_cart_fee",
    [chargeId, clockDate(0)],
  );
  assert.equal(stale.rows[0]?.record_cart_fee, false);
  const fee = await db.query("select percent_cents, flat_cents, service_fee_cents, voided from public.platform_fees where vendor_charge_id = $1", [chargeId]);
  assert.equal(Number(fee.rows[0]?.percent_cents), 32);
  assert.equal(Number(fee.rows[0]?.flat_cents), 25);
  assert.equal(Number(fee.rows[0]?.service_fee_cents), 50);
  assert.equal(fee.rows[0]?.voided, false);
});

test("claim_cart_refund_mail returns true, false, then true for 500, 500, 850", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  const first = await db.query<{ claim_cart_refund_mail: boolean }>(
    "select public.claim_cart_refund_mail($1, 500) as claim_cart_refund_mail",
    [chargeId],
  );
  const second = await db.query<{ claim_cart_refund_mail: boolean }>(
    "select public.claim_cart_refund_mail($1, 500) as claim_cart_refund_mail",
    [chargeId],
  );
  const third = await db.query<{ claim_cart_refund_mail: boolean }>(
    "select public.claim_cart_refund_mail($1, 850) as claim_cart_refund_mail",
    [chargeId],
  );
  assert.equal(first.rows[0]?.claim_cart_refund_mail, true);
  assert.equal(second.rows[0]?.claim_cart_refund_mail, false);
  assert.equal(third.rows[0]?.claim_cart_refund_mail, true);
});

test("creme finds Crème brûlée, and crème finds Creme", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  const vendor = randomUUID();
  const creme = randomUUID();
  const plain = randomUUID();
  await db.query("insert into public.markets (id, slug, status) values ($1, 'st-lawrence-market', 'published')", [market]);
  await db.query("insert into public.vendors (id, slug, name, status) values ($1, 'hall-stall', 'Hall stall', 'published')", [vendor]);
  await db.query("insert into public.market_vendors (market_id, vendor_id) values ($1, $2)", [market, vendor]);
  await db.query(
    "insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values ($1, $2, 'Crème brûlée', 800, 'pies-and-sweets'), ($3, $2, 'Creme', 400, 'cheese-and-dairy')",
    [creme, vendor, plain],
  );
  const folded = await db.query<{ item_name: string }>(
    "select item_name from public.list_market_products('st-lawrence-market', null, null, 'creme')",
  );
  assert.deepEqual(folded.rows.map((row) => row.item_name).sort(), ["Creme", "Crème brûlée"]);
  const accented = await db.query<{ item_name: string }>(
    "select item_name from public.list_market_products('st-lawrence-market', null, null, 'crème')",
  );
  assert.deepEqual(accented.rows.map((row) => row.item_name).sort(), ["Creme", "Crème brûlée"]);
});
