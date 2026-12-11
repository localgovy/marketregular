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
const NEAR = "88888888-8888-4888-8888-888888888888";
const FAR = "99999999-9999-4999-8999-999999999999";
const CITY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HASH_A = "ab".repeat(32);
const HASH_B = "cd".repeat(32);
const invites = "supabase/migrations/20261207200000_vendor_invites.sql";
const fix = "supabase/migrations/20261207213000_vendor_invite_search_fix.sql";
const matchingProducts = "supabase/migrations/20261211201000_invite_search_matching_products.sql";
const searchAnalytics = "supabase/migrations/20261211183000_product_search_analytics.sql";
const searchRecord = "supabase/migrations/20261211194500_product_search_first_forty.sql";

type Card = {
  name: string;
  products: { name: string }[];
  reachable: string;
  invite_status: string | null;
  distance_km: number | null;
  same_city: boolean;
  weekday_overlap: boolean;
};

type Report = {
  unmatched?: { phrase: string; last30: number }[];
};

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
create table public.product_search_daily (
  listing_kind text not null,
  listing_id uuid not null,
  day date not null,
  phrase text not null,
  outcome text not null,
  count integer not null default 0,
  primary key (listing_kind, listing_id, day, outcome, phrase)
);
create table public.product_search_seen (
  visitor_hash text not null,
  listing_kind text not null,
  listing_id uuid not null,
  phrase text not null,
  outcome text not null,
  seen_at timestamptz not null,
  primary key (visitor_hash, listing_kind, listing_id, phrase, outcome)
);
create function public.is_admin()
returns boolean language sql stable security definer set search_path to 'public'
as $$ select false $$;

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
${extractCreate(searchRecord, "record_product_search")}
${extractCreate(searchAnalytics, "product_search_report")}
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

async function seedBase(db: PGlite) {
  await db.query("insert into public.profiles (id) values ($1), ($2), ($3)", [OWNER, VENDOR_USER, STRANGER]);
  await db.query(
    `insert into public.markets (id, slug, name, city, lat, lng, status, claimed_by)
     values
       ($1, 'withrow', 'Withrow', 'Toronto', 43.67, -79.33, 'published', $2),
       ($3, 'near-park', 'Near Park', 'Toronto', 43.68, -79.34, 'published', $4),
       ($5, 'far-park', 'Far Park', 'Hamilton', 43.25, -79.87, 'published', $4),
       ($6, 'city-park', 'City Park', 'Toronto', null, null, 'published', $4)`,
    [MARKET, OWNER, NEAR, STRANGER, FAR, CITY],
  );
  await db.query(
    `insert into public.market_schedules (market_id, weekday, opens_at, closes_at)
     values ($1, 6, '08:00', '14:00')`,
    [MARKET],
  );
}

