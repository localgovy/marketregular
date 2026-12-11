import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "11111111-1111-4111-8111-111111111111";
const VENDOR_USER = "22222222-2222-4222-8222-222222222222";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const MARKET = "55555555-5555-4555-8555-555555555555";
const MARKET2 = "66666666-6666-4666-8666-666666666666";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const VENDOR2 = "77777777-7777-4777-8777-777777777777";
const invites = "supabase/migrations/20261207200000_vendor_invites.sql";
const fix = "supabase/migrations/20261207213000_vendor_invite_search_fix.sql";
const matchingProducts = "supabase/migrations/20261211201000_invite_search_matching_products.sql";

function extractCreate(relativePath: string, name: string) {
  const sql = readFileSync(join(root, relativePath), "utf8");
  const marker = `create or replace function public.${name}(`;
  const at = sql.toLowerCase().indexOf(marker);
  if (at < 0) throw new Error(`Missing create for ${name}`);
  const header = sql.slice(at);
  const asMatch = header.match(/\bas\s+(\$[A-Za-z0-9_]*\$)/);
  if (!asMatch || asMatch.index == null) throw new Error(`Missing body for ${name}`);
  const tag = asMatch[1]!;
  const bodyAt = at + asMatch.index + asMatch[0].length;
  const close = sql.indexOf(tag, bodyAt);
  if (close < 0) throw new Error(`Unclosed ${name}`);
  const end = sql.indexOf(";", close + tag.length);
  if (end < 0) throw new Error(`Missing semicolon after ${name}`);
  return sql.slice(at, end + 1);
}

function extractFunction(relativePath: string, name: string) {
  const sql = readFileSync(join(root, relativePath), "utf8");
  const lowered = sql.toLowerCase();
  const signature = `function public.${name.toLowerCase()}`;
  const at = lowered.indexOf(signature);
  if (at < 0) throw new Error(`Missing ${name} in ${relativePath}`);
  const createAt = lowered.lastIndexOf("create or replace function", at);
  if (createAt < 0) throw new Error(`Missing create for ${name}`);
  const header = sql.slice(createAt);
  const asMatch = header.match(/\bas\s+(\$[A-Za-z0-9_]*\$)/);
  if (!asMatch || asMatch.index == null) throw new Error(`Missing body for ${name}`);
  const tag = asMatch[1]!;
  const bodyAt = createAt + asMatch.index + asMatch[0].length;
  const close = sql.indexOf(tag, bodyAt);
  if (close < 0) throw new Error(`Unclosed ${name}`);
  const end = sql.indexOf(";", close + tag.length);
  if (end < 0) throw new Error(`Missing semicolon after ${name}`);
  return sql.slice(createAt, end + 1);
}

const schema = `
create schema if not exists auth;
create table auth.session (
  role text not null,
  uid uuid,
  claims jsonb not null default '{}'::jsonb
);
insert into auth.session (role, uid) values ('anon', null);
create function auth.role()
returns text language sql stable as $$ select role from auth.session $$;
create function auth.uid()
returns uuid language sql stable as $$ select uid from auth.session $$;
create function auth.jwt()
returns jsonb language sql stable as $$ select claims from auth.session $$;

create type public.listing_status as enum ('draft', 'published');
create table public.profiles (
  id uuid primary key
);
create table public.markets (
  id uuid primary key,
  slug text not null,
  name text not null,
  city text not null default '',
  lat double precision,
  lng double precision,
  status public.listing_status not null default 'draft',
  claimed_by uuid references public.profiles (id)
);
create table public.market_schedules (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets (id) on delete cascade,
  weekday smallint not null,
  opens_at time not null,
  closes_at time not null
);
create table public.vendors (
  id uuid primary key,
  slug text not null,
  name text not null,
  about text,
  email text,
  logo_url text,
  status public.listing_status not null default 'draft',
  claimed_by uuid references public.profiles (id),
  invites_open boolean not null default true
);
create table public.market_vendors (
  market_id uuid not null references public.markets (id) on delete cascade,
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  stall text,
  days smallint[] not null default '{}',
  primary key (market_id, vendor_id)
);
create table public.market_invite_prefs (
  market_id uuid primary key references public.markets (id) on delete cascade,
  categories text[] not null default '{}',
  message_template text not null default ''
);
create table public.market_vendor_invites (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets (id) on delete cascade,
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  sent_by uuid not null references public.profiles (id),
  message text not null,
  days smallint[] not null,
  status text not null default 'pending',
  vendor_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz
);
create unique index market_vendor_invites_one_pending_idx
  on public.market_vendor_invites (market_id, vendor_id)
  where status = 'pending';
create table public.vendor_menus (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  name text not null,
  price_cents integer,
  product_category text
);
create table public.menu_classifiers (
  slug text primary key,
  facet text not null,
  value text not null,
  label text not null
);
create table public.vendor_menu_classifier_assignments (
  menu_id uuid not null references public.vendor_menus (id) on delete cascade,
  classifier_slug text not null references public.menu_classifiers (slug),
  source text not null,
  primary key (menu_id, classifier_slug)
);

${extractFunction("supabase/migrations/20261109200000_security_efficiency_hardening.sql", "password_change_pending")}
${extractFunction("supabase/migrations/20261109200000_security_efficiency_hardening.sql", "owns_market")}
${extractFunction("supabase/migrations/20261109200000_security_efficiency_hardening.sql", "owns_vendor")}
${extractFunction("supabase/migrations/20261005180000_market_portal.sql", "portal_open_days")}
${extractFunction(invites, "product_category_slugs")}
${extractFunction(invites, "portal_product_categories")}
${extractFunction(invites, "vendor_invite_word_hit")}
${extractFunction(invites, "market_invite_desk")}
${extractFunction(invites, "send_market_vendor_invite")}
${extractFunction(invites, "withdraw_market_vendor_invite")}
${extractFunction(invites, "respond_market_vendor_invite")}
${extractFunction(invites, "vendor_invite_inbox")}
${extractFunction(invites, "search_vendors_for_market")}
`;

