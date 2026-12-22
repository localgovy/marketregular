#!/usr/bin/env node
/**
 * Read-only branded SEO smoke check.
 *
 *   node scripts/seo-smoke.mjs
 *   node scripts/seo-smoke.mjs http://127.0.0.1:3000
 *   SEO_SMOKE_ORIGIN=https://www.marketregular.com node scripts/seo-smoke.mjs
 *
 * A 200 status is not enough. Each check looks for the expected HTML, robots,
 * sitemap, or structured-data content. No credentials are required.
 */
import assert from "node:assert/strict";

const origin = new URL(
  process.argv[2] || process.env.SEO_SMOKE_ORIGIN || "https://www.marketregular.com",
);
const browserUa =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const googlebotUa = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const expectedHomeTitle = "MarketRegular | Farmers’ Markets in Toronto & the GTA";
const expectedHomeDescription =
  "Discover farmers’ markets across Toronto and the GTA. Browse local vendors, explore their products and find out where and when to shop with MarketRegular.";
const canonicalOrigin = (
  process.env.SEO_SMOKE_CANONICAL_ORIGIN ||
  (origin.hostname === "localhost" || origin.hostname === "127.0.0.1"
    ? origin.origin
    : "https://www.marketregular.com")
).replace(/\/$/, "");

function decode(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return match ? decode(match[2] ?? match[3] ?? "") : "";
}

function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((match) => match[0]);
}

function titleOf(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decode(match[1].trim()) : "";
}

function metaContent(html, key, value) {
  for (const tag of tags(html, "meta")) {
    if (attr(tag, key).toLowerCase() === value.toLowerCase()) return attr(tag, "content");
  }
  return "";
}

function linkHref(html, rel) {
  for (const tag of tags(html, "link")) {
    const rels = attr(tag, "rel").toLowerCase().split(/\s+/);
    if (rels.includes(rel)) return attr(tag, "href");
  }
  return "";
}

function h1s(html) {
  return [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) =>
    decode(match[1].replace(/<[^>]+>/g, "").trim()),
  );
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(
    (match) => JSON.parse(match[1]),
  );
}

function breadcrumbs(html) {
  return jsonLdBlocks(html).filter((block) => block["@type"] === "BreadcrumbList");
}

function robotsTokens(value) {
  return value
    .toLowerCase()
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
}

function sitemapLocs(xml) {
  assert.match(xml, /<urlset[\s>]/i, "sitemap is not a urlset");
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((match) => decode(match[1].trim()));
}

async function request(path, { ua = browserUa, redirect = "manual" } = {}) {
  const url = new URL(path, origin);
  const response = await fetch(url, {
    method: "GET",
    redirect,
    headers: { "user-agent": ua, accept: "*/*" },
  });
  const body = await response.text();
  return { url, response, body, status: response.status, headers: response.headers };
}

function header(result, name) {
  return result.headers.get(name) ?? "";
}

async function checkHomepage(ua) {
  const result = await request("/", { ua, redirect: "follow" });
  assert.equal(result.status, 200, `homepage status for ${ua}`);
  assert.match(header(result, "content-type"), /text\/html/i, "homepage is HTML");
  assert.equal(titleOf(result.body), expectedHomeTitle, `homepage title for ${ua}`);
  assert.equal(metaContent(result.body, "name", "description"), expectedHomeDescription);
  assert.equal(linkHref(result.body, "canonical"), canonicalOrigin);
  assert.deepEqual(robotsTokens(metaContent(result.body, "name", "robots")), ["index", "follow"]);
  assert.equal(h1s(result.body)[0], "Find your next market.");
  assert.match(result.body, /MarketRegular helps you find farmers/);
  const visible = result.body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  assert.equal(visible.includes("Market Regular"), false, "visible spaced brand leaked");
  assert.equal(titleOf(result.body).includes(" · MarketRegular"), false, "homepage title duplicated the brand");

  const blocks = jsonLdBlocks(result.body);
  const graph = blocks.find((block) => Array.isArray(block["@graph"]))?.["@graph"] ?? [];
  const organization = graph.find((node) => node["@type"] === "Organization");
  const website = graph.find((node) => node["@type"] === "WebSite");
  const webpage = blocks.find((block) => block["@type"] === "WebPage");
  assert.ok(organization, "Organization JSON-LD missing");
  assert.ok(website, "WebSite JSON-LD missing");
  assert.ok(webpage, "WebPage JSON-LD missing");
  assert.equal(organization.name, "MarketRegular");
  assert.equal(website.name, "MarketRegular");
  assert.equal(website.alternateName, "Market Regular");
  assert.equal(website.publisher?.["@id"], organization["@id"]);
  assert.equal(webpage.isPartOf?.["@id"], website["@id"]);
  assert.equal(webpage.about?.["@id"], organization["@id"]);
  assert.equal("potentialAction" in website, false, "retired SearchAction is still present");
  assert.match(organization.logo?.url ?? "", /\/brand\/marketregular-mr\.png$/);

  const icon = linkHref(result.body, "icon");
  const apple = linkHref(result.body, "apple-touch-icon");
  assert.ok(icon, "favicon link missing");
  assert.ok(apple, "apple touch icon missing");
  return { icon, apple, html: result.body };
}

