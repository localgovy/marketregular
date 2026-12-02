import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { optOutsForUpkeep } from "../src/lib/maintenance-sections.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const MARKET = "55555555-5555-4555-8555-555555555555";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const LEGACY_VENDOR = "66666666-6666-4666-8666-666666666666";
const LEGACY_MARKET = "77777777-7777-4777-8777-777777777777";
const HALIBURTON = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MALVERN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const migration = "supabase/migrations/20261005202516_maintenance_opt_outs.sql";
const fixes = "supabase/migrations/20261005211604_portal_account_editor_fixes.sql";
const upkeepMigration = "supabase/migrations/20261201203500_listing_upkeep.sql";
const sectionsMigration = "supabase/migrations/20261202120000_listing_upkeep_sections.sql";
const EVERY_VENDOR_KEY = optOutsForUpkeep("vendor", "manual");
const EVERY_MARKET_KEY = optOutsForUpkeep("market", "manual");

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
create role anon;
create role authenticated;
create role service_role;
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
create table auth.users (
  id uuid primary key,
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

${extractFunction(fixes, "password_change_pending")}
${extractFunction(migration, "maintenance_opt_outs_ok")}

create table public.markets (
  id uuid primary key,
  name text not null,
  claimed_by uuid,
  maintenance_opt_outs text[] not null default '{}',
  constraint markets_maintenance_opt_outs_ok
    check (public.maintenance_opt_outs_ok('market', maintenance_opt_outs))
);
create table public.vendors (
  id uuid primary key,
  name text not null,
  claimed_by uuid,
  maintenance_opt_outs text[] not null default '{}',
  constraint vendors_maintenance_opt_outs_ok
    check (public.maintenance_opt_outs_ok('vendor', maintenance_opt_outs))
);

${extractFunction("supabase/migrations/20261003180410_security_checkout_and_password_lockdown.sql", "owns_vendor")}
${extractFunction("supabase/migrations/20261005180000_market_portal.sql", "owns_market")}
${extractFunction(migration, "save_owned_maintenance_opt_outs")}
`;

async function database() {
  const db = new PGlite();
  await db.exec(schema);
  await db.query(
    "insert into public.markets (id, name, claimed_by) values ($1, 'Withrow', $2)",
    [MARKET, OWNER],
  );
  await db.query(
    "insert into public.vendors (id, name, claimed_by) values ($1, 'River Fruit', $2)",
    [VENDOR, OWNER],
  );
  await db.query(
    "insert into public.vendors (id, name, maintenance_opt_outs) values ($1, 'Zebra Honey', '{menu}')",
    [LEGACY_VENDOR],
  );
  await db.query(
    "insert into public.markets (id, name, claimed_by, maintenance_opt_outs) values ($1, 'Haliburton', $2, '{roster}')",
    [LEGACY_MARKET, OTHER],
  );
  await db.query(
    "insert into public.markets (id, name, maintenance_opt_outs) values ($1, 'Haliburton Farmers'' Market', '{roster}')",
    [HALIBURTON],
  );
  await db.query(
    "insert into public.markets (id, name, maintenance_opt_outs) values ($1, 'Malvern Urban Farm Farmers Market', '{hours,links}')",
    [MALVERN],
  );
  await db.exec(readFileSync(join(root, upkeepMigration), "utf8"));
  await db.exec(readFileSync(join(root, sectionsMigration), "utf8"));
  return db;
}

async function setAuth(db: PGlite, role: string, uid: string | null, claims: Record<string, unknown> = {}) {
  await db.query("update auth.session set role = $1, uid = $2, claims = $3::jsonb", [
    role,
    uid,
    JSON.stringify(claims),
  ]);
  if (!uid) return;
  const meta =
    claims.app_metadata && typeof claims.app_metadata === "object" ? claims.app_metadata : {};
  await db.query(
    `insert into auth.users (id, raw_app_meta_data) values ($1, $2::jsonb)
     on conflict (id) do update set raw_app_meta_data = excluded.raw_app_meta_data`,
    [uid, JSON.stringify(meta)],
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

async function optOuts(db: PGlite, table: "vendors" | "markets", id: string) {
  const result = await db.query<{ maintenance_opt_outs: string[] }>(
    `select maintenance_opt_outs from public.${table} where id = $1`,
    [id],
  );
  return result.rows[0]?.maintenance_opt_outs ?? null;
}

async function listing(db: PGlite, table: "vendors" | "markets", id: string) {
  const result = await db.query<{ upkeep: string; maintenance_opt_outs: string[] }>(
    `select upkeep, maintenance_opt_outs from public.${table} where id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? { upkeep: row.upkeep, maintenance_opt_outs: row.maintenance_opt_outs } : null;
}

