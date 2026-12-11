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
const DRAFT = "66666666-6666-4666-8666-666666666666";
const HASH = "ab".repeat(32);
const SAME = "cd".repeat(32);

const migration = readFileSync(join(root, "supabase/migrations/20261211183000_product_search_analytics.sql"), "utf8");
const sql = migration.slice(0, migration.indexOf("do $migration$"));

type Phrase = { phrase: string; last7: number; prev7: number; last30: number };
type Report = {
  asOf: string;
  empty: boolean;
  searches: { last7: number; prev7: number; last30: number };
  phrases: Phrase[];
  unmatched?: Phrase[];
};

test("repeats inside 30 minutes do not count, a draft does not count, and a phrase waits for a second browser", async () => {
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
        ('${MARKET}', 'st-lawrence-market', 'published', '${OWNER}');
      insert into public.vendors (id, slug, status, claimed_by) values
        ('${VENDOR}', 'carousel-bakery', 'published', '${OWNER}'),
        ('${DRAFT}', 'draft-stall', 'draft', '${OWNER}');
      ${sql}
    `);

    async function session(role: string, uid: string | null) {
      await db.query("update auth.session set role = $1, uid = $2", [role, uid]);
    }

    async function record(
      hash: string,
      at: string,
      phrase = "Sourdough",
      empty = false,
      vendors: string[] = ["carousel-bakery", "draft-stall"],
    ) {
      await db.query(
        "select public.record_product_search($1, $2, 'st-lawrence-market', $3, $4, $5)",
        [phrase, hash, vendors, empty, at],
      );
    }

    await session("service_role", null);
    await record(HASH, "2026-12-11T15:00:00Z");
    await record(HASH, "2026-12-11T15:20:00Z");
    await session("authenticated", OWNER);
    await record(SAME, "2026-12-11T15:30:00Z");
    await session("service_role", null);
    const afterOwner = await db.query<{ count: number }>(
      "select count(*)::int as count from public.product_search_daily",
    );
    assert.equal(afterOwner.rows[0]?.count, 2);

    await session("authenticated", OTHER);
    await assert.rejects(
      () => db.query("select public.product_search_report('market', $1, '2026-12-11')", [MARKET]),
      { code: "42501" },
    );

    await session("authenticated", OWNER);
    const alone = await db.query<{ product_search_report: Report }>(
      "select public.product_search_report('market', $1, '2026-12-11') as product_search_report",
      [MARKET],
    );
    const first = alone.rows[0]?.product_search_report;
    assert.ok(first);
    assert.equal(first.searches.last7, 1);
    assert.equal(first.phrases.length, 0);
    assert.equal(first.unmatched?.length, 0);

    const vendorAlone = await db.query<{ product_search_report: Report }>(
      "select public.product_search_report('vendor', $1, '2026-12-11') as product_search_report",
      [VENDOR],
    );
    const vendorFirst = vendorAlone.rows[0]?.product_search_report;
    assert.equal(vendorFirst?.searches.last7, 1);
    assert.equal(vendorFirst?.phrases.length, 0);
    assert.equal(vendorFirst?.unmatched, undefined);

    await session("service_role", null);
    await record(SAME, "2026-12-11T16:00:00Z");
    await record(HASH, "2026-12-11T16:40:00Z");
    await record(SAME, "2026-12-11T17:00:00Z", "Oysters", true, []);

    await session("authenticated", OWNER);
    const shared = await db.query<{ product_search_report: Report }>(
      "select public.product_search_report('market', $1, '2026-12-11') as product_search_report",
      [MARKET],
    );
    const report = shared.rows[0]?.product_search_report;
    assert.ok(report);
    assert.equal(report.empty, false);
    assert.equal(report.searches.last7, 4);
    assert.equal(report.phrases.length, 1);
    assert.equal(report.phrases[0]?.phrase, "sourdough");
    assert.equal(report.phrases[0]?.last7, 3);
    assert.equal(report.unmatched?.length, 0);

    await session("service_role", null);
    await record(HASH, "2026-12-11T18:00:00Z", "Oysters", true, []);
    await session("authenticated", OWNER);
    const missed = await db.query<{ product_search_report: Report }>(
      "select public.product_search_report('market', $1, '2026-12-11') as product_search_report",
      [MARKET],
    );
    const withMiss = missed.rows[0]?.product_search_report;
    assert.equal(withMiss?.unmatched?.[0]?.phrase, "oysters");
    assert.equal(withMiss?.phrases.some((row) => row.phrase === "oysters"), false);

    const draftRows = await db.query<{ count: number }>(
      "select count(*)::int as count from public.product_search_daily where listing_id = $1",
      [DRAFT],
    );
    assert.equal(draftRows.rows[0]?.count, 0);

    await session("authenticated", ADMIN);
    const asAdmin = await db.query(
      "select public.product_search_report('vendor', $1, '2026-12-11') as product_search_report",
      [VENDOR],
    );
    assert.equal(asAdmin.rows.length, 1);

    await db.exec("grant usage on schema public to authenticated, anon");
    await session("authenticated", OTHER);
    await db.exec("set role authenticated");
    await assert.rejects(() => db.query("select * from public.product_search_daily"), /permission denied/);
    await assert.rejects(() => db.query("select * from public.product_search_seen"), /permission denied/);
    await db.exec("reset role");

    await db.query("delete from public.markets where id = $1", [MARKET]);
    const left = await db.query<{ count: number }>(
      "select count(*)::int as count from public.product_search_daily where listing_id = $1",
      [MARKET],
    );
    assert.equal(left.rows[0]?.count, 0);
    const seen = await db.query<{ count: number }>(
      "select count(*)::int as count from public.product_search_seen where listing_id = $1",
      [MARKET],
    );
    assert.equal(seen.rows[0]?.count, 0);
  } finally {
    await db.close();
  }
});
