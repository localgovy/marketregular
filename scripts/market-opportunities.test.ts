import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatOpportunityDate,
  formatOpportunityEvent,
  formatOpportunityMonth,
  formatOrganizerPhone,
  opportunityDetailsUnavailable,
  opportunityIsOpeningSoon,
  opportunityStillOpen,
  organizerPhoneHref,
  presentMarketOpportunities,
  selectMarketOpportunities,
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
    feeLabel: null,
    feeAmountCents: null,
    feeUnit: null,
    organizerEmail: null,
    organizerPhone: null,
    requirements: null,
    requirementFlags: [],
    deadlineBasis: null,
    opensMonth: null,
    eventStartsOn: null,
    eventEndsOn: null,
    eventVenue: null,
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

test("a published fee, contact, requirements, and market dates come through", () => {
  const rows = presentMarketOpportunities(
    [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Holiday vendors",
        summary: "Applications are open for the weekend market.",
        categories: [],
        apply_url: null,
        opens_on: null,
        closes_on: "2027-12-11",
        status: "open",
        fee_label: "$150 per day",
        fee_amount_cents: 15000,
        fee_unit: "Daily",
        organizer_email: "Vendors@Example.com",
        organizer_phone: "647-448-9029",
        requirements: "Bring your own insurance.",
        requirement_flags: ["insurance", "not-a-flag", "juried"],
        deadline_basis: "organizer",
        opens_month: null,
        event_starts_on: "2027-12-12",
        event_ends_on: "2027-12-13",
        event_venue: "Club hall",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
    ],
    [],
    "2027-03-15",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.feeLabel, "$150 per day");
  assert.equal(rows[0]?.feeAmountCents, 15000);
  assert.equal(rows[0]?.feeUnit, "daily");
  assert.equal(rows[0]?.organizerEmail, "vendors@example.com");
  assert.equal(rows[0]?.organizerPhone, "647-448-9029");
  assert.deepEqual(rows[0]?.requirementFlags, ["insurance", "juried"]);
  assert.equal(rows[0]?.deadlineBasis, "organizer");
  assert.equal(formatOpportunityEvent(rows[0]!), "Market on 12 December 2027–13 December 2027 at Club hall");
});

test("a range keeps its wording and does not invent a number", () => {
  const rows = presentMarketOpportunities(
    [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Spring show",
        summary: "Applications are open.",
        categories: [],
        apply_url: null,
        opens_on: null,
        closes_on: null,
        status: "open",
        fee_label: "Booths from $480 to $1,060",
        fee_amount_cents: 48000,
        fee_unit: "per-square-foot",
        deadline_basis: "estimate",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
    ],
    [],
    "2027-03-15",
  );
  assert.equal(rows[0]?.feeLabel, "Booths from $480 to $1,060");
  assert.equal(rows[0]?.feeAmountCents, null);
  assert.equal(rows[0]?.feeUnit, null);
  assert.equal(rows[0]?.deadlineBasis, null);
});

test("a month without a day is opening soon and is not an open call", () => {
  const soon = opening({
    title: "Artisans",
    opensOn: null,
    closesOn: null,
    opensMonth: "2027-01-01",
    deadlineBasis: null,
  });
  const dated = opening({
    title: "Bakers",
    opensOn: "2027-02-02",
    opensMonth: "2027-02-01",
  });
  assert.equal(opportunityIsOpeningSoon(soon), true);
  assert.equal(opportunityIsOpeningSoon(dated), false);
  assert.equal(formatOpportunityMonth("2027-01-01"), "January 2027");
  const selected = selectMarketOpportunities([dated, soon], {
    list: "all",
    sort: "match",
    feeUnit: "any",
    maxFeeCents: null,
    deadline: "any",
    requirement: "any",
  });
  assert.deepEqual(selected.open.map((row) => row.title), ["Bakers"]);
  assert.deepEqual(selected.soon.map((row) => row.title), ["Artisans"]);
  const openOnly = selectMarketOpportunities([dated, soon], {
    list: "open",
    sort: "match",
    feeUnit: "any",
    maxFeeCents: null,
    deadline: "any",
    requirement: "any",
  });
  assert.deepEqual(openOnly.soon, []);
  assert.equal(openOnly.open.length, 1);
});