function save(db: PGlite, kind: string, id: string, sections: string[] | null) {
  return db.query("select public.save_owned_maintenance_opt_outs($1, $2, $3::text[])", [kind, id, sections]);
}

test("only the owner can replace opt-outs, and a bad list changes nothing", async () => {
  const db = await database();
  await setAuth(db, "authenticated", OTHER);
  const stranger = await expectRaise(() => save(db, "vendor", VENDOR, ["menu"]));
  assert.equal(stranger.code, "42501");
  assert.deepEqual(await optOuts(db, "vendors", VENDOR), []);

  await setAuth(db, "authenticated", OWNER);
  const unknown = await expectRaise(() => save(db, "vendor", VENDOR, ["nope"]));
  assert.match(unknown.message, /That section is not allowed/);
  assert.deepEqual(await optOuts(db, "vendors", VENDOR), []);

  const duplicate = await expectRaise(() => save(db, "vendor", VENDOR, ["about", "about"]));
  assert.match(duplicate.message, /That section is not allowed/);
  assert.deepEqual(await optOuts(db, "vendors", VENDOR), []);

  const wrongKind = await expectRaise(() => save(db, "market", MARKET, ["menu"]));
  assert.match(wrongKind.message, /That section is not allowed/);
  assert.deepEqual(await optOuts(db, "markets", MARKET), []);

  const empty = await expectRaise(() => save(db, "vendor", VENDOR, null));
  assert.match(empty.message, /That section is not allowed/);
  assert.deepEqual(await optOuts(db, "vendors", VENDOR), []);

  await save(db, "vendor", VENDOR, EVERY_VENDOR_KEY);
  assert.deepEqual(await listing(db, "vendors", VENDOR), { upkeep: "manual", maintenance_opt_outs: EVERY_VENDOR_KEY });
  await save(db, "vendor", VENDOR, ["logo"]);
  assert.deepEqual(await listing(db, "vendors", VENDOR), { upkeep: "sections", maintenance_opt_outs: ["logo"] });
  await save(db, "vendor", VENDOR, []);
  assert.deepEqual(await listing(db, "vendors", VENDOR), { upkeep: "marketregular", maintenance_opt_outs: [] });

  await save(db, "market", MARKET, ["hours", "place"]);
  assert.deepEqual(await listing(db, "markets", MARKET), { upkeep: "sections", maintenance_opt_outs: ["place", "hours"] });

  await setAuth(db, "authenticated", OWNER, { app_metadata: { must_set_password: true } });
  const pending = await expectRaise(() => save(db, "vendor", VENDOR, ["tags"]));
  assert.equal(pending.code, "42501");
  assert.deepEqual(await optOuts(db, "vendors", VENDOR), []);
});

