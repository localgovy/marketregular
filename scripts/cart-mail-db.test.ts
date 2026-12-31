import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { restoreTestClock, todayPickup, startTestClock } from "./helpers/test-clock.ts";

const FILES = [
  "supabase/migrations/20261230010000_web_cart_checkout.sql",
  "supabase/migrations/20261230020000_checkout_settings.sql",
  "supabase/migrations/20261230030000_market_date_overrides.sql",
  "supabase/migrations/20261230040000_list_market_products.sql",
  "supabase/migrations/20261230050000_checkout_mail_limits.sql",
  "supabase/migrations/20261230060000_cart_order_fixes.sql",
  "supabase/migrations/20261230070000_cart_mail_outbox.sql",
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
  return { vendor, seller, chargeId: charge.rows[0]!.id };
}

async function jobs(db: PGlite, chargeId: string) {
  const rows = await db.query<{ kind: string; dedupe: string; actor: string | null }>(
    "select kind, dedupe, actor from public.cart_mail_jobs where charge_id = $1 order by kind, dedupe",
    [chargeId],
  );
  return rows.rows;
}

test("the mail outbox migration applies twice", async (t) => {
  const db = await database(t);
  await apply(db);
  const columns = await db.query(
    "select refund_failed_id, refund_retry_at, refund_retry_actor, refund_retry_cause, refund_retry_count from public.vendor_charges limit 0",
  );
  assert.equal(columns.fields.length, 5);
});

test("each charge change queues its mail job once", async (t) => {
  const db = await database(t);
  const paid = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [paid.chargeId]);
  await db.query("update public.vendor_charges set status = 'paid' where id = $1", [paid.chargeId]);
  assert.deepEqual(await jobs(db, paid.chargeId), [{ kind: "paid", dedupe: "1", actor: null }]);

  const reserved = await seedCharge(db, "reserved");
  assert.deepEqual(await jobs(db, reserved.chargeId), [{ kind: "reserved", dedupe: "1", actor: null }]);

  await db.query("update public.vendor_charges set confirmed_at = now() where id = $1", [paid.chargeId]);
  await db.query("update public.vendor_charges set ready_at = now() where id = $1", [paid.chargeId]);
  await db.query("update public.vendor_charges set confirm_reminded_at = now() where id = $1", [paid.chargeId]);
  await db.query("update public.vendor_charges set pickup_reminded_at = now() where id = $1", [paid.chargeId]);
  assert.deepEqual((await jobs(db, paid.chargeId)).map((row) => row.kind), ["confirmed", "paid", "pickup", "ready", "reminder"]);

  const declined = await seedCharge(db, "reserved");
  await db.query(
    "select public.cancel_cart_reservation($1, 'vendor', 'vendor', now())",
    [declined.chargeId],
  );
  assert.equal((await jobs(db, declined.chargeId)).some((row) => row.kind === "declined"), true);

  const expired = await seedCharge(db, "reserved");
  await db.query("select public.cancel_cart_reservation($1, 'platform', 'vendor', now())", [expired.chargeId]);
  assert.equal((await jobs(db, expired.chargeId)).some((row) => row.kind === "expired"), true);

  const cancelled = await seedCharge(db, "reserved");
  await db.query("select public.cancel_cart_reservation($1, 'shopper', 'shopper', now())", [cancelled.chargeId]);
  assert.equal((await jobs(db, cancelled.chargeId)).some((row) => row.kind === "cancelled"), true);

  await db.query(
    "update public.vendor_charges set refund_version = 1, status = 'refunded', refund_actor = 'shopper' where id = $1",
    [paid.chargeId],
  );
  assert.equal((await jobs(db, paid.chargeId)).some((row) => row.kind === "refunded" && row.dedupe === "1" && row.actor === "shopper"), true);
  await db.query(
    "update public.vendor_charges set refund_version = 1, status = 'refunded' where id = $1",
    [paid.chargeId],
  );
  assert.equal((await jobs(db, paid.chargeId)).filter((row) => row.kind === "refunded").length, 1);

  const lost = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [lost.chargeId]);
  await db.query(
    "update public.vendor_charges set refund_version = 1, status = 'refunded', dispute_lost_cents = 850 where id = $1",
    [lost.chargeId],
  );
  assert.equal((await jobs(db, lost.chargeId)).some((row) => row.kind === "refunded"), false);

  const bounced = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [bounced.chargeId]);
  await db.query("update public.vendor_charges set status = 'refund_pending' where id = $1", [bounced.chargeId]);
  await db.query("update public.vendor_charges set status = 'paid' where id = $1", [bounced.chargeId]);
  assert.equal((await jobs(db, bounced.chargeId)).filter((row) => row.kind === "paid").length, 1);
});

test("a rolled back charge change leaves no mail job", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.exec("begin");
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [chargeId]);
  assert.equal((await jobs(db, chargeId)).length, 1);
  await db.exec("rollback");
  assert.equal((await jobs(db, chargeId)).length, 0);
  const row = await db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "pending");
});

