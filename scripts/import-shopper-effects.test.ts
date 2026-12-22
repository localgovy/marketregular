import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { before, beforeEach, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { DIRECTORY_TAG, MENU_PRICE_TAG, vendorMenuTag } from "../src/lib/directory-cache.ts";
import { heldMenuIds } from "../src/lib/imports/prices.ts";
import { visiblePriceCents } from "../src/lib/product-hits.ts";
import { menuSaleLookupKey, pickNamedSale, saleOffer, savedSaleLookupKey } from "../src/lib/selling.ts";

const uuid = (n: number) => `44444444-4444-4444-8444-${n.toString(16).padStart(12, "0")}`;
const id = uuid(1);
const cedar = uuid(100);

function menu(n: number, vendor_id = cedar, fields: Record<string, unknown> = {}) {
  return {
    id: uuid(n), vendor_id, name: "Honey", price_cents: 700, can_buy: false,
    contains_alcohol: false, product_category: "honey", product_slug: "honey",
    ...fields,
  };
}

let rows: ReturnType<typeof menu>[] = [];
let requests: URL[] = [];
let missingColumns = new Set<string>();
let failOffset = -1;
let active = 0;
let peak = 0;

const cacheEntries = new Map<string, { tags: string[]; value: unknown }>();
const moduleUrl = (file: string) => new URL(`../src/lib/data/${file}.ts`, import.meta.url).href;
const menuUrl = moduleUrl("published-menus");
const saleUrl = moduleUrl("sale-offers");
const searchUrl = moduleUrl("product-search");
let renderer: typeof import("../src/lib/data/published-menus.ts");
let otherRenderer: typeof renderer;
let legacyRenderer: typeof renderer;
let lookup: typeof import("../src/lib/data/sale-offers.ts");
let search: typeof import("../src/lib/data/product-search.ts");
let otherSearch: typeof search;

before(async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if ([menuUrl, saleUrl, searchUrl].includes(context.parentURL?.split("?")[0] ?? "")) {
        if ([
          "next/cache", "@/lib/supabase/admin", "@/lib/data/build-snapshot",
          "@/lib/data/catalog", "@/lib/stripe",
        ].includes(specifier)) return { url: import.meta.url, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    renderer = await import(menuUrl);
    otherRenderer = await import(`${menuUrl}?instance=other`);
    legacyRenderer = await import(`${menuUrl}?instance=legacy`);
    lookup = await import(saleUrl);
    search = await import(searchUrl);
    otherSearch = await import(`${searchUrl}?instance=other`);
  } finally {
    hooks.deregister();
  }
});

beforeEach(() => {
  rows = [];
  requests = [];
  missingColumns = new Set();
  failOffset = -1;
  peak = 0;
  cacheEntries.clear();
});

// Model one shared tagged cache across separately loaded server modules.
export function unstable_cache<T, A extends unknown[]>(
  read: (...args: A) => Promise<T>,
  keys: string[],
  { tags }: { tags: string[] },
) {
  return async (...args: A): Promise<T> => {
    const key = JSON.stringify([keys, args]);
    const hit = cacheEntries.get(key);
    if (hit) return structuredClone(hit.value) as T;
    const value = await read(...args);
    cacheEntries.set(key, { tags, value: structuredClone(value) });
    return value;
  };
}

function expire(tag: string) {
  for (const [key, entry] of cacheEntries) {
    if (entry.tags.includes(tag)) cacheEntries.delete(key);
  }
}

function filterList(url: URL, column: string) {
  const value = url.searchParams.get(column);
  if (!value) return null;
  assert.match(value, /^in\.\(.+\)$/);
  return value.slice(4, -1).split(",");
}

export function createServiceClient() {
  return createClient("https://example.test", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input) => {
        const url = new URL(input instanceof Request ? input.url : input);
        requests.push(url);
        active += 1;
        peak = Math.max(peak, active);
        try {
          await new Promise<void>((done) => setImmediate(done));
          if (url.pathname === "/rest/v1/rpc/search_products") {
            return Response.json(rows.map((row) => ({
              item_name: row.name, price_cents: row.price_cents, product_category: row.product_category,
              product_slug: row.product_slug, vendor_name: "Cedar", vendor_slug: "cedar", markets: [],
            })));
          }
          assert.equal(url.pathname, "/rest/v1/published_menus");
          const columns = url.searchParams.get("select")!.split(",");
          const absent = columns.find((col) => missingColumns.has(col));
          if (absent) {
            return Response.json({ code: "42703", message: `column ${absent} does not exist` }, { status: 400 });
          }
          const limit = Number(url.searchParams.get("limit"));
          const offset = Number(url.searchParams.get("offset") ?? 0);
          if (offset === failOffset) return Response.json({ message: "temporary read failure" }, { status: 500 });
          const after = url.searchParams.get("id")?.slice(3);
          const vendors = filterList(url, "vendor_id");
          const slugs = filterList(url, "product_slug");
          const names = filterList(url, "name");
          const matches = rows.filter((row) =>
            (!vendors || vendors.includes(row.vendor_id)) && (!after || row.id > after) &&
            (!slugs || slugs.includes(row.product_slug)) && (!names || names.includes(row.name)),
          ).sort((a, b) => a.id.localeCompare(b.id));
          return Response.json(matches.slice(offset, offset + limit).map((row) =>
            Object.fromEntries(columns.map((col) => [col, (row as Record<string, unknown>)[col]])),
          ));
        } finally {
          active -= 1;
        }
      },
    },
  });
}

