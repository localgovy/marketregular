import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = "supabase/migrations/20261206120000_postgres_session_listing_columns.sql";
const MARKET = "55555555-5555-4555-8555-555555555555";
const OTHER_MARKET = "66666666-6666-4666-8666-666666666666";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const schema = `
create schema if not exists auth;
create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
$$;

create role anon;
create role authenticated;
create role service_role;
create role authenticator noinherit;
grant anon, authenticated, service_role to authenticator;
grant usage on schema auth to anon, authenticated, service_role, authenticator;
grant execute on function auth.role() to anon, authenticated, service_role, authenticator;

create type public.listing_status as enum ('draft', 'published');
create table public.profiles (
  id uuid primary key
);
create table public.markets (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  lat double precision,
  lng double precision,
  geofence_radius_m integer not null default 250,
  status public.listing_status not null default 'draft',
  featured boolean not null default false,
  review_count integer not null default 0,
  rating_avg numeric(3, 2),
  claimed_by uuid references public.profiles (id)
);
create table public.vendors (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  status public.listing_status not null default 'draft',
  claimed_by uuid references public.profiles (id),
  review_count integer not null default 0,
  rating_avg numeric(3, 2),
  selling_approved boolean not null default false,
  created_by_market_id uuid references public.markets (id)
);
`;

async function database(t: TestContext) {
  const db = new PGlite({ username: "postgres" });
  t.after(() => db.close());
  await db.exec(schema);
  await db.exec(readFileSync(join(root, migration), "utf8"));
  await db.exec(`
    create trigger protect_market_privilege_columns
      before update on public.markets
      for each row execute function public.protect_market_privilege_columns();
    create trigger protect_vendor_privilege_columns
      before update on public.vendors
      for each row execute function public.protect_vendor_privilege_columns();
    grant select, update on public.markets, public.vendors to anon, authenticated, service_role, authenticator;
  `);
  await db.query(
    "insert into public.profiles (id) values ($1), ($2)",
    [OWNER, OTHER],
  );
  await db.query(
    `insert into public.markets (id, slug, name, lat, lng, status, claimed_by)
     values ($1, 'withrow', 'Withrow', 43, -79, 'published', $2),
            ($3, 'east-end', 'East End', 43, -79, 'published', null)`,
    [MARKET, OWNER, OTHER_MARKET],
  );
  await db.query(
    `insert into public.vendors (id, slug, name, status, claimed_by)
     values ($1, 'river-fruit', 'River Fruit', 'published', $2)`,
    [VENDOR, OWNER],
  );
  return db;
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

async function setClaims(db: PGlite, role: string | null) {
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    role == null ? "" : JSON.stringify({ role }),
  ]);
}

async function marketRow(db: PGlite) {
  const result = await db.query<{
    slug: string;
    status: string;
    lat: number;
    lng: number;
    featured: boolean;
    geofence_radius_m: number;
    review_count: number;
    rating_avg: string | null;
    claimed_by: string;
  }>(
    `select slug, status::text as status, lat, lng, featured, geofence_radius_m, review_count,
            rating_avg::text as rating_avg, claimed_by::text as claimed_by
     from public.markets where id = $1`,
    [MARKET],
  );
  return result.rows[0];
}

async function vendorRow(db: PGlite) {
  const result = await db.query<{
    slug: string;
    status: string;
    claimed_by: string;
    review_count: number;
    rating_avg: string | null;
    selling_approved: boolean;
    created_by_market_id: string | null;
  }>(
    `select slug, status::text as status, claimed_by::text as claimed_by, review_count,
            rating_avg::text as rating_avg, selling_approved, created_by_market_id::text as created_by_market_id
     from public.vendors where id = $1`,
    [VENDOR],
  );
  return result.rows[0];
}

