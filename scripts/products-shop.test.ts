import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canonicalShopPath, parseShopQuery } from "../src/lib/products-shop-query.ts";
import {
  listingWhen,
  marketWhen,
  productHref,
  resultSummary,
  shopDayLabel,
  weekendDateLabel,
  type ShopProduct,
} from "../src/lib/products-shop.ts";

function shop(search: string) {
  return parseShopQuery(new URLSearchParams(search));
}

test("shared product links keep sort, weekend, page, and quick view", () => {
  assert.equal(canonicalShopPath(new URLSearchParams("aisle=honey&sort=low")), null);
  assert.equal(canonicalShopPath(new URLSearchParams("day=weekend&sort=low")), null);
  assert.equal(canonicalShopPath(new URLSearchParams("sort=name")), null);
  assert.equal(canonicalShopPath(new URLSearchParams("q=honey&page=2")), null);
  assert.equal(canonicalShopPath(new URLSearchParams("aisle=honey&open=quick:abc")), null);
  assert.equal(canonicalShopPath(new URLSearchParams("aisle=honey&sort=featured")), "/products?aisle=honey");
  assert.equal(canonicalShopPath(new URLSearchParams("aisle=breakfast")), "/products");
  assert.equal(canonicalShopPath(new URLSearchParams("sort=nope")), "/products");
  assert.equal(shop("sort=name").sort, "name");
  assert.equal(shop("day=weekend&sort=low").sort, "low");
});

test("a plain search total stays open when another page may exist", () => {
  assert.deepEqual(resultSummary(80, 40, 40, false), {
    title: "80+ products",
    detail: "Showing 40 of 80+.",
  });
  assert.equal(resultSummary(2, 2, 2, true).title, "2 products");
});

test("each market keeps its own next day, and old day links use the weekday name", () => {
  const item = {
    markets: [
      { name: "Saturday market", slug: "sat", days: [6], stall: "12" },
      { name: "Sunday market", slug: "sun", days: [0], stall: "4" },
    ],
  } as ShopProduct;
  const query = shop("");
  const saturday = new Date("2026-12-19T15:00:00-05:00");
  assert.equal(marketWhen([6], query, saturday).dateLabel, "Today");
  assert.equal(marketWhen([0], query, saturday).dateLabel, "Tomorrow");
  assert.equal(listingWhen(item, query, saturday, "sun").dateLabel, "Tomorrow");
  assert.equal(shopDayLabel("6"), "Saturday");
});

test("retired product guides do not link back to the unfiltered catalogue", () => {
  assert.equal(productHref("oranges", "Oranges"), "/products?q=Oranges");
  assert.match(productHref("honey", "Wildflower honey"), /^\/find\/honey-toronto$/);
});

test("this weekend is the coming Saturday and Sunday", () => {
  assert.equal(weekendDateLabel(new Date("2026-12-22T15:00:00-05:00")), "Sat, Dec 26 and Sun, Dec 27");
});

test("the live landing keeps the preview hero, try chips, and rail controls", () => {
  const source = readFileSync(new URL("../src/components/products-shop.tsx", import.meta.url), "utf8");
  assert.match(source, /Honey, sourdough, candles/);
  assert.match(source, /Holiday gifts/);
  assert.match(source, /Previous products in/);
  assert.match(source, /weekendDateLabel/);
  assert.match(source, /Shop by market/);
  assert.match(source, /Related categories/);
  assert.match(source, /Vendors with/);
});

test("landing rails render one full-width card, not a two-column grid", () => {
  const source = readFileSync(new URL("../src/components/products-shop.tsx", import.meta.url), "utf8");
  const rail = source.slice(source.indexOf("function Rail("), source.indexOf("function Results("));
  assert.match(rail, /<ProductCard/);
  assert.doesNotMatch(rail, /ProductGrid/);
  assert.doesNotMatch(rail, /grid-cols-2/);
});

test("the shop ignores a late filter reply and restores the address bar", () => {
  const source = readFileSync(new URL("../src/components/products-shop.tsx", import.meta.url), "utf8");
  assert.match(source, /requestId/);
  assert.match(source, /syncFromUrl/);
  assert.match(source, /popstate/);
  assert.match(source, /cachedFirstPage/);
  assert.match(source, /restoreSaves/);
  assert.match(source, /open: "filters"/);
});

test("see all on the product shop runs the in-page search", () => {
  const source = readFileSync(new URL("../src/components/products-shop.tsx", import.meta.url), "utf8");
  const box = source.slice(source.indexOf("function SearchBox("), source.indexOf("function CloseMatches("));
  assert.match(box, /row\.kind === "all"/);
  assert.match(box, /onPick: \(\) => onSearch\(value\.trim\(\)\)/);
});

test("plain search timeouts stay visible and category counts skip unlistable rows", () => {
  const list = readFileSync(new URL("../src/lib/data/product-list.ts", import.meta.url), "utf8");
  const action = readFileSync(new URL("../src/app/actions/products.ts", import.meta.url), "utf8");
  const proxy = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
  assert.match(list, /timedOut: true/);
  assert.match(list, /rpc\("list_products"/);
  assert.equal(list.includes("searchProducts"), false);
  assert.match(list, /products-category-counts-v3/);
  assert.match(action, /loadCachedCategoryListings/);
  assert.match(proxy, /canonicalShopPath/);
  assert.match(proxy, /\/products\/browse\/breakfast/);
});
