import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261230040000_list_market_products.sql";
const WORD_RULES = "supabase/migrations/20261231000000_search_word_rules.sql";
const MARKET_WORDS = "supabase/migrations/20261231000100_market_search_words.sql";
const FOLD = `
  create function public.fold_search_text(input text)
  returns text language sql immutable strict as $$
    select replace(translate(lower(input),
      'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÝŸýÿÑñÇçø’',
      'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuYYyyNnCco'''), '/', ' ')
  $$;
`;

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.markets (
      id uuid primary key,
      slug text not null,
      status text not null default 'published'
    );
    create table public.vendors (
      id uuid primary key,
      slug text not null,
      name text not null,
      status text not null default 'published'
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
  `);
  await db.exec(FOLD);
  for (const file of [MIGRATION, WORD_RULES, MARKET_WORDS]) {
    const sql = (await readFile(new URL(`../${file}`, import.meta.url), "utf8")).replaceAll("notify pgrst, 'reload schema';", "");
    await db.exec(sql);
  }
  return db;
}

test("list_market_products stays closed to browser roles", () => {
  const sql = readFileSync(new URL(`../${MIGRATION}`, import.meta.url), "utf8");
  assert.match(sql, /grant execute on function public\.list_market_products/);
  assert.match(sql, /to service_role/);
  assert.match(sql, /revoke all on function public\.list_market_products/);
});

test("paging returns every product once in a market with more than 1,400 products", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  const vendor = randomUUID();
  await db.query("insert into public.markets (id, slug) values ($1, 'st-lawrence-market')", [market]);
  await db.query("insert into public.vendors (id, slug, name) values ($1, 'hall-stall', 'Hall stall')", [vendor]);
  await db.query("insert into public.market_vendors (market_id, vendor_id, stall) values ($1, $2, '12')", [market, vendor]);
  const ids: string[] = [];
  for (let index = 0; index < 1405; index += 1) {
    const id = randomUUID();
    ids.push(id);
    await db.query(
      "insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values ($1, $2, $3, $4, 'honey')",
      [id, vendor, `Item ${String(index).padStart(4, "0")}`, 100 + (index % 50)],
    );
    await db.query("insert into public.published_menus (id, can_buy) values ($1, $2)", [id, index % 7 === 0]);
  }
  const seen = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const page = await db.query<{ menu_id: string; cursor: string; total_count: number }>(
      `select menu_id, cursor, total_count
       from public.list_market_products('st-lawrence-market', null, null, '', false, false, false, 'name', $1, 48, null)`,
      [after],
    );
    if (!page.rows.length) break;
    for (const row of page.rows) {
      assert.equal(seen.has(row.menu_id), false);
      seen.add(row.menu_id);
    }
    after = page.rows.at(-1)?.cursor ?? null;
    if (page.rows.length < 48) break;
  }
  assert.equal(seen.size, 1405);
});

test("vendor, photo, price, pickup, search and sort filters return the matching count", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  const honey = randomUUID();
  const soap = randomUUID();
  await db.query("insert into public.markets (id, slug) values ($1, 'saturday-market')", [market]);
  await db.query(
    "insert into public.vendors (id, slug, name) values ($1, 'river-farm', 'River farm'), ($2, 'hill-soap', 'Hill soap')",
    [honey, soap],
  );
  await db.query(
    "insert into public.market_vendors (market_id, vendor_id) values ($1, $2), ($1, $3)",
    [market, honey, soap],
  );
  const honeyItem = randomUUID();
  const plain = randomUUID();
  const soapItem = randomUUID();
  await db.query(
    `insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values
      ($1, $4, 'Wildflower honey', 1200, 'honey'),
      ($2, $4, 'Honeycomb', null, 'honey'),
      ($3, $5, 'Oat soap', 800, 'body-care')`,
    [honeyItem, plain, soapItem, honey, soap],
  );
  await db.query(
    "insert into public.published_menus (id, can_buy) values ($1, true), ($2, false), ($3, false)",
    [honeyItem, plain, soapItem],
  );
  await db.query("insert into public.menu_item_photos (menu_id, image_url) values ($1, 'https://example.test/honey.webp')", [honeyItem]);

  const count = async (sql: string, args: unknown[] = []) => {
    const result = await db.query<{ total_count: number; item_name: string }>(sql, args);
    return result.rows;
  };
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market')"))[0]?.total_count, 3);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', 'river-farm')"))[0]?.total_count, 2);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', null, 'honey')"))[0]?.total_count, 2);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', null, null, 'soap')"))[0]?.total_count, 1);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', null, null, '', true)"))[0]?.total_count, 1);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', null, null, '', false, true)"))[0]?.total_count, 2);
  assert.equal((await count("select total_count, item_name from public.list_market_products('saturday-market', null, null, '', false, false, true)"))[0]?.total_count, 1);
  const low = await count("select total_count, item_name from public.list_market_products('saturday-market', null, null, '', false, false, false, 'low')");
  assert.equal(low[0]?.item_name, "Oat soap");
});

test("ranked pages mix vendors, hide alcohol prices, and search every word", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  await db.query("insert into public.markets (id, slug) values ($1, 'rank-market')", [market]);
  await db.query(
    "insert into public.vendors (id, slug, name) values ($1, 'alpha-stall', 'Alpha stall'), ($2, 'beta-stall', 'Beta stall')",
    [first, second],
  );
  await db.query(
    "insert into public.market_vendors (market_id, vendor_id, days) values ($1, $2, '{6}'), ($1, $3, '{6}')",
    [market, first, second],
  );
  for (let index = 0; index < 30; index += 1) {
    const id = randomUUID();
    await db.query(
      "insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values ($1, $2, $3, 500, 'honey')",
      [id, first, `Alpha item ${String(index).padStart(2, "0")}`],
    );
    await db.query("insert into public.published_menus (id, can_buy) values ($1, true)", [id]);
  }
  const beta = randomUUID();
  const wine = randomUUID();
  await db.query(
    "insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values ($1, $2, 'Beta honey', 700, 'honey'), ($3, $2, 'House wine', 1800, 'alcohol')",
    [beta, second, wine],
  );
  await db.query("insert into public.published_menus (id, can_buy) values ($1, true), ($2, true)", [beta, wine]);

  const page = await db.query<{ vendor_slug: string; price_cents: number | null; item_name: string }>(
    "select vendor_slug, price_cents, item_name from public.list_market_products('rank-market', null, null, '', false, false, false, 'ranked', null, 24, null)",
  );
  assert.equal(page.rows.length, 24);
  assert.equal(page.rows.some((row) => row.vendor_slug === "beta-stall"), true);
  const wineRow = await db.query<{ price_cents: number | null }>(
    "select price_cents from public.list_market_products('rank-market', null, null, 'wine', false, false, false, 'ranked', null, 24, null)",
  );
  assert.equal(wineRow.rows[0]?.price_cents, null);
  const priced = await db.query<{ total_count: number }>(
    "select total_count from public.list_market_products('rank-market', null, null, '', false, true, false, 'ranked', null, 24, null)",
  );
  assert.equal(priced.rows[0]?.total_count, 31);
  const words = await db.query<{ total_count: number }>(
    "select total_count from public.list_market_products('rank-market', null, null, 'beta honey', false, false, false, 'ranked', null, 24, null)",
  );
  assert.equal(words.rows[0]?.total_count, 1);
  const vendors = await db.query<{ vendor_slug: string; match_count: number }>(
    "select vendor_slug, match_count from public.search_market_vendors('rank-market', 'alpha', null, 6::smallint)",
  );
  assert.equal(vendors.rows.some((row) => row.vendor_slug === "alpha-stall" && Number(row.match_count) === 30), true);
  assert.equal(vendors.rows.filter((row) => row.vendor_slug === "alpha-stall").length, 3);
});

test("market search uses header word rules and falls back to partial matches", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  const vendor = randomUUID();
  await db.query("insert into public.markets (id, slug) values ($1, 'word-market')", [market]);
  await db.query("insert into public.vendors (id, slug, name) values ($1, 'word-stall', 'Word stall')", [vendor]);
  await db.query("insert into public.market_vendors (market_id, vendor_id) values ($1, $2)", [market, vendor]);
  const rows = [
    ["Cheese", "cheese-and-dairy"],
    ["Cheeses", "cheese-and-dairy"],
    ["Apple pie", "pies-and-sweets"],
    ["Meat pies", "pies-and-sweets"],
    ["Carrot", "vegetables"],
    ["Caraway rye", "bread-and-bakery"],
  ] as const;
  for (const [name, category] of rows) {
    const id = randomUUID();
    await db.query(
      "insert into public.vendor_menus (id, vendor_id, name, price_cents, product_category) values ($1, $2, $3, 500, $4)",
      [id, vendor, name, category],
    );
    await db.query("insert into public.published_menus (id, can_buy) values ($1, false)", [id]);
  }
  const names = async (query: string) => {
    const result = await db.query<{ item_name: string }>(
      "select item_name from public.list_market_products('word-market', null, null, $1, false, false, false, 'name', null, 24, null)",
      [query],
    );
    return result.rows.map((row) => row.item_name).sort();
  };
  assert.deepEqual(await names("cheeses"), ["Cheese", "Cheeses"]);
  assert.deepEqual(await names("cheese"), ["Cheese", "Cheeses"]);
  assert.deepEqual(await names("pies"), ["Apple pie", "Meat pies"]);
  assert.deepEqual(await names("pie"), ["Apple pie", "Meat pies"]);
  assert.deepEqual(await names("car"), []);
  assert.equal((await names("the")).length, 6);
  assert.deepEqual(await names("apple zzz"), ["Apple pie"]);
});