test("a plain postgres session can change listing columns only", async (t) => {
  const db = await database(t);
  const booted = await db.query<{ session_user: string; role: string }>(
    "select session_user::text as session_user, current_setting('role', true) as role",
  );
  assert.equal(booted.rows[0]?.session_user, "postgres");
  assert.equal(booted.rows[0]?.role, "postgres");
  await db.query("update public.markets set lng = -80 where id = $1", [MARKET]);
  assert.equal(Number((await marketRow(db))?.lng), -80);

  await db.exec("reset role");
  const who = await db.query<{ session_user: string; role: string }>(
    "select session_user::text as session_user, current_setting('role', true) as role",
  );
  assert.deepEqual(who.rows, [{ session_user: "postgres", role: "none" }]);

  const privileges = await db.query<{
    market_anon: boolean;
    market_authenticated: boolean;
    market_public: boolean;
    vendor_anon: boolean;
    vendor_authenticated: boolean;
    vendor_public: boolean;
  }>(`
    select has_function_privilege('anon', 'public.protect_market_privilege_columns()', 'execute') as market_anon,
           has_function_privilege('authenticated', 'public.protect_market_privilege_columns()', 'execute') as market_authenticated,
           has_function_privilege('public', 'public.protect_market_privilege_columns()', 'execute') as market_public,
           has_function_privilege('anon', 'public.protect_vendor_privilege_columns()', 'execute') as vendor_anon,
           has_function_privilege('authenticated', 'public.protect_vendor_privilege_columns()', 'execute') as vendor_authenticated,
           has_function_privilege('public', 'public.protect_vendor_privilege_columns()', 'execute') as vendor_public
  `);
  assert.equal(privileges.rows[0]?.market_anon, false);
  assert.equal(privileges.rows[0]?.market_authenticated, false);
  assert.equal(privileges.rows[0]?.market_public, false);
  assert.equal(privileges.rows[0]?.vendor_anon, false);
  assert.equal(privileges.rows[0]?.vendor_authenticated, false);
  assert.equal(privileges.rows[0]?.vendor_public, false);

  await db.query(
    "update public.markets set slug = 'withrow-park', status = 'draft', lat = 44, lng = -80 where id = $1",
    [MARKET],
  );
  await db.query(
    "update public.vendors set slug = 'river-fruit-co', status = 'draft' where id = $1",
    [VENDOR],
  );
  const market = await marketRow(db);
  const vendor = await vendorRow(db);
  assert.equal(market?.slug, "withrow-park");
  assert.equal(market?.status, "draft");
  assert.equal(Number(market?.lat), 44);
  assert.equal(Number(market?.lng), -80);
  assert.equal(vendor?.slug, "river-fruit-co");
  assert.equal(vendor?.status, "draft");

  const marketDenied = [
    "update public.markets set featured = true where id = $1",
    "update public.markets set geofence_radius_m = 100 where id = $1",
    "update public.markets set review_count = 9 where id = $1",
    "update public.markets set rating_avg = 4.5 where id = $1",
    "update public.markets set claimed_by = null where id = $1",
    "update public.markets set slug = 'stolen', featured = true where id = $1",
  ];
  for (const sql of marketDenied) {
    const raised = await expectRaise(() => db.query(sql, [MARKET]));
    assert.equal(raised.code, "42501", sql);
    assert.match(raised.message, /listing privilege columns cannot be changed/, sql);
  }
  const vendorDenied: Array<[string, unknown[]]> = [
    ["update public.vendors set claimed_by = null where id = $1", [VENDOR]],
    ["update public.vendors set review_count = 4 where id = $1", [VENDOR]],
    ["update public.vendors set rating_avg = 3 where id = $1", [VENDOR]],
    ["update public.vendors set selling_approved = true where id = $1", [VENDOR]],
    ["update public.vendors set created_by_market_id = $2 where id = $1", [VENDOR, OTHER_MARKET]],
    ["update public.vendors set status = 'published', selling_approved = true where id = $1", [VENDOR]],
  ];
  for (const [sql, params] of vendorDenied) {
    const raised = await expectRaise(() => db.query(sql, params));
    assert.equal(raised.code, "42501", sql);
    assert.match(raised.message, /listing privilege columns cannot be changed/, sql);
  }

  const after = await marketRow(db);
  const vendorAfter = await vendorRow(db);
  assert.equal(after?.slug, "withrow-park");
  assert.equal(after?.featured, false);
  assert.equal(after?.geofence_radius_m, 250);
  assert.equal(after?.review_count, 0);
  assert.equal(after?.rating_avg, null);
  assert.equal(after?.claimed_by, OWNER);
  assert.equal(vendorAfter?.slug, "river-fruit-co");
  assert.equal(vendorAfter?.status, "draft");
  assert.equal(vendorAfter?.claimed_by, OWNER);
  assert.equal(vendorAfter?.review_count, 0);
  assert.equal(vendorAfter?.rating_avg, null);
  assert.equal(vendorAfter?.selling_approved, false);
  assert.equal(vendorAfter?.created_by_market_id, null);
});