test("two claimers never share a job, and a lease can expire", async (t) => {
  const db = await database(t);
  const first = await seedCharge(db);
  const second = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [first.chargeId]);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [second.chargeId]);
  const claimed = await db.query<{ id: string; charge_id: string }>(
    "select id, charge_id from public.claim_cart_mail(null, null, 1, now())",
  );
  assert.equal(claimed.rows.length, 1);
  const again = await db.query<{ id: string }>(
    "select id from public.claim_cart_mail(null, null, 10, now())",
  );
  assert.equal(again.rows.length, 1);
  assert.notEqual(again.rows[0]?.id, claimed.rows[0]?.id);
  const held = await db.query("select id from public.claim_cart_mail($1, null, 10, now())", [first.chargeId]);
  assert.equal(held.rows.length, 0);
  const later = await db.query<{ id: string }>(
    "select id from public.claim_cart_mail($1, null, 10, now() + interval '6 minutes')",
    [first.chargeId],
  );
  assert.equal(later.rows.length, 1);
});

test("browser roles cannot read mail jobs or run the mail functions", async (t) => {
  const db = await database(t);
  const id = randomUUID();
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(db.query("select id from public.cart_mail_jobs"), /permission denied|row-level security/i);
    await assert.rejects(db.query("select public.claim_cart_mail(null, null, 1, now())"), /permission denied/i);
    await assert.rejects(db.query("select public.record_cart_mail_delivery($1, 'abc')", [id]), /permission denied/i);
    await assert.rejects(db.query("select public.finish_cart_mail($1, 'sent', null, now())", [id]), /permission denied/i);
    await assert.rejects(
      db.query("select public.record_cart_refund_failure($1, 're_1', true, 'vendor', 'vendor', now())", [id]),
      /permission denied/i,
    );
    await db.exec("reset role");
  }
});

test("expire_cart_charge refuses an unlinked charge whose checkout window is still open", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query(
    "update public.vendor_charges set payment_attempt = 1, checkout_expires_at = now() + interval '1 hour' where id = $1",
    [chargeId],
  );
  const refused = await db.query<{ expire_cart_charge: boolean }>(
    "select public.expire_cart_charge($1, null) as expire_cart_charge",
    [chargeId],
  );
  assert.equal(refused.rows[0]?.expire_cart_charge, false);
  await db.query(
    "update public.vendor_charges set checkout_expires_at = now() - interval '1 minute' where id = $1",
    [chargeId],
  );
  const closed = await db.query<{ expire_cart_charge: boolean }>(
    "select public.expire_cart_charge($1, null) as expire_cart_charge",
    [chargeId],
  );
  assert.equal(closed.rows[0]?.expire_cart_charge, true);
});

test("confirm_cart_charge refuses an order whose refund is waiting to retry", async (t) => {
  const db = await database(t);
  const { chargeId, vendor, seller } = await seedCharge(db);
  await db.query(
    "update public.vendor_charges set status = 'paid', paid_at = now(), refund_retry_at = now() + interval '1 day' where id = $1",
    [chargeId],
  );
  await db.query(
    "update public.orders set status = 'paid', seller_user_id = $2 where vendor_charge_id = $1",
    [chargeId, seller],
  );
  const refused = await db.query<{ confirm_cart_charge: string }>(
    "select public.confirm_cart_charge($1, $2, $3, now()) as confirm_cart_charge",
    [chargeId, vendor, seller],
  );
  assert.equal(refused.rows[0]?.confirm_cart_charge, "not_open");
});

test("record_cart_refund_failure queues one job per refund and sets retry fields once", async (t) => {
  const db = await database(t);
  const { chargeId } = await seedCharge(db);
  await db.query("update public.vendor_charges set status = 'paid', paid_at = now() where id = $1", [chargeId]);
  const first = await db.query<{ record_cart_refund_failure: boolean }>(
    "select public.record_cart_refund_failure($1, 're_1', true, 'vendor', 'vendor', now()) as record_cart_refund_failure",
    [chargeId],
  );
  const again = await db.query<{ record_cart_refund_failure: boolean }>(
    "select public.record_cart_refund_failure($1, 're_1', true, 'vendor', 'vendor', now()) as record_cart_refund_failure",
    [chargeId],
  );
  const second = await db.query<{ record_cart_refund_failure: boolean }>(
    "select public.record_cart_refund_failure($1, 're_2', true, 'vendor', 'vendor', now()) as record_cart_refund_failure",
    [chargeId],
  );
  assert.equal(first.rows[0]?.record_cart_refund_failure, true);
  assert.equal(again.rows[0]?.record_cart_refund_failure, false);
  assert.equal(second.rows[0]?.record_cart_refund_failure, true);
  const row = await db.query<{ refund_retry_count: number; refund_failed_id: string }>(
    "select refund_retry_count, refund_failed_id from public.vendor_charges where id = $1",
    [chargeId],
  );
  assert.equal(Number(row.rows[0]?.refund_retry_count), 2);
  assert.equal(row.rows[0]?.refund_failed_id, "re_2");
  await db.query("update public.vendor_charges set status = 'refunded' where id = $1", [chargeId]);
  const cleared = await db.query<{ refund_failed_at: string | null; refund_retry_at: string | null }>(
    "select refund_failed_at, refund_retry_at from public.vendor_charges where id = $1",
    [chargeId],
  );
  assert.equal(cleared.rows[0]?.refund_failed_at, null);
  assert.equal(cleared.rows[0]?.refund_retry_at, null);
});