test("fee, deadline, and requirement filters keep unpublished prices out of a cap", () => {
  const daily = opening({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Daily",
    feeLabel: "$40 a day",
    feeAmountCents: 4000,
    feeUnit: "daily",
    deadlineBasis: "estimate",
    requirementFlags: ["insurance"],
  });
  const seasonal = opening({
    id: "22222222-2222-4222-8222-222222222222",
    title: "Season",
    feeLabel: "$360 for the season",
    feeAmountCents: 36000,
    feeUnit: "seasonal",
    deadlineBasis: "organizer",
    requirementFlags: ["producer-only"],
  });
  const range = opening({
    id: "33333333-3333-4333-8333-333333333333",
    title: "Range",
    feeLabel: "$40–$200",
    feeAmountCents: null,
    feeUnit: null,
    deadlineBasis: null,
  });
  const base = {
    list: "all" as const,
    sort: "match" as const,
    feeUnit: "any" as const,
    maxFeeCents: null,
    deadline: "any" as const,
    requirement: "any" as const,
  };
  assert.deepEqual(
    selectMarketOpportunities([seasonal, range, daily], { ...base, feeUnit: "daily" }).open.map((row) => row.title),
    ["Daily"],
  );
  assert.deepEqual(
    selectMarketOpportunities([seasonal, range, daily], { ...base, maxFeeCents: 10000 }).open.map((row) => row.title),
    ["Daily"],
  );
  assert.deepEqual(
    selectMarketOpportunities([seasonal, daily], { ...base, sort: "fee" }).open.map((row) => row.title),
    ["Daily", "Season"],
  );
  assert.deepEqual(
    selectMarketOpportunities([daily, seasonal, range], { ...base, sort: "fee-desc" }).open.map((row) => row.title),
    ["Season", "Daily", "Range"],
  );
  assert.deepEqual(
    selectMarketOpportunities([seasonal, daily], { ...base, deadline: "estimate" }).open.map((row) => row.title),
    ["Daily"],
  );
  assert.deepEqual(
    selectMarketOpportunities([seasonal, daily], { ...base, requirement: "producer-only" }).open.map((row) => row.title),
    ["Season"],
  );
});

test("deadline sort puts a missing date last in both directions", () => {
  const later = opening({ title: "Later", closesOn: "2027-08-01" });
  const sooner = opening({ title: "Sooner", closesOn: "2027-04-01" });
  const rolling = opening({ title: "Rolling", closesOn: null });
  const base = {
    list: "open" as const,
    sort: "deadline" as const,
    feeUnit: "any" as const,
    maxFeeCents: null,
    deadline: "any" as const,
    requirement: "any" as const,
  };
  assert.deepEqual(
    selectMarketOpportunities([rolling, later, sooner], base).open.map((row) => row.title),
    ["Sooner", "Later", "Rolling"],
  );
  assert.deepEqual(
    selectMarketOpportunities([rolling, later, sooner], { ...base, sort: "deadline-desc" }).open.map((row) => row.title),
    ["Later", "Sooner", "Rolling"],
  );
});

test("the event line and the organizer phone keep the published parts", () => {
  assert.equal(
    formatOpportunityEvent({ eventStartsOn: "2027-02-15", eventEndsOn: "2027-02-15", eventVenue: "Audley Recreation Centre" }),
    "Market on 15 February 2027 at Audley Recreation Centre",
  );
  assert.equal(
    formatOpportunityEvent({ eventStartsOn: null, eventEndsOn: null, eventVenue: "The hall" }),
    "Market at The hall",
  );
  assert.equal(organizerPhoneHref("647-448-9029"), "tel:6474489029");
  assert.equal(organizerPhoneHref("905-735-1700 ext. 4000"), "tel:9057351700;ext=4000");
  assert.equal(organizerPhoneHref("call us"), null);
  assert.equal(formatOrganizerPhone("647-448-9029"), "(647) 448-9029");
  assert.equal(formatOrganizerPhone("905-735-1700 EXT. 4000"), "(905) 735-1700 ext. 4000");
  assert.equal(formatOrganizerPhone("555-1212 ext 123"), "555-1212 ext. 123");
});

test("a missing detail column is the signal to read the older select", () => {
  assert.equal(
    opportunityDetailsUnavailable("column market_opportunities.fee_label does not exist"),
    true,
  );
  assert.equal(
    opportunityDetailsUnavailable("Could not find the 'opens_month' column of 'market_opportunities' in the schema cache"),
    true,
  );
  assert.equal(opportunityDetailsUnavailable("permission denied for table market_opportunities"), false);
  assert.equal(
    opportunityDetailsUnavailable("column market_opportunities.organizer_phone does not exist"),
    true,
  );
});

test("a past opening month is not labelled as opening soon", () => {
  const rows = presentMarketOpportunities(
    [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Artisans",
        summary: "The organizer named a month that has passed.",
        categories: [],
        apply_url: null,
        opens_on: null,
        closes_on: "2027-06-01",
        status: "open",
        opens_month: "2026-01-01",
        markets: { name: "Wychwood Barns", slug: "wychwood-barns", status: "published" },
      },
    ],
    [],
    "2027-03-15",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.opensMonth, null);
  assert.equal(opportunityIsOpeningSoon(rows[0]!), false);
});
