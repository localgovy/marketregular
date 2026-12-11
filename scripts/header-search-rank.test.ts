import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { rankHeaderSearch } from "../src/lib/header-search-rank.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("header rank uses the menu line for the buy link", async () => {
  const result = await rankHeaderSearch({
    query: "honey",
    now: new Date("2026-06-07T15:00:00Z"),
    cardSalesOpen: true,
    directory: { vendors: [], markets: [], halls: new Map(), schedulesByMarket: {} },
    menuRows: [
      {
        item_name: "Wildflower honey",
        price_cents: 1200,
        product_slug: null,
        product_category: "honey",
        contains_alcohol: false,
        vendor_name: "Bee People",
        vendor_slug: "bee-people",
        vendor_id: "44444444-4444-4444-8444-444444444444",
        logo_url: null,
        menuId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        canBuy: true,
        salePriceCents: 1200,
        saleCategory: "honey",
        saleContainsAlcohol: false,
      },
    ],
  });
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0]?.name, "Wildflower honey");
  assert.equal(result.products[0]?.priceCents, 1200);
  assert.equal(result.products[0]?.saleOffer?.label, "Buy");
  assert.equal(
    result.products[0]?.saleOffer?.href,
    "/vendors/bee-people/buy/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  );
  assert.equal(result.vendors[0]?.name, "Bee People");
});

test("header rank still names a stall when the menu is empty", async () => {
  const result = await rankHeaderSearch({
    query: "bee",
    now: new Date("2026-06-07T15:00:00Z"),
    cardSalesOpen: false,
    directory: {
      vendors: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          slug: "bee-people",
          name: "Bee People",
          logo_url: null,
        },
      ],
      markets: [],
      halls: new Map(),
      schedulesByMarket: {},
    },
    menuRows: [],
  });
  assert.deepEqual(result.products, []);
  assert.equal(result.vendors[0]?.href, "/vendors/bee-people");
});

test("header search migration keeps the old rows and indexes short words", () => {
  const sql = readFileSync(
    join(root, "supabase/migrations/20261207224500_header_search_speed.sql"),
    "utf8",
  );
  assert.match(sql, /vendor_menus_name_fold_tokens_idx/);
  assert.match(sql, /header menu hits changed/);
  assert.match(sql, /regexp_split_to_array\(public\.fold_search_text\(vm\.name\)/);
  assert.match(sql, /char_length\(part\) < 3/);
  const halls = readFileSync(
    join(root, "supabase/migrations/20261211220000_header_search_halls.sql"),
    "utf8",
  );
  assert.match(halls, /header menu hits changed/);
  assert.match(halls, /header vendor hits changed/);
  assert.match(halls, /'market_id', mv\.market_id/);
});