test("upkeep backfills partial opt-outs, moves with the array, and states the seeder contract", async () => {
  const db = await database();
  const manualVendor = { upkeep: "manual", maintenance_opt_outs: EVERY_VENDOR_KEY };
  const manualMarket = { upkeep: "manual", maintenance_opt_outs: EVERY_MARKET_KEY };
  const seeded = { upkeep: "marketregular", maintenance_opt_outs: [] };

  assert.deepEqual(await listing(db, "vendors", LEGACY_VENDOR), manualVendor);
  assert.deepEqual(await listing(db, "markets", LEGACY_MARKET), manualMarket);
  assert.deepEqual(await listing(db, "vendors", VENDOR), seeded);
  assert.deepEqual(await listing(db, "markets", MARKET), seeded);
  assert.deepEqual(await listing(db, "markets", HALIBURTON), { upkeep: "sections", maintenance_opt_outs: ["roster"] });
  assert.deepEqual(await listing(db, "markets", MALVERN), { upkeep: "sections", maintenance_opt_outs: ["links", "hours"] });
  assert.deepEqual(await listing(db, "markets", LEGACY_MARKET), manualMarket);

  await db.query("update public.vendors set upkeep = 'manual' where id = $1", [VENDOR]);
  assert.deepEqual(await listing(db, "vendors", VENDOR), manualVendor);
  await db.query("update public.vendors set upkeep = 'marketregular' where id = $1", [VENDOR]);
  assert.deepEqual(await listing(db, "vendors", VENDOR), seeded);

  await db.query("update public.markets set upkeep = 'marketregular', maintenance_opt_outs = '{hours}' where id = $1", [
    LEGACY_MARKET,
  ]);
  assert.deepEqual(await listing(db, "markets", LEGACY_MARKET), seeded);

  await db.query("update public.vendors set claimed_by = $2 where id = $1", [LEGACY_VENDOR, OWNER]);
  assert.deepEqual(await listing(db, "vendors", LEGACY_VENDOR), manualVendor);

  const NEW_VENDOR = "88888888-8888-4888-8888-888888888888";
  const NEW_MARKET = "99999999-9999-4999-8999-999999999999";
  await db.query("insert into public.vendors (id, name, maintenance_opt_outs) values ($1, 'Pie Stand', '{tags}')", [
    NEW_VENDOR,
  ]);
  assert.deepEqual(await listing(db, "vendors", NEW_VENDOR), { upkeep: "sections", maintenance_opt_outs: ["tags"] });
  await db.query("update public.vendors set claimed_by = $2 where id = $1", [NEW_VENDOR, OWNER]);
  assert.deepEqual(await listing(db, "vendors", NEW_VENDOR), { upkeep: "sections", maintenance_opt_outs: ["tags"] });
  await db.query("update public.vendors set upkeep = 'sections', maintenance_opt_outs = '{}' where id = $1", [NEW_VENDOR]);
  assert.deepEqual(await listing(db, "vendors", NEW_VENDOR), seeded);
  await db.query("insert into public.markets (id, name) values ($1, 'Dufferin Grove')", [NEW_MARKET]);
  assert.deepEqual(await listing(db, "markets", NEW_MARKET), seeded);

  const unknown = await expectRaise(() => db.query("update public.vendors set upkeep = 'auto' where id = $1", [VENDOR]));
  assert.match(unknown.message, /vendors_upkeep_ok/);
  assert.deepEqual(await listing(db, "vendors", VENDOR), seeded);

  const comments = await db.query<{ table_name: string; comment: string }>(
    `select c.relname as table_name, col_description(c.oid, a.attnum) as comment
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     where c.relname in ('vendors', 'markets') and a.attname = 'upkeep'`,
  );
  assert.equal(comments.rows.length, 2);
  for (const { comment } of comments.rows) {
    assert.match(comment, /marketregular: seed this (vendor|market), including when claimed_by is set/);
    assert.match(comment, /manual: skip this/);
    assert.match(comment, /sections: seed this (vendor|market), including when claimed_by is set, but skip the sections named in maintenance_opt_outs/);
    assert.match(comment, /Do not skip a (vendor|market) only because it is claimed/);
    assert.match(comment, /If upkeep and maintenance_opt_outs disagree, follow upkeep/);
    assert.match(comment, /sections with an empty list means marketregular/);
  }
});