async function addVendor(
  db: PGlite,
  id: string,
  slug: string,
  name: string,
  options: { email?: string | null; claimedBy?: string | null; status?: "draft" | "published"; about?: string } = {},
) {
  await db.query(
    `insert into public.vendors (id, slug, name, about, email, status, claimed_by)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      slug,
      name,
      options.about ?? null,
      options.email === undefined ? `${slug}@example.com` : options.email,
      options.status ?? "published",
      options.claimedBy === undefined ? null : options.claimedBy,
    ],
  );
}

async function sellAt(db: PGlite, marketId: string, vendorId: string, days: number[]) {
  await db.query(
    `insert into public.market_vendors (market_id, vendor_id, days) values ($1, $2, $3)`,
    [marketId, vendorId, days],
  );
}

async function menu(db: PGlite, vendorId: string, names: string[]) {
  for (const name of names) {
    await db.query(
      `insert into public.vendor_menus (vendor_id, name) values ($1, $2)`,
      [vendorId, name],
    );
  }
}

/** The lookup Find vendors runs when a manager opens one unmet phrase. */
async function demand(db: PGlite, words: string[]) {
  await setAuth(db, "authenticated", OWNER);
  const found = await db.query<{ result: { vendors: Card[] } }>(
    `select public.search_vendors_for_market(
      $1, $2::text[], null, true, false, true, false, false, '{}'::text[], 'nearest'
    ) as result`,
    [MARKET, words],
  );
  return found.rows[0]?.result.vendors ?? [];
}

async function recordMiss(db: PGlite, hash: string, phrase: string) {
  await setAuth(db, "service_role", null);
  await db.query(
    "select public.record_product_search($1, $2, 'withrow', '{}'::text[], true, $3)",
    [phrase, hash, "2026-12-11T15:00:00Z"],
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

test("an unmatched phrase recommends the nearby stall and leaves the others out", async () => {
  const db = await database();
  await seedBase(db);
  const nearVendor = "44444444-4444-4444-8444-444444444444";
  const farVendor = "77777777-7777-4777-8777-777777777777";
  const rosterVendor = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const alone = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  await addVendor(db, nearVendor, "near-honey", "Near Honey");
  await addVendor(db, farVendor, "far-honey", "Far Honey");
  await addVendor(db, rosterVendor, "roster-honey", "Roster Honey");
  await addVendor(db, alone, "lone-honey", "Lone Honey");
  await menu(db, nearVendor, ["Wildflower honey"]);
  await menu(db, farVendor, ["Wildflower honey"]);
  await menu(db, rosterVendor, ["Wildflower honey"]);
  await menu(db, alone, ["Wildflower honey"]);
  await sellAt(db, NEAR, nearVendor, [6]);
  await sellAt(db, FAR, farVendor, [6]);
  await sellAt(db, MARKET, rosterVendor, [6]);
  await sellAt(db, NEAR, rosterVendor, [6]);

  await recordMiss(db, HASH_A, "Honey");
  await recordMiss(db, HASH_B, "Honey");
  await setAuth(db, "authenticated", OWNER);
  const report = await db.query<{ product_search_report: Report }>(
    "select public.product_search_report('market', $1, '2026-12-11') as product_search_report",
    [MARKET],
  );
  const unmatched = report.rows[0]?.product_search_report.unmatched ?? [];
  assert.equal(unmatched[0]?.phrase, "honey");
  assert.equal(unmatched[0]?.last30, 2);

  const names = (await demand(db, ["honey"])).map((card) => card.name);
  assert.deepEqual(names, ["Near Honey"]);
});

test("every word in the phrase has to match", async () => {
  const db = await database();
  await seedBase(db);
  const both = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const bread = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  await addVendor(db, both, "both-loaves", "Both Loaves");
  await addVendor(db, bread, "bread-only", "Bread Only");
  await menu(db, both, ["Sourdough loaf", "Country bread"]);
  await menu(db, bread, ["Country bread"]);
  await sellAt(db, NEAR, both, [6]);
  await sellAt(db, NEAR, bread, [6]);

  const names = (await demand(db, ["sourdough", "bread"])).map((card) => card.name);
  assert.deepEqual(names, ["Both Loaves"]);
});

test("a matching menu line stays in the three lines, and an empty search stays alphabetical", async () => {
  const db = await database();
  await seedBase(db);
  const baker = "44444444-4444-4444-8444-444444444441";
  await addVendor(db, baker, "four-items", "Four Items");
  await menu(db, baker, ["Apples", "Beets", "Carrots", "Wildflower honey"]);
  await sellAt(db, NEAR, baker, [6]);

  const plain = (await demand(db, [])).find((card) => card.name === "Four Items");
  assert.deepEqual(plain?.products.map((item) => item.name), ["Apples", "Beets", "Carrots"]);

  const matched = (await demand(db, ["honey"])).find((card) => card.name === "Four Items");
  assert.equal(matched?.products[0]?.name, "Wildflower honey");
  assert.equal(matched?.products.some((item) => item.name === "Wildflower honey"), true);
  assert.equal(matched?.products.some((item) => item.name === "Carrots"), false);
});

test("a same-city stall with no coordinates sorts after a measured one, and a different day still counts", async () => {
  const db = await database();
  await seedBase(db);
  const measured = "44444444-4444-4444-8444-444444444442";
  const city = "44444444-4444-4444-8444-444444444443";
  const draft = "44444444-4444-4444-8444-444444444444";
  await addVendor(db, measured, "measured-honey", "Measured Honey");
  await addVendor(db, city, "city-honey", "City Honey");
  await addVendor(db, draft, "draft-honey", "Draft Honey", { status: "draft" });
  await menu(db, measured, ["Honey"]);
  await menu(db, city, ["Honey"]);
  await menu(db, draft, ["Honey"]);
  await sellAt(db, NEAR, measured, [0]);
  await sellAt(db, CITY, city, [6]);
  await sellAt(db, NEAR, draft, [6]);

  const cards = await demand(db, ["honey"]);
  assert.deepEqual(cards.map((card) => card.name), ["Measured Honey", "City Honey"]);
  const measuredCard = cards[0];
  const cityCard = cards[1];
  assert.equal(measuredCard?.weekday_overlap, false);
  assert.equal(typeof measuredCard?.distance_km, "number");
  assert.equal(cityCard?.same_city, true);
  assert.equal(cityCard?.distance_km, null);
});

test("a stall with no email is still recommended and the address stays out of the result", async () => {
  const db = await database();
  await seedBase(db);
  const quiet = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  await addVendor(db, quiet, "quiet-honey", "Quiet Honey", { email: null });
  await menu(db, quiet, ["Honey"]);
  await sellAt(db, NEAR, quiet, [6]);

  await setAuth(db, "authenticated", OWNER);
  const found = await db.query<{ result: { vendors: Card[] } }>(
    `select public.search_vendors_for_market(
      $1, $2::text[], null, true, false, true, false, false, '{}'::text[], 'nearest'
    ) as result`,
    [MARKET, ["honey"]],
  );
  const encoded = JSON.stringify(found.rows[0]?.result);
  const card = found.rows[0]?.result.vendors.find((row) => row.name === "Quiet Honey");
  assert.equal(card?.reachable, "none");
  assert.equal(encoded.includes("@"), false);
});

test("an invitation stays visible, cannot be sent twice, and hides the stall after they accept", async () => {
  const db = await database();
  await seedBase(db);
  const vendor = "13131313-1313-4131-8131-131313131313";
  await addVendor(db, vendor, "invited-honey", "Invited Honey", {
    email: "invited-honey@example.com",
    claimedBy: VENDOR_USER,
  });
  await menu(db, vendor, ["Honey"]);
  await sellAt(db, NEAR, vendor, [6]);

  const before = await demand(db, ["honey"]);
  assert.equal(before[0]?.name, "Invited Honey");
  assert.equal(before[0]?.invite_status, null);

  const sent = await db.query<{ id: string }>(
    "select public.send_market_vendor_invite($1, $2, 'Come sell honey with us.', $3::smallint[]) as id",
    [MARKET, vendor, [6]],
  );
  const inviteId = sent.rows[0]?.id;
  assert.ok(inviteId);
  const pending = await db.query<{ n: number }>(
    "select count(*)::int as n from public.market_vendor_invites where market_id = $1 and vendor_id = $2 and status = 'pending'",
    [MARKET, vendor],
  );
  assert.equal(pending.rows[0]?.n, 1);

  const waiting = await demand(db, ["honey"]);
  assert.equal(waiting[0]?.name, "Invited Honey");
  assert.equal(waiting[0]?.invite_status, "pending");

  const again = await expectRaise(() =>
    db.query(
      "select public.send_market_vendor_invite($1, $2, 'Once more.', $3::smallint[])",
      [MARKET, vendor, [6]],
    ),
  );
  assert.match(again.message, /already invited/);
  const stillOne = await db.query<{ n: number }>(
    "select count(*)::int as n from public.market_vendor_invites where market_id = $1 and vendor_id = $2 and status = 'pending'",
    [MARKET, vendor],
  );
  assert.equal(stillOne.rows[0]?.n, 1);

  await setAuth(db, "authenticated", VENDOR_USER);
  await db.query("select public.respond_market_vendor_invite($1, true, 'See you Saturday.')", [inviteId]);
  const names = (await demand(db, ["honey"])).map((card) => card.name);
  assert.equal(names.includes("Invited Honey"), false);

  await setAuth(db, "authenticated", STRANGER);
  const blocked = await expectRaise(() =>
    db.query(
      `select public.search_vendors_for_market($1, $2::text[], null, true, false, true, false, false, '{}'::text[], 'nearest')`,
      [MARKET, ["honey"]],
    ),
  );
  assert.equal(blocked.code, "42501");
});
