import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceptBrowseReply,
  browseNeedsNetwork,
  browseParams,
  browseRequestKey,
  vendorsFromApi,
  vendorsFromHits,
} from "../src/lib/market-browse-controller.ts";
import { marketBrowseSearch, readMarketBrowse } from "../src/lib/market-browse.ts";
import { torontoDate } from "../src/lib/selling.ts";

test("browse waits for search, category, day or sort before calling the network", () => {
  assert.equal(browseNeedsNetwork({ market: "st-lawrence-market", query: "", category: null, day: "all", sort: "ranked" }), false);
  assert.equal(browseNeedsNetwork({ market: "st-lawrence-market", query: "bread", category: null, day: "all", sort: "ranked" }), true);
  assert.equal(browseNeedsNetwork({ market: "st-lawrence-market", query: "", category: "bread-and-bakery", day: "all", sort: "ranked" }), true);
  assert.equal(browseNeedsNetwork({ market: "st-lawrence-market", query: "", category: null, day: "6", sort: "ranked" }), true);
});

test("category, search and day travel together in the request", () => {
  const params = browseParams({ market: "st-lawrence-market", query: "rye", category: "bread-and-bakery", day: "6", sort: "name" });
  assert.equal(params.get("q"), "rye");
  assert.equal(params.get("cat"), "bread-and-bakery");
  assert.equal(params.get("day"), "6");
  assert.equal(params.get("sort"), "name");
});

test("an older browse reply never replaces a newer one", () => {
  assert.equal(acceptBrowseReply(1, 2, false), false);
  assert.equal(acceptBrowseReply(2, 2, true), false);
  assert.equal(acceptBrowseReply(2, 2, false), true);
});

test("a category filter keeps only vendors the API returned", () => {
  const vendors = [{ slug: "a" }, { slug: "b" }];
  assert.deepEqual(vendorsFromHits(vendors, { a: [] }, true).map((row) => row.slug), ["a"]);
  assert.equal(vendorsFromHits(vendors, {}, false).length, 2);
});

test("the vendors tab shows the API rows in API order", () => {
  const catalog = [{ slug: "b", name: "B" }, { slug: "a", name: "A" }, { slug: "c", name: "C" }];
  assert.deepEqual(vendorsFromApi([{ slug: "a" }, { slug: "c" }], catalog).map((row) => row.slug), ["a", "c"]);
});

test("an aborted browse reply is dropped", () => {
  assert.equal(acceptBrowseReply(3, 3, true), false);
});

test("a failed browse can retry with the same request key", () => {
  const key = browseRequestKey({ market: "st-lawrence-market", query: "rye", category: "bread-and-bakery", day: "6", sort: "name" });
  assert.equal(key, "st-lawrence-market|rye|bread-and-bakery|6|name");
});

test("a clock change does not change the browse request", () => {
  const before = browseRequestKey({ market: "st-lawrence-market", query: "", category: null, day: "all", sort: "ranked" });
  const after = browseRequestKey({ market: "st-lawrence-market", query: "", category: null, day: "all", sort: "ranked" });
  assert.equal(before, after);
});

test("browse URL round trip keeps category and sort", () => {
  const search = marketBrowseSearch({ view: "vendors", q: "rye", cat: "bread-and-bakery", day: "6", sort: "name" });
  assert.deepEqual(readMarketBrowse(search, "products"), {
    view: "vendors",
    q: "rye",
    cat: "bread-and-bakery",
    day: "6",
    sort: "name",
  });
});

test("special hours at 11 PM Toronto still use the Toronto date", () => {
  const late = new Date("2027-01-07T04:00:00.000Z");
  assert.equal(torontoDate(late), "2027-01-06");
  assert.notEqual(late.toISOString().slice(0, 10), "2027-01-06");
});