test("set role authenticated or anon keeps listing columns locked", async (t) => {
  const db = await database(t);

  for (const role of ["authenticated", "anon"] as const) {
    await setClaims(db, role);
    await db.exec(`set role ${role}`);
    const market = await expectRaise(() =>
      db.query(
        "update public.markets set slug = 'stolen', status = 'draft', lat = 1, lng = 2 where id = $1",
        [MARKET],
      ),
    );
    const vendor = await expectRaise(() =>
      db.query("update public.vendors set slug = 'stolen', status = 'draft' where id = $1", [VENDOR]),
    );
    await db.exec("reset role");
    await setClaims(db, null);
    assert.equal(market.code, "42501", role);
    assert.match(market.message, /listing privilege columns cannot be changed/, role);
    assert.equal(vendor.code, "42501", role);
    assert.match(vendor.message, /listing privilege columns cannot be changed/, role);
  }

  assert.equal((await marketRow(db))?.slug, "withrow");
  assert.equal((await marketRow(db))?.status, "published");
  assert.equal(Number((await marketRow(db))?.lat), 43);
  assert.equal((await vendorRow(db))?.slug, "river-fruit");
  assert.equal((await vendorRow(db))?.status, "published");
});

test("an authenticator session cannot change listing columns", async (t) => {
  const db = await database(t);
  await setClaims(db, "authenticated");
  await db.exec("set session authorization authenticator");
  await db.exec("set role authenticated");
  const who = await db.query<{ session_user: string; current_user: string; role: string }>(
    "select session_user::text as session_user, current_user::text as current_user, current_setting('role', true) as role",
  );
  assert.deepEqual(who.rows[0], {
    session_user: "authenticator",
    current_user: "authenticated",
    role: "authenticated",
  });
  const raised = await expectRaise(() =>
    db.query("update public.markets set slug = 'stolen', status = 'draft', lat = 1 where id = $1", [MARKET]),
  );
  await db.exec("reset role");
  await db.exec("reset session authorization");
  assert.equal(raised.code, "42501");
  assert.match(raised.message, /listing privilege columns cannot be changed/);
  assert.equal((await marketRow(db))?.slug, "withrow");
});

test("service_role still bypasses the guard, and the role alone does not", async (t) => {
  const db = await database(t);

  await setClaims(db, null);
  await db.exec("set role service_role");
  const withoutJwt = await expectRaise(() =>
    db.query("update public.markets set featured = true where id = $1", [MARKET]),
  );
  await db.exec("reset role");
  assert.equal(withoutJwt.code, "42501");
  assert.match(withoutJwt.message, /listing privilege columns cannot be changed/);
  assert.equal((await marketRow(db))?.featured, false);

  await setClaims(db, "service_role");
  await db.exec("set role service_role");
  const acting = await db.query<{ role: string | null }>("select auth.role() as role");
  assert.equal(acting.rows[0]?.role, "service_role");
  await db.query("update public.markets set featured = true, claimed_by = $2 where id = $1", [MARKET, OTHER]);
  await db.query(
    "update public.vendors set selling_approved = true, created_by_market_id = $2 where id = $1",
    [VENDOR, OTHER_MARKET],
  );
  await db.exec("reset role");
  await setClaims(db, null);

  const market = await marketRow(db);
  const vendor = await vendorRow(db);
  assert.equal(market?.featured, true);
  assert.equal(market?.claimed_by, OTHER);
  assert.equal(vendor?.selling_approved, true);
  assert.equal(vendor?.created_by_market_id, OTHER_MARKET);

  const lockedAgain = await expectRaise(() =>
    db.query("update public.markets set featured = false where id = $1", [MARKET]),
  );
  assert.equal(lockedAgain.code, "42501");
  assert.equal((await marketRow(db))?.featured, true);
  await db.query("update public.markets set slug = 'withrow-park' where id = $1", [MARKET]);
  assert.equal((await marketRow(db))?.slug, "withrow-park");
});
