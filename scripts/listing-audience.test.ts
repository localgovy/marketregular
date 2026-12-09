import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AUDIENCE_METRICS,
  audienceChange,
  audienceWriteStatus,
  isListingAudienceFetch,
  isObviousCrawler,
  isPrefetchRequest,
  LISTING_AUDIENCE_LEDE,
  listingAudienceChannels,
  listingAudienceDraftCopy,
  listingAudienceEmptyCopy,
  listingAudienceTitle,
  parseAudienceRequest,
  marketOpensDirections,
  parseListingAudienceReport,
  pickApplyHref,
  vendorMarketOpensDirections,
  vendorRosterOpensDirections,
  visibleAudienceMetrics,
  type AudienceWindow,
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
  assert.equal(listingAudienceEmptyCopy("this"), "Tracking started Dec 8. Numbers will fill in as shoppers visit.");
  assert.equal(listingAudienceDraftCopy(), "This listing is still a draft. New visits count once it’s published.");
  assert.equal(listingAudienceTitle("your", "Wychwood Barns"), "How your page is doing");
  assert.equal(listingAudienceTitle("this", " Wychwood Barns "), "How Wychwood Barns is doing");
  assert.equal(listingAudienceTitle("this", "  "), "How this page is doing");
  assert.equal(copy.includes("—"), false);
  assert.equal(listingAudienceDraftCopy().includes("—"), false);
  assert.equal(LISTING_AUDIENCE_LEDE.includes("signed-in"), true);
  assert.equal(audienceChange(4, 1), "up");
  assert.equal(audienceChange(1, 4), "down");
  assert.equal(audienceChange(2, 2), "same");
});

test("a contact row stays when the page offers it, or when it already has a count", () => {
  const channels = listingAudienceChannels({
    phone: "416-392-7219",
    email: "not an email",
    website: "https://example.com",
    instagram: "@stall",
    directions: false,
    apply: false,
  });
  assert.equal(channels.phone, true);
  assert.equal(channels.email, false);
  assert.equal(channels.website, true);
  assert.equal(channels.instagram, true);
  assert.equal(channels.directions, false);
  assert.equal(channels.apply, false);
  assert.equal(listingAudienceChannels({ phone: "the Saturday booth" }).phone, false);

  const metrics: AudienceWindow[] = AUDIENCE_METRICS.map((metric) => ({
    metric,
    last7: 0,
    prev7: 0,
    last30: 0,
  }));
  const page = metrics.find((row) => row.metric === "page_view");
  const directions = metrics.find((row) => row.metric === "directions");
  assert.ok(page && directions);
  page.last7 = 4;
  directions.last30 = 2;
  assert.deepEqual(
    visibleAudienceMetrics(metrics, channels).map((row) => row.metric),
    ["page_view", "save", "website", "instagram", "directions", "phone"],
  );
});

test("a failed audience write is not treated as counted, and directions follow the public page", () => {
  assert.equal(audienceWriteStatus(false), 204);
  assert.equal(audienceWriteStatus(true), 503);
  assert.equal(marketOpensDirections({ address: " 91 Front " }), true);
  assert.equal(marketOpensDirections({ address: "  ", lat: 43.65, lng: -79.37 }), true);
  assert.equal(marketOpensDirections({ address: "", lat: null, lng: -79.37 }), false);
  assert.equal(vendorMarketOpensDirections("  "), false);
  assert.equal(vendorMarketOpensDirections("91 Front Street East"), true);
  assert.equal(
    vendorRosterOpensDirections([
      { market_published: false, market_address: "91 Front Street East" },
      { market_published: true, market_address: "  " },
    ]),
    false,
  );
  assert.equal(
    vendorRosterOpensDirections([{ market_published: true, market_address: "91 Front Street East" }]),
    true,
  );
  assert.equal(vendorRosterOpensDirections([{ market_published: true }]), true);
  assert.equal(vendorRosterOpensDirections([{ market_published: false }]), false);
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
