import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  audienceChange,
  isListingAudienceFetch,
  isObviousCrawler,
  isPrefetchRequest,
  listingAudienceEmptyCopy,
  parseAudienceRequest,
  parseListingAudienceReport,
  pickApplyHref,
} from "../src/lib/listing-audience.ts";

const migration = readFileSync(
  new URL("../supabase/migrations/20261208181000_listing_audience.sql", import.meta.url),
  "utf8",
);

test("obvious crawlers and prefetches are skipped, shoppers are not", () => {
  assert.equal(isObviousCrawler("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
  assert.equal(isObviousCrawler("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"), true);
  assert.equal(isObviousCrawler("curl/8.7.1"), true);
  assert.equal(isObviousCrawler("Mozilla/5.0 HeadlessChrome/120.0.0.0 Safari/537.36"), true);
  assert.equal(
    isObviousCrawler(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    ),
    false,
  );
  assert.equal(isObviousCrawler(""), false);
  assert.equal(isObviousCrawler(null), false);
  assert.equal(isPrefetchRequest(new Headers({ purpose: "prefetch" })), true);
  assert.equal(isPrefetchRequest(new Headers({ "sec-purpose": "prefetch" })), true);
  assert.equal(isPrefetchRequest(new Headers({ "next-router-prefetch": "1" })), true);
  assert.equal(isPrefetchRequest(new Headers({ "sec-fetch-site": "same-origin" })), false);
  assert.equal(isListingAudienceFetch("same-origin"), true);
  assert.equal(isListingAudienceFetch("cross-site"), false);
  assert.equal(isListingAudienceFetch(null), false);
  for (const machine of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    "WhatsApp/2.23.20.0",
  ]) {
    assert.equal(isObviousCrawler(machine), true, machine);
  }
  for (const shopper of [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 GoogleApp",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.1",
  ]) {
    assert.equal(isObviousCrawler(shopper), false, shopper);
  }
});

test("a public event names a published slug and a known click", () => {
  assert.deepEqual(parseAudienceRequest({ kind: "market", slug: "st-lawrence-market", event: "page_view" }), {
    kind: "market",
    slug: "st-lawrence-market",
    event: "page_view",
  });
  assert.equal(parseAudienceRequest({ kind: "vendor", slug: "not a slug", event: "website" }), null);
  assert.equal(parseAudienceRequest({ kind: "market", slug: "st-lawrence-market", event: "save" }), null);
  assert.equal(parseAudienceRequest({ kind: "shopper", slug: "st-lawrence-market", event: "page_view" }), null);
});

test("empty state names the day tracking started, without a dash", () => {
  const copy = listingAudienceEmptyCopy();
  assert.equal(copy, "Tracking started Dec 8. Your numbers will fill in as shoppers visit.");
  assert.equal(copy.includes("—"), false);
  assert.equal(audienceChange(4, 1), "up");
  assert.equal(audienceChange(1, 4), "down");
  assert.equal(audienceChange(2, 2), "same");
});

test("the report keeps a stable metric list for a later email", () => {
  const report = parseListingAudienceReport({
    asOf: "2026-12-08",
    empty: false,
    metrics: [{ metric: "page_view", last7: 3, prev7: 1, last30: 9 }],
  });
  assert.ok(report);
  assert.equal(report.empty, false);
  assert.deepEqual(
    report.metrics.map((row) => row.metric),
    ["page_view", "save", "website", "instagram", "directions", "apply", "phone", "email"],
  );
  assert.equal(report.metrics[0]?.last7, 3);
  assert.equal(report.metrics[1]?.last30, 0);
  assert.equal(parseListingAudienceReport({ asOf: "soon", metrics: [] }), null);
});

test("an apply link has to be https and still open", () => {
  const rows = [
    { apply_url: "http://example.com/apply", closes_on: "2026-12-20" },
    { apply_url: "https://example.com/past", closes_on: "2026-12-01" },
    { apply_url: "https://example.com/apply", closes_on: null },
  ];
  assert.equal(pickApplyHref(rows, "2026-12-08"), "https://example.com/apply");
  assert.equal(pickApplyHref([{ apply_url: "javascript:alert(1)", closes_on: null }], "2026-12-08"), null);
});

test("the migration dedupes for 30 minutes and does not expose the seen table", () => {
  assert.match(migration, /interval '30 minutes'/);
  assert.match(migration, /p_visitor_hash like '0%'/);
  assert.match(migration, /limit 32/);
  assert.match(migration, /America\/Toronto/);
  assert.match(migration, /listing_audience_report/);
  assert.match(migration, /revoke all on table public\.listing_traffic_seen from public, anon, authenticated/);
  assert.doesNotMatch(migration, /market_opportunities/);
  assert.doesNotMatch(migration, /selling_approved/);
  assert.doesNotMatch(migration, /\binet\b|x-forwarded-for|x-real-ip/i);
});
