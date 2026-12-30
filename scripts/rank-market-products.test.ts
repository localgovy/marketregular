import assert from "node:assert/strict";
import { test } from "node:test";
import { rankMarketProducts } from "../src/lib/rank-market-products.ts";
import { textListsName } from "../src/lib/header-match.ts";

test("ranked products put buyable items first and mix vendors", () => {
  const items = [
    { id: "a1", name: "Alpha 1", vendorId: "a", vendorName: "Alpha", priceCents: 500, imageUrl: "x", canBuy: true },
    { id: "a2", name: "Alpha 2", vendorId: "a", vendorName: "Alpha", priceCents: 400, imageUrl: "x", canBuy: true },
    { id: "b1", name: "Beta 1", vendorId: "b", vendorName: "Beta", priceCents: 700, imageUrl: null, canBuy: true },
    { id: "c1", name: "Closed", vendorId: "c", vendorName: "Closed", priceCents: 100, imageUrl: "x", canBuy: false },
  ];
  const ranked = rankMarketProducts(items);
  assert.equal(ranked[0]?.canBuy, true);
  assert.equal(ranked.at(-1)?.id, "c1");
  assert.equal(new Set(ranked.slice(0, 3).map((item) => item.vendorId)).size > 1, true);
});

test("market search still matches every word in the item or vendor name", () => {
  assert.equal(textListsName("rye bread", "Rye sourdough bread"), true);
  assert.equal(textListsName("rye bread", "Honey"), false);
});
