import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const MARKET = "55555555-5555-4555-8555-555555555555";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const HASH = "ab".repeat(32);
const SAME = "cd".repeat(32);

const migration = readFileSync(join(root, "supabase/migrations/20261208181000_listing_audience.sql"), "utf8");
const sql = migration.slice(0, migration.indexOf("do $migration$"));

function metric(report: { metrics: { metric: string; last7: number; prev7: number; last30: number }[] }, name: string) {
  const row = report.metrics.find((item) => item.metric === name);
  assert.ok(row, name);
  return row;
}

test("owners read their own totals, repeats inside 30 minutes do not count, and admins can read any listing", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema if not exists auth;
      create table auth.session (role text, uid uuid);
      insert into auth.session (role, uid) values ('anon', null);
      create function auth.role() returns text language sql stable as $$ select role from auth.session $$;
      create function auth.uid() returns uuid language sql stable as $$ select uid from auth.session $$;
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.profiles (id uuid primary key, role text not null default 'user');
      create table public.markets (
        id uuid primary key,
        slug text not null unique,
        status text not null,
        claimed_by uuid
      );
      create table public.vendors (
        id uuid primary key,
        slug text not null unique,
        status text not null,
        claimed_by uuid
      );
      create table public.saves (
        user_id uuid not null,
        kind text not null,
        slug text not null,
        created_at timestamptz not null default now(),
        primary key (user_id, kind, slug)
      );
      create function public.is_admin() returns boolean language sql stable security definer
        set search_path to 'public' as $$
        select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
      $$;
      create function public.owns_market(p_id uuid) returns boolean language sql stable security definer
        set search_path to 'public' as $$
        select exists (select 1 from public.markets where id = p_id and claimed_by = auth.uid())
      $$;
      create function public.owns_vendor(p_id uuid) returns boolean language sql stable security definer
        set search_path to 'public' as $$
        select exists (select 1 from public.vendors where id = p_id and claimed_by = auth.uid())
      $$;
      insert into public.profiles (id, role) values ('${OWNER}', 'user'), ('${OTHER}', 'user'), ('${ADMIN}', 'admin');
      insert into public.markets (id, slug, status, claimed_by) values
        ('${MARKET}', 'wychwood-barns', 'published', '${OWNER}');
      insert into public.vendors (id, slug, status, claimed_by) values
        ('${VENDOR}', 'draft-stall', 'draft', '${OWNER}');
      ${sql}
    `);

    async function session(role: string, uid: string | null) {
      await db.query("update auth.session set role = $1, uid = $2", [role, uid]);
    }

    await session("service_role", null);
    const first = await db.query<{ record_listing_traffic: boolean }>(
      "select public.record_listing_traffic('market', $1, 'page_view', $2, $3)",
      [MARKET, HASH, "2026-12-08T15:00:00Z"],
    );
    assert.equal(first.rows[0]?.record_listing_traffic, true);
    const repeat = await db.query<{ record_listing_traffic: boolean }>(
      "select public.record_listing_traffic('market', $1, 'page_view', $2, $3)",
      [MARKET, HASH, "2026-12-08T15:20:00Z"],
    );
    assert.equal(repeat.rows[0]?.record_listing_traffic, false);
    const later = await db.query<{ record_listing_traffic: boolean }>(
      "select public.record_listing_traffic('market', $1, 'website', $2, $3)",
      [MARKET, HASH, "2026-12-01T15:00:00Z"],
    );
    assert.equal(later.rows[0]?.record_listing_traffic, true);
    const draft = await db.query<{ record_listing_traffic: boolean }>(
      "select public.record_listing_traffic('vendor', $1, 'page_view', $2, $3)",
      [VENDOR, HASH, "2026-12-08T15:00:00Z"],
    );
    assert.equal(draft.rows[0]?.record_listing_traffic, false);
    await session("authenticated", OWNER);
    const blocked = await db.query<{ record_listing_traffic: boolean }>(
      "select public.record_listing_traffic('market', $1, 'page_view', $2, $3)",
      [MARKET, SAME, "2026-12-08T16:00:00Z"],
    );
    assert.equal(blocked.rows[0]?.record_listing_traffic, false);

    await db.exec(`
      insert into public.saves (user_id, kind, slug, created_at) values
        ('${OTHER}', 'market', 'wychwood-barns', '2026-12-08T18:00:00Z'),
        ('${ADMIN}', 'market', 'wychwood-barns', '2026-11-30T18:00:00Z'),
        ('${OWNER}', 'market', 'wychwood-barns', '2026-10-01T18:00:00Z');
    `);

    await session("authenticated", OTHER);
    await assert.rejects(
      () => db.query("select public.listing_audience_report('market', $1, '2026-12-08')", [MARKET]),
      { code: "42501" },
    );

    await session("authenticated", OWNER);
    const own = await db.query<{ listing_audience_report: { asOf: string; empty: boolean; metrics: { metric: string; last7: number; prev7: number; last30: number }[] } }>(
      "select public.listing_audience_report('market', $1, '2026-12-08') as listing_audience_report",
      [MARKET],
    );
    const report = own.rows[0]?.listing_audience_report;
    assert.ok(report);
    assert.equal(report.asOf, "2026-12-08");
    assert.equal(report.empty, false);
    assert.equal(metric(report, "page_view").last7, 1);
    assert.equal(metric(report, "page_view").prev7, 0);
    assert.equal(metric(report, "page_view").last30, 1);
    assert.equal(metric(report, "website").last7, 0);
    assert.equal(metric(report, "website").prev7, 1);
    assert.equal(metric(report, "website").last30, 1);
    assert.equal(metric(report, "save").last7, 1);
    assert.equal(metric(report, "save").prev7, 1);
    assert.equal(metric(report, "save").last30, 2);

    const evening = await db.query<{ day: string }>(
      "select (timezone('America/Toronto', $1::timestamptz))::date::text as day",
      ["2026-12-08T04:30:00Z"],
    );
    assert.equal(evening.rows[0]?.day, "2026-12-07");

    await session("authenticated", ADMIN);
    const asAdmin = await db.query(
      "select public.listing_audience_report('market', $1, '2026-12-08') as listing_audience_report",
      [MARKET],
    );
    assert.equal(asAdmin.rows.length, 1);

    await session("service_role", null);
    const asService = await db.query(
      "select public.listing_audience_report('market', $1, '2026-12-08') as listing_audience_report",
      [MARKET],
    );
    assert.equal(asService.rows.length, 1);

    await db.exec("grant usage on schema public to authenticated, anon");
    await session("authenticated", OTHER);
    await db.exec("set role authenticated");
    const hidden = await db.query<{ count: number }>(
      "select count(*)::int as count from public.listing_traffic_daily",
    );
    assert.equal(hidden.rows[0]?.count, 0);
    await assert.rejects(() => db.query("select * from public.listing_traffic_seen"), /permission denied/);
    await db.exec("reset role");

    await session("authenticated", OWNER);
    await db.exec("set role authenticated");
    const visible = await db.query<{ count: number }>(
      "select count(*)::int as count from public.listing_traffic_daily",
    );
    assert.equal(visible.rows[0]?.count, 2);
    await db.exec("reset role");

    await db.query("delete from public.markets where id = $1", [MARKET]);
    const left = await db.query<{ count: number }>("select count(*)::int as count from public.listing_traffic_daily");
    assert.equal(left.rows[0]?.count, 0);
    const seen = await db.query<{ count: number }>("select count(*)::int as count from public.listing_traffic_seen");
    assert.equal(seen.rows[0]?.count, 0);
  } finally {
    await db.close();
  }
});
