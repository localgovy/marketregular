import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatOpportunityDate,
  opportunityStillOpen,
  presentMarketOpportunities,
  sortMarketOpportunities,
  type MarketOpportunity,
} from "../src/lib/market-opportunities.ts";

function opening(overrides: Partial<MarketOpportunity> = {}): MarketOpportunity {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Baker wanted",
    summary: "The market is taking applications from bakers.",
    categories: ["bread-and-bakery"],
    applyUrl: "https://example.com/apply",
    opensOn: "2027-03-01",
    closesOn: "2027-03-31",
    marketName: "Wychwood Barns",
    marketSlug: "wychwood-barns",
    ...overrides,
  };
}

test("dates render as a calendar day and reject impossible days", () => {
  assert.equal(formatOpportunityDate("2027-03-15"), "15 March 2027");
  assert.equal(formatOpportunityDate("2027-02-29"), null);
  assert.equal(formatOpportunityDate(null), null);
});

test("a call stays open through its close date", () => {
  assert.equal(opportunityStillOpen("2027-03-15", "2027-03-15"), true);
  assert.equal(opportunityStillOpen("2027-03-14", "2027-03-15"), false);
  assert.equal(opportunityStillOpen(null, "2027-03-15"), true);
});

test("matching menu categories sort ahead of an earlier deadline", () => {
  const bakery = opening({ id: "11111111-1111-4111-8111-111111111111", title: "Baker", closesOn: "2027-06-01" });
  const sooner = opening({
    id: "22222222-2222-4222-8222-222222222222",
    title: "Grower",
    categories: ["vegetables"],
    closesOn: "2027-04-01",
  });
  const sorted = sortMarketOpportunities([sooner, bakery], ["bread-and-bakery"]);
  assert.deepEqual(
    sorted.map((row) => row.title),
    ["Baker", "Grower"],
  );
});

test("within one group the soonest close date comes first and a rolling call comes last", () => {
  const later = opening({ title: "Later", closesOn: "2027-08-01", categories: [] });
  const sooner = opening({ title: "Sooner", closesOn: "2027-04-01", categories: [] });
  const rolling = opening({ title: "Rolling", closesOn: null, categories: [] });
  const sorted = sortMarketOpportunities([rolling, later, sooner], []);
  assert.deepEqual(
    sorted.map((row) => row.title),
    ["Sooner", "Later", "Rolling"],
  );
});

test("present keeps a published open call and drops closed, expired, and unpublished rows", () => {
  const rows = presentMarketOpportunities(
    [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Baker wanted",
        summary: "Applications are open for bread.",
        categories: ["bread-and-bakery", "not-a-category", "bread-and-bakery"],
        apply_url: "https://example.com/apply",
        opens_on: "2027-03-01",
        closes_on: "2027-04-01",
        status: "open",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        title: "Closed call",
        summary: "This call has ended.",
        categories: [],
        apply_url: null,
        opens_on: null,
        closes_on: null,
        status: "closed",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        title: "Past call",
        summary: "The deadline has passed.",
        categories: ["bread-and-bakery"],
        apply_url: null,
        opens_on: "2026-01-01",
        closes_on: "2026-02-01",
        status: "open",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        title: "Draft market",
        summary: "This market is not published.",
        categories: [],
        apply_url: "http://example.com/apply",
        opens_on: null,
        closes_on: null,
        status: "open",
        markets: { name: "Hidden Market", slug: "hidden-market", status: "draft" },
      },
    ],
    ["bread-and-bakery"],
    "2027-03-15",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.title, "Baker wanted");
  assert.deepEqual(rows[0]?.categories, ["bread-and-bakery"]);
  assert.equal(rows[0]?.applyUrl, "https://example.com/apply");
});

test("a dated prefix and an http link still show, and a bad open date does not hide the call", () => {
  const rows = presentMarketOpportunities(
    [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "  Baker wanted  ",
        summary: "Applications are open for bread.",
        categories: ["Bread-and-bakery"],
        apply_url: "http://example.com/apply",
        opens_on: "not-a-date",
        closes_on: "2027-04-15T00:00:00",
        status: "open",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
    ],
    [],
    "2027-03-15",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.title, "Baker wanted");
  assert.equal(rows[0]?.opensOn, null);
  assert.equal(rows[0]?.closesOn, "2027-04-15");
  assert.equal(rows[0]?.applyUrl, "https://example.com/apply");
  assert.deepEqual(rows[0]?.categories, []);
});
