import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  marketSearchSample,
  productSearchEmpty,
  searchReportFor,
  vendorSearchSample,
} from "../src/app/preview/_lib/product-search-preview.ts";
import {
  isPrivateSearchPhrase,
  parseProductSearchReport,
  productSearchDraftCopy,
  productSearchEmptyCopy,
  productSearchHasUnlisted,
  productSearchLede,
  productSearchTitle,
  productSearchUnavailableCopy,
  storedSearchPhrase,
  unmetDemandCount,
  unmetDemandLabel,
  unmetDemandLede,
  unmetDemandNoMatchCopy,
  unmetDemandNoneCopy,
  unmetDemandPhrases,
  visibleProductSearchPhrases,
  type ProductSearchPhrase,
} from "../src/lib/product-search-analytics.ts";

test("owner and staff titles stay sentence case", () => {
  assert.equal(productSearchTitle("your"), "What shoppers searched");
  assert.equal(productSearchTitle("this"), "What shoppers searched");
  assert.equal(productSearchTitle("this", " St. Lawrence Market "), "What shoppers searched for St. Lawrence Market");
});

test("market and vendor ledes name the scope", () => {
  assert.match(productSearchLede("market"), /limited to your market/);
  assert.match(productSearchLede("market", "this"), /limited to this market/);
  assert.match(productSearchLede("vendor"), /your menu was on the first page/);
  assert.match(productSearchLede("vendor", "this"), /this menu was on the first page/);
  assert.match(productSearchLede("market"), /30 minutes/);
});

test("empty, draft, and unavailable copy", () => {
  assert.match(productSearchEmptyCopy(), /Tracking started Dec 11/);
  assert.match(productSearchEmptyCopy(), /Searches will fill in as shoppers look/);
  assert.match(productSearchDraftCopy(), /still a draft/);
  assert.match(productSearchUnavailableCopy(), /aren’t available right now/);
});

test("a phrase list stops at eight, and a higher total is unlisted", () => {
  const phrases: ProductSearchPhrase[] = Array.from({ length: 9 }, (_, index) => ({
    phrase: `phrase ${index}`,
    last7: 1,
    prev7: 1,
    last30: 1,
  }));
  assert.equal(visibleProductSearchPhrases(phrases).length, 8);
  assert.equal(productSearchHasUnlisted({ last7: 8, prev7: 0, last30: 8 }, visibleProductSearchPhrases(phrases)), false);
  assert.equal(productSearchHasUnlisted({ last7: 9, prev7: 0, last30: 8 }, visibleProductSearchPhrases(phrases)), true);
});

test("an email or a phone number is not stored", () => {
  assert.equal(isPrivateSearchPhrase("sourdough"), false);
  assert.equal(isPrivateSearchPhrase("hello@stall.test"), true);
  assert.equal(isPrivateSearchPhrase("416-555-0148"), true);
  assert.equal(storedSearchPhrase("  Sweet Corn  "), "sweet corn");
  assert.equal(storedSearchPhrase("hello@stall.test"), null);
});

test("a report keeps the desk shape", () => {
  const report = parseProductSearchReport({
    asOf: "2026-12-11",
    empty: false,
    searches: { last7: 2, prev7: 0, last30: 2 },
    phrases: [{ phrase: "sourdough", last7: 2, prev7: 0, last30: 2 }],
    unmatched: [{ phrase: "oysters", last7: 1, prev7: 0, last30: 1 }],
  });
  assert.ok(report);
  assert.equal(report.empty, false);
  assert.equal(report.phrases[0]?.phrase, "sourdough");
  assert.equal(report.unmatched?.[0]?.phrase, "oysters");
  const vendor = parseProductSearchReport({
    asOf: "2026-12-11",
    searches: { last7: 0, prev7: 0, last30: 0 },
    phrases: [],
  });
  assert.equal(vendor?.empty, true);
  assert.equal(vendor?.unmatched, undefined);
  assert.equal(parseProductSearchReport({ asOf: "soon", searches: {}, phrases: [] }), null);
});

test("paging and the app catalogue do not record searches", () => {
  const screen = readFileSync(new URL("../src/app/products/screen.tsx", import.meta.url), "utf8");
  const paging = readFileSync(new URL("../src/app/actions/products.ts", import.meta.url), "utf8");
  const catalog = readFileSync(new URL("../src/lib/app-catalog.ts", import.meta.url), "utf8");
  assert.match(screen, /!searchOutcome\.timedOut/);
  assert.match(screen, /recordProductSearch/);
  assert.doesNotMatch(paging, /recordProductSearch/);
  assert.doesNotMatch(catalog, /recordProductSearch/);
});

test("the proxy sets the visitor cookie and does not override request headers", () => {
  const proxy = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /LISTING_AUDIENCE_COOKIE/);
  assert.match(proxy, /setAudienceCookie/);
  assert.doesNotMatch(proxy, /x-middleware-override-headers/);
  assert.doesNotMatch(proxy, /x-middleware-request-cookie/);
});

test("unmet demand keeps the busiest last-30-day misses", () => {
  assert.match(unmetDemandLede(), /last 30 days/);
  assert.match(unmetDemandLede(), /two browsers/);
  assert.equal(unmetDemandCount(42), "42 unmatched searches");
  assert.equal(unmetDemandCount(1), "1 unmatched search");
  assert.equal(unmetDemandLabel("sourdough bread"), "Sourdough bread");
  assert.equal(unmetDemandNoMatchCopy(), "No nearby vendor lists this.");
  assert.match(unmetDemandNoneCopy(), /last 30 days/);
  const rows = unmetDemandPhrases([
    { phrase: "honey", last7: 9, prev7: 1, last30: 10 },
    { phrase: "  ", last7: 4, prev7: 0, last30: 40 },
    { phrase: "oysters", last7: 1, prev7: 0, last30: 0 },
    { phrase: "mushrooms", last7: 2, prev7: 2, last30: 31 },
    { phrase: "sourdough bread", last7: 3, prev7: 1, last30: 42 },
  ]);
  assert.deepEqual(rows.map((row) => row.phrase), ["sourdough bread", "mushrooms", "honey"]);
  const capped = unmetDemandPhrases(
    Array.from({ length: 9 }, (_, index) => ({
      phrase: `phrase ${index}`,
      last7: 1,
      prev7: 0,
      last30: index + 1,
    })),
  );
  assert.equal(capped.length, 8);
  assert.equal(capped[0]?.phrase, "phrase 8");
});

test("sample totals sit above the listed phrases", () => {
  const marketListed = [...marketSearchSample.phrases, ...(marketSearchSample.unmatched ?? [])];
  assert.equal(productSearchHasUnlisted(marketSearchSample.searches, marketListed), true);
  assert.equal(productSearchHasUnlisted(vendorSearchSample.searches, vendorSearchSample.phrases), true);
  assert.equal(vendorSearchSample.unmatched, undefined);
  assert.equal(searchReportFor("empty", "market"), productSearchEmpty);
  assert.equal(searchReportFor("unavailable", "vendor"), null);
  assert.equal(searchReportFor("staff", "market"), marketSearchSample);
  assert.equal(searchReportFor("draft", "vendor")?.empty, true);
});