async function checkAsset(path) {
  const result = await request(path, { redirect: "follow" });
  assert.equal(result.status, 200, `${path} status`);
  assert.ok(result.body.length > 0, `${path} empty`);
  const type = header(result, "content-type");
  assert.match(type, /image\//i, `${path} content-type ${type}`);
}

async function checkLogin(path) {
  const result = await request(path, { redirect: "follow" });
  assert.equal(result.status, 200, `${path} status`);
  const robots = robotsTokens(metaContent(result.body, "name", "robots"));
  assert.ok(robots.includes("noindex"), `${path} missing noindex`);
  assert.ok(robots.includes("follow"), `${path} missing follow`);
  assert.equal(linkHref(result.body, "canonical"), `${canonicalOrigin}/login`);
  const xRobots = header(result, "x-robots-tag").toLowerCase();
  assert.match(xRobots, /noindex/, `${path} missing X-Robots-Tag noindex`);
  assert.match(xRobots, /follow/, `${path} missing X-Robots-Tag follow`);
}

async function checkLanding(path, expected) {
  const result = await request(path, { redirect: "follow" });
  assert.equal(result.status, 200, `${path} status`);
  assert.equal(titleOf(result.body), expected.title, `${path} title`);
  assert.equal(linkHref(result.body, "canonical"), expected.canonical, `${path} canonical`);
  assert.deepEqual(robotsTokens(metaContent(result.body, "name", "robots")), ["index", "follow"]);
  if (expected.h1) assert.equal(h1s(result.body)[0], expected.h1, `${path} h1`);
  if (expected.description) {
    assert.equal(metaContent(result.body, "name", "description"), expected.description, `${path} description`);
  }
  const trails = breadcrumbs(result.body);
  assert.equal(trails.length, 1, `${path} breadcrumb JSON-LD missing`);
  const items = trails[0].itemListElement ?? [];
  assert.ok(items.length >= 2, `${path} breadcrumb needs at least two items`);
  assert.equal(items[0]?.item, canonicalOrigin, `${path} breadcrumb should start at the homepage`);
  assert.equal(items.at(-1)?.item, expected.canonical, `${path} breadcrumb should end on the canonical URL`);
}

async function main() {
  const failures = [];
  const run = async (name, fn) => {
    try {
      await fn();
      console.log(`ok  ${name}`);
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : error}`);
      console.error(`fail  ${name}: ${error instanceof Error ? error.message : error}`);
    }
  };

  await run("homepage redirects and slash variants", async () => {
    if (origin.hostname === "www.marketregular.com" || origin.hostname === "marketregular.com") {
      const apex = await fetch("https://marketregular.com/", {
        redirect: "manual",
        headers: { "user-agent": browserUa },
      });
      assert.equal(apex.status, 308);
      assert.equal(apex.headers.get("location"), "https://www.marketregular.com/");
    }
    const slash = await request("/", { redirect: "manual" });
    const bare = await request("", { redirect: "manual" });
    assert.equal(slash.status, 200);
    assert.equal(bare.status, 200);
  });

  let icons;
  await run("homepage metadata for a browser", async () => {
    icons = await checkHomepage(browserUa);
  });
  await run("homepage metadata for Googlebot", async () => {
    const google = await checkHomepage(googlebotUa);
    if (icons) {
      assert.equal(google.icon, icons.icon);
      assert.equal(titleOf(google.html), titleOf(icons.html));
    }
  });

  await run("favicon and logo assets", async () => {
    assert.ok(icons, "homepage icon links were not read");
    await checkAsset(icons.icon);
    await checkAsset(icons.apple);
    await checkAsset("/brand/marketregular-mr.png");
    await checkAsset("/favicon.ico");
  });

  await run("login noindex and crawlability", async () => {
    const robots = await request("/robots.txt", { redirect: "follow" });
    assert.equal(robots.status, 200);
    assert.match(robots.body, new RegExp(`^Sitemap:\\s*${canonicalOrigin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/sitemap\\.xml$`, "m"));
    assert.equal(/disallow:\s*\/login\b/i.test(robots.body), false, "robots.txt blocks /login");
    await checkLogin("/login");
    await checkLogin("/login?next=/saved");
    await checkLogin("/login?error=session");
    await checkLogin("/login?reset=1");
    await checkLogin("/login?utm_source=seo-smoke");
  });

  let locs = [];
  await run("sitemap membership", async () => {
    const sitemap = await request("/sitemap.xml", { redirect: "follow" });
    assert.equal(sitemap.status, 200);
    assert.match(header(sitemap, "content-type"), /xml/i);
    locs = sitemapLocs(sitemap.body);
    assert.ok(locs.length > 10, "sitemap is unexpectedly small");
    assert.equal(locs.filter((loc) => loc === canonicalOrigin).length, 1);
    for (const path of ["/", "/markets", "/products", "/events", "/about", "/blog", "/markets/open-today"]) {
      const loc = path === "/" ? canonicalOrigin : `${canonicalOrigin}${path}`;
      assert.ok(locs.includes(loc), `sitemap missing ${loc}`);
    }
    for (const banned of ["/login", "/signup", "/saved", "/account", "/app/return", "/admin"]) {
      assert.equal(
        locs.some((loc) => loc === `${canonicalOrigin}${banned}` || loc.startsWith(`${canonicalOrigin}${banned}/`)),
        false,
        `sitemap includes ${banned}`,
      );
    }
    if (canonicalOrigin === "https://www.marketregular.com") {
      assert.equal(locs.some((loc) => /localhost|vercel\.app/i.test(loc)), false);
    }
  });

  await run("sitelink landing metadata", async () => {
    await checkLanding("/markets", {
      title: "Find Toronto farmers' markets · MarketRegular",
      canonical: `${canonicalOrigin}/markets`,
      h1: "Toronto farmers' markets",
    });
    await checkLanding("/products", {
      title: "Browse products · MarketRegular",
      canonical: `${canonicalOrigin}/products`,
      h1: "Products from Toronto markets.",
    });
    await checkLanding("/events", {
      title: "Toronto market calendar · MarketRegular",
      canonical: `${canonicalOrigin}/events`,
      h1: "Market calendar",
    });
    await checkLanding("/about", {
      title: "About MarketRegular",
      canonical: `${canonicalOrigin}/about`,
      h1: "About MarketRegular",
    });
    await checkLanding("/blog", {
      title: "Blog · MarketRegular",
      canonical: `${canonicalOrigin}/blog`,
      h1: "Blog",
    });
  });

  await run("representative market and vendor pages", async () => {
    const market = locs.find((loc) => /\/markets\/(?!day$|open-today$|tag\/)[^/]+$/.test(loc));
    const vendor = locs.find((loc) => /\/vendors\/[^/]+$/.test(loc));
    assert.ok(market, "no market listing in sitemap");
    assert.ok(vendor, "no vendor listing in sitemap");
    const marketPage = await request(new URL(market).pathname, { redirect: "follow" });
    const vendorPage = await request(new URL(vendor).pathname, { redirect: "follow" });
    assert.equal(marketPage.status, 200, market);
    assert.equal(vendorPage.status, 200, vendor);
    assert.equal(linkHref(marketPage.body, "canonical"), market);
    assert.equal(linkHref(vendorPage.body, "canonical"), vendor);
    assert.deepEqual(robotsTokens(metaContent(marketPage.body, "name", "robots")), ["index", "follow"]);
    assert.ok(titleOf(marketPage.body).includes("MarketRegular"), "market title missing brand");
    assert.ok(titleOf(vendorPage.body).includes("MarketRegular"), "vendor title missing brand");
    assert.ok(h1s(marketPage.body)[0], "market h1 missing");
    assert.ok(h1s(vendorPage.body)[0], "vendor h1 missing");
  });

  if (failures.length) {
    console.error(`\n${failures.length} SEO smoke check(s) failed`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nSEO smoke checks passed for ${origin.origin}`);
}

await main();