async function database() {
  const db = new PGlite();
  await db.exec(schema);
  await db.exec(`
    drop function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[]);
    ${extractCreate(fix, "vendor_invite_word_hit")}
    ${extractCreate(fix, "market_invite_desk")}
    ${extractCreate(fix, "search_vendors_for_market")}
    ${extractCreate(matchingProducts, "search_vendors_for_market")}
  `);
  return db;
}

async function setAuth(db: PGlite, role: string, uid: string | null) {
  await db.query("update auth.session set role = $1, uid = $2, claims = '{}'::jsonb", [role, uid]);
}

async function seed(db: PGlite) {
  await db.query("insert into public.profiles (id) values ($1), ($2), ($3)", [OWNER, VENDOR_USER, STRANGER]);
  await db.query(
    `insert into public.markets (id, slug, name, city, lat, lng, status, claimed_by)
     values ($1, 'withrow', 'Withrow', 'Toronto', 43.67, -79.33, 'published', $2),
            ($3, 'other-park', 'Other Park', 'Hamilton', 43.25, -79.87, 'published', $4)`,
    [MARKET, OWNER, MARKET2, STRANGER],
  );
  await db.query(
    `insert into public.market_schedules (market_id, weekday, opens_at, closes_at)
     values ($1, 6, '08:00', '14:00')`,
    [MARKET],
  );
  await db.query(
    `insert into public.vendors (id, slug, name, about, email, status, claimed_by)
     values
       ($1, 'harbour', 'Harbour Bakehouse', 'Loaves', 'secret-vendor@example.com', 'published', $2),
       ($3, 'nest', 'Nest Eggs', 'Eggs', 'nest@example.com', 'published', $2)`,
    [VENDOR, VENDOR_USER, VENDOR2],
  );
}

async function expectRaise(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const raised = error as { code?: string; message?: string };
    return { code: raised.code ?? "", message: raised.message ?? String(error) };
  }
  assert.fail("expected the database to reject that call");
}

test("accept adds the vendor, and another market cannot read the invitation", async () => {
  const db = await database();
  await seed(db);
  await setAuth(db, "authenticated", OWNER);
  const sent = await db.query<{ id: string }>(
    "select public.send_market_vendor_invite($1, $2, 'Come sell with us.', $3::smallint[]) as id",
    [MARKET, VENDOR, [6]],
  );
  const inviteId = sent.rows[0]?.id;
  assert.ok(inviteId);

  await setAuth(db, "authenticated", STRANGER);
  const blocked = await expectRaise(() => db.query("select public.market_invite_desk($1)", [MARKET]));
  assert.equal(blocked.code, "42501");
  const ownDesk = await db.query<{ desk: { pending: unknown[] } }>(
    "select public.market_invite_desk($1) as desk",
    [MARKET2],
  );
  assert.deepEqual(ownDesk.rows[0]?.desk.pending, []);
  const notTheirs = await expectRaise(() =>
    db.query("select public.respond_market_vendor_invite($1, true, '')", [inviteId]),
  );
  assert.equal(notTheirs.code, "42501");

  await db.exec(`
    create role authenticated;
    revoke all on table public.market_vendor_invites from public, authenticated;
    set role authenticated;
  `);
  const hidden = await expectRaise(() => db.query("select message from public.market_vendor_invites"));
  assert.equal(hidden.code, "42501");
  await db.exec("reset role");

  await setAuth(db, "authenticated", VENDOR_USER);
  await db.query("select public.respond_market_vendor_invite($1, true, 'See you Saturday.')", [inviteId]);
  const roster = await db.query<{ days: number[] }>(
    "select days from public.market_vendors where market_id = $1 and vendor_id = $2",
    [MARKET, VENDOR],
  );
  assert.deepEqual(roster.rows[0]?.days, [6]);
  const status = await db.query<{ status: string; vendor_note: string }>(
    "select status, vendor_note from public.market_vendor_invites where id = $1",
    [inviteId],
  );
  assert.equal(status.rows[0]?.status, "accepted");
  assert.equal(status.rows[0]?.vendor_note, "See you Saturday.");
});

