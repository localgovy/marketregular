import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { listingFromInput, listingSaveSlug, parseListingDetail } from "@/lib/listing-saves";
import { parseProductDetail, productDetailJson, productFromInput, productSaveSlug } from "@/lib/product-saves";
import { followSaveSlug, storedSaveSlug } from "@/lib/save-aliases";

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

test("a stored save slug follows one alias hop", () => {
  const aliases = [{ kind: "vendor" as const, from: "honey-world", to: "honey-world-east" }];
  assert.equal(followSaveSlug(aliases, "vendor", "honey-world"), "honey-world-east");
  assert.equal(followSaveSlug(aliases, "market", "honey-world"), "honey-world");
  assert.equal(storedSaveSlug(aliases, "vendor", ["honey-world"], "honey-world-east"), "honey-world");
  assert.equal(
    storedSaveSlug(aliases, "vendor", ["honey-world-east", "honey-world"], "honey-world-east"),
    "honey-world-east",
  );
});

test("a slug rename moves saves onto the new slug and keeps the earlier date", async () => {
  const db = new PGlite();
  const move = readFileSync(join(root, "supabase/migrations/20261209190000_rename_embedded_saves.sql"), "utf8");
  try {
    await db.exec(`
      create schema if not exists private;
      create role anon;
      create role authenticated;
      create table public.markets (
        id uuid primary key,
        slug text not null unique
      );
      create table public.vendors (
        id uuid primary key,
        slug text not null unique
      );
      create table public.saves (
        user_id uuid not null,
        kind text not null,
        slug text not null,
        detail jsonb,
        created_at timestamptz not null default now(),
        primary key (user_id, kind, slug)
      );
      create table public.listing_slug_aliases (
        kind text not null check (kind in ('market', 'vendor')),
        from_slug text not null,
        to_slug text not null,
        created_at timestamptz not null default now(),
        primary key (kind, from_slug),
        check (from_slug <> to_slug)
      );
      ${move}
      create trigger markets_record_slug_alias
        after update of slug on public.markets
        for each row
        when (old.slug is distinct from new.slug)
        execute function private.record_listing_slug_alias('market');
      create trigger vendors_record_slug_alias
        after update of slug on public.vendors
        for each row
        when (old.slug is distinct from new.slug)
        execute function private.record_listing_slug_alias('vendor');
    `);

    await db.exec(`
      insert into public.markets (id, slug) values ('${MARKET}', 'wychwood-barns');
      insert into public.vendors (id, slug) values ('${VENDOR}', 'honey-world');
      insert into public.saves (user_id, kind, slug, created_at) values
        ('${OWNER}', 'market', 'wychwood-barns', '2026-11-01T15:00:00Z'),
        ('${OTHER}', 'market', 'wychwood-barns', '2026-11-20T15:00:00Z'),
        ('${OTHER}', 'market', 'wychwood-barns-west', '2026-12-01T15:00:00Z'),
        ('${OWNER}', 'vendor', 'wychwood-barns', '2026-10-01T15:00:00Z'),
        ('${OWNER}', 'vendor', 'honey-world', '2026-12-02T15:00:00Z'),
        ('${OTHER}', 'listing', 'wychwood-barns', '2026-11-01T15:00:00Z');
    `);

    await db.query("update public.markets set slug = $1 where id = $2", ["wychwood-barns-west", MARKET]);

    const marketSaves = await db.query<{ user_id: string; slug: string; created_at: string }>(
      `select user_id::text, slug, created_at::text
       from public.saves
       where kind = 'market'
       order by user_id`,
    );
    assert.deepEqual(
      marketSaves.rows.map((row) => ({
        user_id: row.user_id,
        slug: row.slug,
        created_at: new Date(row.created_at).toISOString(),
      })),
      [
        { user_id: OWNER, slug: "wychwood-barns-west", created_at: "2026-11-01T15:00:00.000Z" },
        { user_id: OTHER, slug: "wychwood-barns-west", created_at: "2026-11-20T15:00:00.000Z" },
      ],
    );

    const untouched = await db.query<{ kind: string; slug: string }>(
      `select kind, slug from public.saves
       where kind <> 'market'
       order by kind, slug`,
    );
    assert.deepEqual(untouched.rows, [
      { kind: "listing", slug: "wychwood-barns" },
      { kind: "vendor", slug: "honey-world" },
      { kind: "vendor", slug: "wychwood-barns" },
    ]);

    const alias = await db.query<{ from_slug: string; to_slug: string }>(
      "select from_slug, to_slug from public.listing_slug_aliases where kind = 'market'",
    );
    assert.deepEqual(alias.rows, [{ from_slug: "wychwood-barns", to_slug: "wychwood-barns-west" }]);

    await db.query("update public.vendors set slug = $1 where id = $2", ["honey-world-east", VENDOR]);
    const vendorSave = await db.query<{ slug: string; created_at: string }>(
      `select slug, created_at::text from public.saves
       where kind = 'vendor' and user_id = $1 and slug like 'honey-world%'`,
      [OWNER],
    );
    assert.equal(vendorSave.rows[0]?.slug, "honey-world-east");
    assert.equal(new Date(vendorSave.rows[0]?.created_at ?? "").toISOString(), "2026-12-02T15:00:00.000Z");
    const stillThere = await db.query<{ slug: string }>(
      "select slug from public.saves where kind = 'vendor' and slug = 'wychwood-barns'",
    );
    assert.equal(stillThere.rows[0]?.slug, "wychwood-barns");
  } finally {
    await db.close();
  }
});