export const stripeChargesConfigured = () => true;
export const requireBuildSnapshot = async () => null;
export const listVendors = async () => [{ id: cedar, slug: "cedar", name: "Cedar", logo_url: null }];
export const listMarkets = async () => [{ id: id, slug: "farmers-market", name: "Farmers' market", province: "ON" }];
export const listStalls = async () => [{ id: cedar, market_id: id, days: [] }];
export const listSchedules = async () => [];

const once = <T>(read: () => Promise<T>) => read();
const savedPair = { vendorId: cedar, vendorSlug: "cedar", name: "Honey", priceCents: 700, visibleCents: 700 };
const findPage = { matchSlugs: ["honey"] };

test("the importer holds duplicate names, including names identical after saved-name truncation", () => {
  const prefix = "a".repeat(120);
  assert.equal(heldMenuIds([
    { id: uuid(1), name: "Honey" },
    { id: uuid(2), name: "Honey" },
    { id: uuid(3), name: `${prefix}X` },
    { id: uuid(4), name: `${prefix}Y` },
  ]).size, 4);
});

test("a cold market batches vendors, paginates without truncating, and bounds parallel reads", async () => {
  const vendors = Array.from({ length: 201 }, (_, n) => uuid(n + 100));
  rows = [
    ...vendors.map((vendor, i) => menu(i + 1, vendor)),
    ...Array.from({ length: 500 }, (_, n) => menu(n + 1000, vendors[0])),
  ];
  const reversed = [...vendors].reverse();
  const initial = await renderer.readPublishedMenus([reversed[0].toUpperCase(), ...reversed], once);
  assert.equal(initial.length, 701);
  assert.deepEqual(initial.map((row) => row.id), reversed.flatMap((vendor) =>
    rows.filter((row) => row.vendor_id === vendor).map((row) => row.id),
  ));
  assert.equal(requests.length, 7);
  assert.equal(peak, 4);
  assert.ok(requests.every((url) => (filterList(url, "vendor_id")?.length ?? 0) <= 40));
  assert.ok(requests.every((url) => Number(url.searchParams.get("limit")) === 500));
  assert.ok(requests.every((url) => url.href.length < 2200));
  assert.equal(requests.filter((url) => url.searchParams.get("id")?.startsWith("gt.")).length, 1);
  assert.ok([...cacheEntries.values()].every(({ tags }) =>
    tags.includes(DIRECTORY_TAG) && tags.length <= 41,
  ));

  const updatedId = uuid(1499); // Second page of the first batch.
  assert.equal((await otherRenderer.readPublishedMenus(vendors, once)).find((row) => row.id === updatedId)?.price_cents, 700);
  assert.equal(requests.length, 7); // Reordered input uses the same keys on another instance.
  await otherRenderer.readPublishedMenus([vendors[0]], once); // Standalone stall page.
  assert.equal(requests.length, 9);
  rows.find((row) => row.id === updatedId)!.price_cents = 750;
  expire(vendorMenuTag(vendors[0].toUpperCase()));
  const updated = await otherRenderer.readPublishedMenus(vendors, once);
  assert.equal(updated.find((row) => row.id === updatedId)?.price_cents, 750);
  assert.equal(requests.length, 11); // Both affected pages reloaded; the other batches stayed warm.
  const stall = await otherRenderer.readPublishedMenus([vendors[0]], once);
  assert.equal(stall.find((row) => row.id === updatedId)?.price_cents, 750);
  assert.equal(requests.length, 13);
});

