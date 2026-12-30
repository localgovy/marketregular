import assert from "node:assert/strict";
import { test } from "node:test";
import { loadNextPages, marketBrowseSearch, mergeProductPages, readMarketBrowse } from "../src/lib/market-browse.ts";

test("market browse reads view, search, category and day from the URL", () => {
  const state = readMarketBrowse("?view=vendors&q=bread&cat=bakery&day=6&sort=name", "products");
  assert.equal(state.view, "vendors");
  assert.equal(state.q, "bread");
  assert.equal(state.cat, "bakery");
  assert.equal(state.day, "6");
  assert.equal(state.sort, "name");
});

test("an unknown view falls back, and a long query is capped", () => {
  const state = readMarketBrowse(`?view=map&q=${"a".repeat(90)}`, "products");
  assert.equal(state.view, "products");
  assert.equal(state.q.length, 80);
});

test("the first extra page keeps earlier items and drops duplicates", () => {
  const merged = mergeProductPages(
    [{ id: "a" }, { id: "b" }],
    [{ id: "b" }, { id: "c" }],
  );
  assert.deepEqual(merged.map((item) => item.id), ["a", "b", "c"]);
});

test("load more keeps fetching until 24 new items or the list ends", async () => {
  const page = (start: number, count: number) => Array.from({ length: count }, (_, index) => ({ id: `p${start + index}`, cursor: `c${start + index}` }));
  const overlap = await loadNextPages(page(0, 24), "c23", async (after) => (after === "c23" ? page(20, 24) : page(40, 10)));
  assert.equal(overlap.added, 24);
  const partial = await loadNextPages(page(0, 24), "c23", async () => page(24, 10));
  assert.equal(partial.added, 10);
  const failed = loadNextPages(page(0, 24), "c23", async () => {
    throw new Error("load");
  });
  await assert.rejects(failed, /load/);
});

test("browse search omits default values", () => {
  assert.equal(marketBrowseSearch({ view: "products", q: "", cat: null, day: "all", sort: "ranked" }), "");
  assert.equal(marketBrowseSearch({ view: "hours", q: "pie", cat: null, day: "all", sort: "ranked" }), "?view=hours&q=pie");
});