test("a slug rename rewrites product and note saves and leaves a different vendor save", async () => {
  const db = new PGlite();
  const move = readFileSync(join(root, "supabase/migrations/20261209190000_rename_embedded_saves.sql"), "utf8");
  const honey = productFromInput({
    vendorSlug: "honey-world",
    vendorName: "Honey World",
    items: [
      { name: "Wildflower Honey", priceCents: 1200, href: null },
      { name: "Clover", priceCents: 800, href: null },
    ],
    markets: [
      {
        slug: "wychwood-barns",
        name: "Wychwood Barns",
        days: [6],
        hours: [{ day: "Sat", hours: "8 AM-2 PM" }],
        ratingAvg: null,
        reviewCount: 0,
      },
    ],
  });
  const later = productFromInput({
    vendorSlug: "honey-world-east",
    vendorName: "Honey World",
    items: [
      { name: "Wildflower Honey", priceCents: 1200, href: null },
      { name: "Clover", priceCents: 800, href: null },
    ],
    markets: [
      {
        slug: "wychwood-barns",
        name: "Wychwood Barns",
        days: [6],
        hours: [{ day: "Sat", hours: "8 AM-2 PM" }],
        ratingAvg: null,
        reviewCount: 0,
      },
    ],
  });
  const other = productFromInput({
    vendorSlug: "other-stall",
    vendorName: "Other Stall",
    items: [{ name: "Pie", priceCents: 500, href: null }],
    markets: [],
  });
  const note = listingFromInput({
    blog: "saturday-note",
    heading: "Wychwood hours",
    hours: "8 AM-2 PM",
    marketSlug: "wychwood-barns",
    marketName: "Wychwood Barns",
    vendors: [{ slug: "honey-world", name: "Honey World" }],
  });
  const elsewhere = listingFromInput({
    blog: "saturday-note",
    heading: "Other hours",
    hours: "9 AM-1 PM",
    marketSlug: "other-market",
    marketName: "Other Market",
    vendors: [{ slug: "honey-world", name: "Honey World" }],
  });
  assert.ok(honey && later && other && note && elsewhere);
  const expectedProduct = productSaveSlug("honey-world-east", ["Wildflower Honey", "Clover"]);
  const expectedNote = listingSaveSlug("saturday-note", "Wychwood hours", "wychwood-barns-west");
  try {
    await db.exec(`
      create schema if not exists private;
      create role anon;
      create role authenticated;
      create table public.markets (
        id uuid primary key,
        slug text not null unique
      );
      create table public.vendors (
        id uuid primary key,
        slug text not null unique
      );
      create table public.saves (
        user_id uuid not null,
        kind text not null,
        slug text not null,
        detail jsonb,
        created_at timestamptz not null default now(),
        primary key (user_id, kind, slug)
      );
      create table public.listing_slug_aliases (
        kind text not null check (kind in ('market', 'vendor')),
        from_slug text not null,
        to_slug text not null,
        created_at timestamptz not null default now(),
        primary key (kind, from_slug),
        check (from_slug <> to_slug)
      );
      ${move}
      create trigger markets_record_slug_alias
        after update of slug on public.markets
        for each row
        when (old.slug is distinct from new.slug)
        execute function private.record_listing_slug_alias('market');
      create trigger vendors_record_slug_alias
        after update of slug on public.vendors
        for each row
        when (old.slug is distinct from new.slug)
        execute function private.record_listing_slug_alias('vendor');
    `);
    await db.exec(`
      insert into public.markets (id, slug) values ('${MARKET}', 'wychwood-barns');
      insert into public.vendors (id, slug) values ('${VENDOR}', 'honey-world');
    `);
    await db.query(
      `insert into public.saves (user_id, kind, slug, detail, created_at) values
        ($1, 'product', $2, $3::jsonb, '2026-11-01T15:00:00Z'),
        ($1, 'product', $4, $5::jsonb, '2026-12-01T15:00:00Z'),
        ($6, 'product', $7, $8::jsonb, '2026-10-01T15:00:00Z'),
        ($6, 'listing', $9, $10::jsonb, '2026-11-02T15:00:00Z'),
        ($6, 'listing', $11, $12::jsonb, '2026-11-03T15:00:00Z'),
        ($6, 'vendor', 'other-stall', null, '2026-09-01T15:00:00Z')`,
      [
        OWNER,
        honey.slug,
        JSON.stringify(productDetailJson(honey)),
        later.slug,
        JSON.stringify(productDetailJson(later)),
        OTHER,
        other.slug,
        JSON.stringify(productDetailJson(other)),
        note.slug,
        JSON.stringify({ ...note, slug: undefined }),
        elsewhere.slug,
        JSON.stringify({ ...elsewhere, slug: undefined }),
      ],
    );

    await db.query("update public.markets set slug = $1 where id = $2", ["wychwood-barns-west", MARKET]);
    await db.query("update public.vendors set slug = $1 where id = $2", ["honey-world-east", VENDOR]);

    const products = await db.query<{ slug: string; detail: unknown; created_at: string }>(
      `select slug, detail, created_at::text
       from public.saves
       where kind = 'product' and user_id = $1`,
      [OWNER],
    );
    assert.equal(products.rows.length, 1);
    assert.equal(products.rows[0]?.slug, expectedProduct);
    assert.equal(new Date(products.rows[0]?.created_at ?? "").toISOString(), "2026-11-01T15:00:00.000Z");
    const savedProduct = parseProductDetail(products.rows[0]?.slug ?? "", products.rows[0]?.detail);
    assert.equal(savedProduct?.vendorSlug, "honey-world-east");
    assert.equal(savedProduct?.markets[0]?.slug, "wychwood-barns-west");
    assert.equal(savedProduct?.slug, expectedProduct);

    const otherProduct = await db.query<{ slug: string; detail: unknown }>(
      "select slug, detail from public.saves where kind = 'product' and user_id = $1",
      [OTHER],
    );
    assert.equal(otherProduct.rows[0]?.slug, other.slug);
    assert.equal(parseProductDetail(other.slug, otherProduct.rows[0]?.detail)?.vendorSlug, "other-stall");

    const notes = await db.query<{ slug: string; detail: unknown }>(
      "select slug, detail from public.saves where kind = 'listing' and user_id = $1 order by slug",
      [OTHER],
    );
    const rewritten = notes.rows.find((row) => row.slug === expectedNote);
    const parked = notes.rows.find((row) => row.slug === elsewhere.slug);
    assert.ok(rewritten);
    assert.ok(parked);
    const savedNote = parseListingDetail(rewritten.slug, rewritten.detail);
    assert.equal(savedNote?.marketSlug, "wychwood-barns-west");
    assert.equal(savedNote?.vendors[0]?.slug, "honey-world-east");
    assert.equal(savedNote?.slug, expectedNote);
    const parkedNote = parseListingDetail(parked.slug, parked.detail);
    assert.equal(parkedNote?.marketSlug, "other-market");
    assert.equal(parkedNote?.vendors[0]?.slug, "honey-world-east");
    assert.equal(parkedNote?.slug, listingSaveSlug("saturday-note", "Other hours", "other-market"));

    const vendorSave = await db.query<{ slug: string }>(
      "select slug from public.saves where kind = 'vendor' and slug = 'other-stall'",
    );
    assert.equal(vendorSave.rows[0]?.slug, "other-stall");
  } finally {
    await db.close();
  }
});