test("overlapping market renders share the database concurrency bound within a worker", async () => {
  const vendors = Array.from({ length: 240 }, (_, n) => uuid(n + 100));
  rows = vendors.map((vendor, i) => menu(i + 1, vendor));
  const both = await Promise.all([
    renderer.readPublishedMenus(vendors.slice(0, 120), once),
    renderer.readPublishedMenus(vendors.slice(120), once),
  ]);
  assert.deepEqual(both.map((roster) => roster.length), [120, 120]);
  assert.equal(requests.length, 6);
  assert.equal(peak, 4);
});

test("wide menu rows stay complete across cache-sized pages", async () => {
  rows = Array.from({ length: 3 }, (_, n) => menu(n + 1, cedar, { description: '"'.repeat(220_000) }));
  const result = await renderer.readPublishedMenus([cedar], once);
  assert.deepEqual(result.map((row) => row.id), rows.map((row) => row.id));
  assert.ok(requests.length > 1);
  assert.ok([...cacheEntries.values()].every(({ value }) => JSON.stringify(JSON.stringify(value)).length < 1_250_000));
});

test("optional older menu columns still load with the price and display normalization", async () => {
  rows = [menu(1)];
  missingColumns = new Set(["image_url", "menu_section", "contains_alcohol", "product_category"]);
  const [row] = await legacyRenderer.readPublishedMenus([cedar], once);
  assert.deepEqual([row.id, row.price_cents, row.image_url, row.menu_section, row.menu_section_order],
    [id, 700, null, null, null]);
  assert.ok(requests.length <= 5);
});

test("a warm find page and typed search keep the short memo after a price write", async () => {
  const previousWrites = process.env.OWNER_IMPORT_PRICE_WRITES;
  process.env.OWNER_IMPORT_PRICE_WRITES = "1";
  rows = [menu(1)];
  assert.equal((await search.listFindVendors(findPage))[0]?.items[0]?.priceCents, 700);
  const prior = await Promise.all([
    otherSearch.searchProducts({ q: "honey" }), otherSearch.searchProducts({ q: "honey" }),
  ]);
  assert.equal(prior[0][0]?.priceCents, 700);
  assert.equal(requests.filter((request) => request.pathname.endsWith("/rpc/search_products")).length, 1);
  assert.equal((await otherSearch.listFindVendors(findPage))[0]?.items[0]?.priceCents, 700);
  rows[0].price_cents = 750;
  expire(MENU_PRICE_TAG);
  const [find, products] = await Promise.all([
    otherSearch.listFindVendors(findPage), otherSearch.searchProducts({ q: "honey" }),
  ]);
  assert.equal(find[0]?.items[0]?.priceCents, 700);
  assert.equal(find[0]?.items[0]?.saleOffer, null);
  assert.equal(products[0]?.priceCents, 700);
  assert.equal(products[0]?.saleOffer, null);
  search.clearPriceSearchMemory();
  otherSearch.clearPriceSearchMemory();
  const [freshFind, freshProducts] = await Promise.all([
    otherSearch.listFindVendors(findPage), otherSearch.searchProducts({ q: "honey" }),
  ]);
  assert.equal(freshFind[0]?.items[0]?.priceCents, 750);
  assert.equal(freshProducts[0]?.priceCents, 750);
  if (previousWrites === undefined) delete process.env.OWNER_IMPORT_PRICE_WRITES;
  else process.env.OWNER_IMPORT_PRICE_WRITES = previousWrites;
});

