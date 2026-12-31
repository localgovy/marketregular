import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const constraints = "supabase/migrations/20261015190000_taxonomy_upgrade.sql";
const migration = "supabase/migrations/20261016195249_rose_keeps_flower_meaning.sql";
const giftsMigration = "supabase/migrations/20261018154000_gifts_and_sets_product_category.sql";
const listMigration = "supabase/migrations/20261231000200_list_products_word_rules.sql";
const wordMigration = "supabase/migrations/20261231000000_search_word_rules.sql";

const MARKET = "55555555-5555-4555-8555-555555555555";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const OTHER = "44444444-4444-4444-8444-444444444445";
const HONEY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HONEY_PLAIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SOAP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const WINE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function extractFunction(name: string, file = constraints) {
  const sql = readFileSync(join(root, file), "utf8");
  const lowered = sql.toLowerCase();
  const signature = `create or replace function public.${name.toLowerCase()}`;
  const createAt = lowered.indexOf(signature);
  if (createAt < 0) throw new Error(`Missing ${name} in ${file}`);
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

function extractThrough(marker: string, file = constraints) {
  const sql = readFileSync(join(root, file), "utf8");
  const start = sql.indexOf(marker);
  if (start < 0) throw new Error(`Missing ${marker}`);
  const addAt = sql.indexOf("add constraint", start);
  const end = sql.indexOf(";", addAt);
  if (end < 0) throw new Error(`Missing constraint after ${marker}`);
  return sql.slice(start, end + 1);
}

const schema = `
create table public.vendors (
  id uuid primary key,
  slug text not null,
  name text not null,
  status text not null default 'published',
  tags text[] not null default '{}'
);
create table public.markets (
  id uuid primary key,
  slug text not null,
  name text not null,
  status text not null default 'published'
);
create table public.market_vendors (
  market_id uuid not null references public.markets (id),
  vendor_id uuid not null references public.vendors (id),
  days smallint[] not null default '{6}',
  stall text
);
create table public.market_schedules (
  market_id uuid not null references public.markets (id),
  weekday smallint not null,
  closes_at time not null default '14:00',
  season_start text,
  season_end text
);
create table public.vendor_menus (
  id uuid primary key,
  vendor_id uuid not null references public.vendors (id),
  name text not null,
  description text,
  product_category text,
  product_slug text,
  price_cents integer,
  dietary text[] not null default '{}',
  contains_alcohol boolean not null default false
);
create table public.product_synonyms (
  term text,
  canonical text,
  category text
);
create table public.search_terms (
  term text primary key
);
create table public.search_term_classifiers (
  term text,
  classifier_slug text,
  weight smallint
);
create table public.vendor_menu_classifier_assignments (
  menu_id uuid,
  classifier_slug text
);
create table public.menu_classifiers (
  slug text primary key,
  facet text not null,
  value text not null,
  label text not null
);
create function similarity(text, text)
returns real language sql immutable as $$
  select case when $1 = 'sourdough' and $2 = 'sourdogh' then 0.8::real else 0.0::real end
$$;
create function trgm_like(text, text)
returns boolean language sql immutable as $$
  select $1 = 'sourdough' and $2 = 'sourdogh'
$$;
create operator % (leftarg = text, rightarg = text, procedure = trgm_like);
create function public.fold_search_text(input text)
returns text language sql immutable strict as $$
  select replace(translate(lower(input),
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÝŸýÿÑñÇçø’',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuYYyyNnCco'''), '/', ' ')
$$;
${extractThrough("alter table public.vendor_menus", giftsMigration)}
${extractThrough("alter table public.menu_classifiers")}
${extractFunction("search_term_is_alcohol", migration)}
${extractFunction("search_alcohol_term_hit", migration)}
${extractFunction("search_term_match", migration)}
${extractFunction("search_query_parts", migration)}
create function public.set_limit(real) returns real language sql volatile as $$ select $1 $$;
create table public.menu_item_photos (
  menu_id uuid primary key references public.vendor_menus (id) on delete cascade,
  image_url text not null
);
create table public.published_menus (
  id uuid primary key,
  can_buy boolean not null default false
);
${extractFunction("list_products", listMigration)}
`;

type ListRow = {
  menu_id: string;
  item_name: string;
  product_category: string | null;
  price_cents: number | null;
  dietary: string[];
  can_buy: boolean;
  total_count: number;
  markets: Array<{ stall: string | null; days?: number[] }>;
};

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
  `);
  const words = readFileSync(join(root, wordMigration), "utf8").replaceAll("notify pgrst, 'reload schema';", "");
  await db.exec(words);
  await db.exec(schema);
  await db.query("insert into public.markets (id, slug, name) values ($1, 'saturday-market', 'Saturday market')", [MARKET]);
  await db.query("insert into public.vendors (id, slug, name) values ($1, 'river-farm', 'River farm'), ($2, 'hill-soap', 'Hill soap')", [VENDOR, OTHER]);
  await db.query("insert into public.market_vendors (market_id, vendor_id, days, stall) values ($1, $2, '{6}', '12'), ($1, $3, '{0}', '4')", [MARKET, VENDOR, OTHER]);
  await db.query(
    "insert into public.market_schedules (market_id, weekday, closes_at) values ($1, 6, '23:59'), ($1, 0, '23:59')",
    [MARKET],
  );
  await db.query(
    `insert into public.vendor_menus (id, vendor_id, name, description, product_category, product_slug, price_cents, dietary, contains_alcohol) values
      ($1, $5, 'Wildflower honey', 'Raw jar', 'honey', 'honey', 1200, '{organic}', false),
      ($2, $5, 'Honeycomb', null, 'honey', 'honey', null, '{}', false),
      ($3, $6, 'Oat soap', null, 'body-care', 'soap', 800, '{vegan}', false),
      ($4, $5, 'Honey wine', null, 'alcohol', 'wine', 2200, '{}', true)`,
    [HONEY, HONEY_PLAIN, SOAP, WINE, VENDOR, OTHER],
  );
  await db.query("insert into public.published_menus (id, can_buy) values ($1, true), ($2, false), ($3, false), ($4, false)", [HONEY, HONEY_PLAIN, SOAP, WINE]);
  await db.query(
    "insert into public.menu_item_photos (menu_id, image_url) values ($1, $2)",
    [HONEY, "https://pxsndrlptceafhsxfays.supabase.co/storage/v1/object/public/menu-photos/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/honey.webp"],
  );
  return db;
}

async function list(db: PGlite, args: Record<string, unknown> = {}) {
  const result = await db.query<ListRow>(
    `select menu_id, item_name, product_category, price_cents, dietary, can_buy, total_count, markets
     from public.list_products(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
     )`,
    [
      args.q ?? "",
      args.open_today ?? false,
      args.market_slug ?? null,
      args.day ?? null,
      args.lim ?? 40,
      args.off ?? 0,
      args.category ?? null,
      args.weekend ?? false,
      args.price_min ?? null,
      args.price_max ?? null,
      args.diet ?? null,
      args.has_price ?? false,
      args.has_photo ?? false,
      args.pickup ?? false,
      args.sold ?? false,
      args.kind ?? null,
      args.sort ?? "match",
    ],
  );
  return result.rows;
}

test("list_products stays closed to anon and keeps search_products in place", () => {
  const sql = readFileSync(join(root, listMigration), "utf8");
  assert.match(sql, /grant execute on function public\.list_products/);
  assert.match(sql, /to service_role/);
  assert.match(sql, /revoke all on function public\.list_products/);
  assert.doesNotMatch(sql, /drop function if exists public\.search_products/);
  assert.match(sql, /statement_timeout to '8s'/i);
  assert.match(sql, /least\(greatest\(coalesce\(off, 0\), 0\), 160\)/);
  assert.match(sql, /sort_key = 'next'/);
  assert.match(sql, /in_season_today/);
  assert.match(sql, /closes_at/);
});

test("a category browse returns every matching listing and the total", async () => {
  const db = await database();
  const rows = await list(db, { category: "honey" });
  assert.deepEqual(rows.map((row) => row.item_name).sort(), ["Honeycomb", "Wildflower honey"]);
  assert.equal(rows[0]?.total_count, 2);
  assert.equal(rows.find((row) => row.item_name === "Wildflower honey")?.markets[0]?.stall, "12");
});

test("diet, price, photo and pickup filters use the vendor listing", async () => {
  const db = await database();
  const organic = await list(db, { category: "honey", diet: ["organic"] });
  assert.deepEqual(organic.map((row) => row.item_name), ["Wildflower honey"]);
  const priced = await list(db, { category: "honey", has_price: true });
  assert.deepEqual(priced.map((row) => row.item_name), ["Wildflower honey"]);
  const photo = await list(db, { category: "honey", has_photo: true });
  assert.deepEqual(photo.map((row) => row.item_name), ["Wildflower honey"]);
  const pickup = await list(db, { pickup: true });
  assert.deepEqual(pickup.map((row) => row.item_name), ["Wildflower honey"]);
  const wine = await list(db, { q: "wine" });
  assert.equal(wine.find((row) => row.item_name === "Honey wine")?.price_cents, null);
});

test("weekend browse and name sort stay inside the page cap", async () => {
  const db = await database();
  const weekend = await list(db, { weekend: true, sort: "name" });
  assert.deepEqual(weekend.map((row) => row.item_name), ["Honey wine", "Honeycomb", "Oat soap", "Wildflower honey"]);
  assert.equal(weekend[0]?.total_count, 4);
  const named = await list(db, { category: "honey", sort: "low" });
  assert.equal(named[0]?.item_name, "Wildflower honey");
});

test("next-open sort prefers the sooner market day", async () => {
  const db = await database();
  const rows = await list(db, { sort: "next" });
  assert.ok(rows.length >= 2);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Toronto", weekday: "short" }).format(new Date()),
  );
  const waits = rows.map((row) => {
    const days = row.markets.flatMap((market) => market.days ?? []);
    return days.length ? Math.min(...days.map((day) => (day - weekday + 7) % 7)) : 7;
  });
  for (let i = 1; i < waits.length; i += 1) assert.ok(waits[i]! >= waits[i - 1]!, `${waits[i - 1]} then ${waits[i]}`);
});

test("a text search still finds a honey listing", async () => {
  const db = await database();
  const rows = await list(db, { q: "honey" });
  assert.ok(rows.some((row) => row.item_name === "Wildflower honey"));
  assert.ok(rows.every((row) => row.product_category !== "body-care"));
});

test("product search uses header word rules", async () => {
  const db = await database();
  const extra = [
    ["10000000-0000-4000-8000-000000000001", "Carrot", "vegetables", "Crunchy"],
    ["10000000-0000-4000-8000-000000000002", "Caraway rye", "bread-and-bakery", null],
    ["10000000-0000-4000-8000-000000000003", "Piece of cake", "pies-and-sweets", null],
    ["10000000-0000-4000-8000-000000000004", "Cookie", "pies-and-sweets", null],
    ["10000000-0000-4000-8000-000000000005", "Cookies", "pies-and-sweets", null],
    ["10000000-0000-4000-8000-000000000006", "Sourdough", "bread-and-bakery", null],
    ["10000000-0000-4000-8000-000000000007", "Market tote", "gifts-and-sets", "Carries a jar of honey"],
  ] as const;
  for (const [id, name, category, description] of extra) {
    await db.query(
      "insert into public.vendor_menus (id, vendor_id, name, description, product_category, price_cents) values ($1, $2, $3, $4, $5, 600)",
      [id, VENDOR, name, description, category],
    );
  }
  const names = async (q: string) => (await list(db, { q })).map((row) => row.item_name);
  const car = await names("car");
  assert.equal(car.includes("Carrot"), false);
  assert.equal(car.includes("Caraway rye"), false);
  assert.deepEqual(await names("hon"), []);
  const cookies = await names("cookies");
  const cookie = await names("cookie");
  assert.equal(cookies.includes("Cookie"), true);
  assert.equal(cookies.includes("Cookies"), true);
  assert.deepEqual(cookie.sort(), cookies.sort());
  assert.equal((await names("pie")).includes("Piece of cake"), false);
  assert.equal((await names("honey")).includes("Market tote"), true);
  assert.equal((await names("sourdogh")).includes("Sourdough"), true);
  assert.deepEqual(await names("the"), []);
});