test("decline leaves the roster empty, and a second pending invite fails", async () => {
  const db = await database();
  await seed(db);
  await setAuth(db, "authenticated", OWNER);
  const first = await db.query<{ id: string }>(
    "select public.send_market_vendor_invite($1, $2, 'Come sell with us.', $3::smallint[]) as id",
    [MARKET, VENDOR2, [6]],
  );
  const inviteId = first.rows[0]?.id;
  assert.ok(inviteId);
  const again = await expectRaise(() =>
    db.query(
      "select public.send_market_vendor_invite($1, $2, 'Once more.', $3::smallint[])",
      [MARKET, VENDOR2, [6]],
    ),
  );
  assert.match(again.message, /already invited/);

  await setAuth(db, "authenticated", VENDOR_USER);
  await db.query("select public.respond_market_vendor_invite($1, false, 'Not this season.')", [inviteId]);
  const roster = await db.query<{ n: number }>(
    "select count(*)::int as n from public.market_vendors where market_id = $1 and vendor_id = $2",
    [MARKET, VENDOR2],
  );
  assert.equal(roster.rows[0]?.n, 0);
  const declined = await db.query<{ status: string }>(
    "select status from public.market_vendor_invites where id = $1",
    [inviteId],
  );
  assert.equal(declined.rows[0]?.status, "declined");

  await setAuth(db, "authenticated", OWNER);
  const desk = await db.query<{ desk: { replies: { status: string; vendor_note: string | null }[] } }>(
    "select public.market_invite_desk($1) as desk",
    [MARKET],
  );
  assert.equal(desk.rows[0]?.desk.replies[0]?.status, "declined");
  assert.equal(desk.rows[0]?.desk.replies[0]?.vendor_note, "Not this season.");
  const second = await db.query<{ id: string }>(
    "select public.send_market_vendor_invite($1, $2, 'Next season, then.', $3::smallint[]) as id",
    [MARKET, VENDOR2, [6]],
  );
  const secondId = second.rows[0]?.id;
  assert.ok(secondId);
  await db.query("select public.withdraw_market_vendor_invite($1)", [secondId]);
  const withdrawn = await db.query<{ status: string }>(
    "select status from public.market_vendor_invites where id = $1",
    [secondId],
  );
  assert.equal(withdrawn.rows[0]?.status, "withdrawn");
  await db.query(
    "select public.send_market_vendor_invite($1, $2, 'The invitation is open again.', $3::smallint[])",
    [MARKET, VENDOR2, [6]],
  );
  const pending = await db.query<{ n: number }>(
    "select count(*)::int as n from public.market_vendor_invites where market_id = $1 and vendor_id = $2 and status = 'pending'",
    [MARKET, VENDOR2],
  );
  assert.equal(pending.rows[0]?.n, 1);
});

test("vendor search does not return the contact email", async () => {
  const db = await database();
  await seed(db);
  const menu = await db.query<{ id: string }>(
    `insert into public.vendor_menus (vendor_id, name, price_cents, product_category)
     values ($1, 'Sourdough', 800, 'bread-and-bakery')
     returning id`,
    [VENDOR],
  );
  await db.query(
    `insert into public.menu_classifiers (slug, facet, value, label)
     values ('origin.jamaican', 'origin', 'jamaican', 'Jamaican')`,
  );
  await db.query(
    `insert into public.vendor_menu_classifier_assignments (menu_id, classifier_slug, source)
     values ($1, 'origin.jamaican', 'test')`,
    [menu.rows[0]?.id],
  );
  await setAuth(db, "authenticated", OWNER);
  const found = await db.query<{ result: { vendors: { name: string; reachable: string; categories: string[] }[] } }>(
    `select public.search_vendors_for_market(
      $1, $2::text[], 'bread-and-bakery', true, true, false, false, false, $3::text[], 'fit'
    ) as result`,
    [MARKET, ["jamaican"], ["bread-and-bakery"]],
  );
  const encoded = JSON.stringify(found.rows[0]?.result);
  assert.equal(encoded.includes("secret-vendor@example.com"), false);
  assert.equal(encoded.includes("nest@example.com"), false);
  assert.equal(found.rows[0]?.result.vendors[0]?.name, "Harbour Bakehouse");
  assert.equal(found.rows[0]?.result.vendors[0]?.reachable, "inbox");
  assert.deepEqual(found.rows[0]?.result.vendors[0]?.categories, ["bread-and-bakery"]);

  await setAuth(db, "authenticated", STRANGER);
  const blocked = await expectRaise(() =>
    db.query(
      `select public.search_vendors_for_market($1, '{}'::text[], null, true, true, false, false, false, '{}'::text[], 'fit')`,
      [MARKET],
    ),
  );
  assert.equal(blocked.code, "42501");
});