test("typed search reuses a warm lookup while price writes are on", async () => {
  const previousWrites = process.env.OWNER_IMPORT_PRICE_WRITES;
  process.env.OWNER_IMPORT_PRICE_WRITES = "1";
  rows = [menu(1)];
  assert.equal((await otherSearch.searchProducts({ q: "honey memo" }))[0]?.priceCents, 700);
  const calls = requests.filter((request) => request.pathname.endsWith("/rpc/search_products")).length;
  rows[0].price_cents = 750;
  assert.equal((await otherSearch.searchProducts({ q: "honey memo" }))[0]?.priceCents, 700);
  assert.equal(requests.filter((request) => request.pathname.endsWith("/rpc/search_products")).length, calls);
  if (previousWrites === undefined) delete process.env.OWNER_IMPORT_PRICE_WRITES;
  else process.env.OWNER_IMPORT_PRICE_WRITES = previousWrites;
});

test("only saved lookups refresh a uniquely named stale non-sale price", async () => {
  rows = [menu(1, cedar, { name: `${"a".repeat(120)}X`, price_cents: 750 })];
  const pair = { ...savedPair, name: "a".repeat(120) };
  assert.deepEqual(
    (await lookup.namedMenuSales([pair], "saved")).get(savedSaleLookupKey("cedar", pair.name, 700)!),
    { offer: null, priceCents: 750 },
  );
  assert.equal((await lookup.namedMenuSales([{ ...pair, name: rows[0].name }])).size, 0);
  rows.push(menu(2, cedar, { name: `${"a".repeat(120)}Y`, price_cents: 950 }));
  assert.equal((await lookup.namedMenuSales([pair], "saved")).size, 0);
});

test("a partial read cannot establish a unique saved name", async () => {
  rows = [
    menu(1, cedar, { price_cents: 750 }),
    ...Array.from({ length: 999 }, (_, n) => menu(n + 2, cedar, { name: `Item ${n}` })),
    menu(1001, cedar, { price_cents: 800 }),
  ];
  failOffset = 1000;
  assert.equal((await lookup.namedMenuSales([savedPair], "saved")).size, 0);
  failOffset = -1;
  assert.equal((await lookup.namedMenuSales([savedPair], "saved")).size, 0);
});

test("a name-only match cannot add Buy or Reserve; price-qualified offers still work", async () => {
  const key = savedSaleLookupKey("cedar", "Honey", 700)!;
  for (const alcohol of [false, true]) {
    const category = alcohol ? "alcohol" : null;
    const offer = saleOffer({
      id, vendorSlug: "cedar", canBuy: true, category, containsAlcohol: alcohol,
      cardSalesOpen: true, priceCents: 750,
    });
    assert.equal(offer?.label, alcohol ? "Reserve" : "Buy");
    const price = visiblePriceCents(category, 750, alcohol);
    assert.equal(pickNamedSale(
      [{ priceCents: 750, visibleCents: price, offer }],
      savedPair,
      "saved",
    ), null);

    rows = [menu(1, cedar, {
      price_cents: 750, can_buy: true, product_category: category, contains_alcohol: alcohol,
    })];
    assert.equal((await lookup.namedMenuSales([savedPair], "saved")).get(key), undefined);
    const exact = { ...savedPair, priceCents: 750, visibleCents: price };
    assert.deepEqual(
      (await lookup.namedMenuSales([exact])).get(menuSaleLookupKey("cedar", "Honey", 750)),
      { offer, priceCents: price },
    );
    const saved = { ...exact, priceCents: price };
    assert.deepEqual(
      (await lookup.namedMenuSales([saved], "saved")).get(savedSaleLookupKey("cedar", "Honey", price)!),
      { offer, priceCents: price },
    );
  }
});