test("best fit keeps a scarce category ahead of a same-city vendor the roster already has", async () => {
  const db = await database();
  await seed(db);
  const near = "88888888-8888-4888-8888-888888888888";
  const far = "99999999-9999-4999-8999-999999999999";
  const rosterVendor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const crowded = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const eggs = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  await db.query(
    `insert into public.markets (id, slug, name, city, lat, lng, status)
     values ($1, 'near-park', 'Near Park', 'Toronto', 43.68, -79.34, 'published'),
            ($2, 'far-park', 'Far Park', 'Hamilton', 43.25, -79.87, 'published')`,
    [near, far],
  );
  await db.query(
    `insert into public.vendors (id, slug, name, email, status)
     values
       ($1, 'roster-bread', 'Roster Bread', 'roster@example.com', 'published'),
       ($2, 'crowded-bread', 'Crowded Bread', 'crowded@example.com', 'published'),
       ($3, 'only-eggs', 'Only Eggs', 'eggs@example.com', 'published')`,
    [rosterVendor, crowded, eggs],
  );
  await db.query(
    `insert into public.market_vendors (market_id, vendor_id, days)
     values ($1, $2, '{6}'), ($3, $4, '{6}'), ($5, $6, '{6}')`,
    [MARKET, rosterVendor, near, crowded, far, eggs],
  );
  await db.query(
    `insert into public.vendor_menus (vendor_id, name, product_category)
     values ($1, 'Loaf', 'bread-and-bakery'), ($2, 'Loaf', 'bread-and-bakery'), ($3, 'Dozen', 'eggs')`,
    [rosterVendor, crowded, eggs],
  );
  await setAuth(db, "authenticated", OWNER);
  const found = await db.query<{ result: { vendors: { name: string }[] } }>(
    `select public.search_vendors_for_market(
      $1, '{}'::text[], null, true, true, false, false, false, '{}'::text[], 'fit'
    ) as result`,
    [MARKET],
  );
  const names = found.rows[0]?.result.vendors.map((row) => row.name) ?? [];
  assert.equal(names[0], "Only Eggs");
  assert.ok(names.indexOf("Only Eggs") < names.indexOf("Crowded Bread"));
  const encoded = JSON.stringify(found.rows[0]?.result);
  assert.equal(encoded.includes("eggs@example.com"), false);
  assert.equal(encoded.includes("crowded@example.com"), false);

  const byName = await db.query<{ result: { vendors: { name: string }[] } }>(
    `select public.search_vendors_for_market(
      $1, '{}'::text[], null, true, true, false, false, false, '{}'::text[], 'name'
    ) as result`,
    [MARKET],
  );
  const alpha = (byName.rows[0]?.result.vendors ?? []).map((row) => row.name);
  assert.ok(alpha.indexOf("Crowded Bread") < alpha.indexOf("Only Eggs"));
});

test("a search word on a menu line comes back ahead of an unrelated item", async () => {
  const db = await database();
  await seed(db);
  await db.query(
    `insert into public.vendor_menus (vendor_id, name, price_cents)
     values ($1, 'Apples', 300), ($1, 'Beets', 250), ($1, 'Wildflower honey', 1400)`,
    [VENDOR],
  );
  await setAuth(db, "authenticated", OWNER);
  const found = await db.query<{ result: { vendors: { name: string; products: { name: string }[] }[] } }>(
    `select public.search_vendors_for_market(
      $1, $2::text[], null, true, true, false, false, false, '{}'::text[], 'nearest'
    ) as result`,
    [MARKET, ["honey"]],
  );
  const vendor = found.rows[0]?.result.vendors.find((row) => row.name === "Harbour Bakehouse");
  assert.equal(vendor?.products[0]?.name, "Wildflower honey");
});
