import assert from "node:assert/strict";
import { test } from "node:test";
import { findPageBySlug } from "../src/data/find-pages.ts";
import { copyText, SITE_TITLE, siteCopy } from "../src/content/site-copy.ts";
import { findMatchKeys, hasIndexableFindVendors } from "../src/lib/find-indexing.ts";
import { indexFindMenus } from "../src/lib/data/snapshot-select.ts";
import { CATEGORIES, DAY_SLUGS } from "../src/lib/landing.ts";
import { vendorPageDescription } from "../src/lib/listing-copy.ts";
import { listingContactHasSubstance, vendorHasSubstance } from "../src/lib/listing-substance.ts";
import {
  isRobotsDisallowed,
  ROBOTS_DISALLOW,
  robotsRuleMatches,
} from "../src/lib/robots-policy.ts";
import { SITE_NAV } from "../src/lib/nav.ts";
import { publicSitemapEntries } from "../src/lib/sitemap-entries.ts";
import {
  ABOUT_CRUMB,
  BLOG_CRUMB,
  absoluteUrl,
  breadcrumbJsonLd,
  EVENTS_CRUMB,
  HOME_CRUMB,
  loginReturnPath,
  MARKETS_CRUMB,
  pageMeta,
  PRODUCTS_CRUMB,
  SITE_DESCRIPTION,
  webPageJsonLd,
  websiteJsonLd,
} from "../src/lib/seo.ts";

const publicPaths = [
  "/",
  "/markets",
  "/markets/wychwood-barns",
  "/markets/day",
  "/markets/day/sunday",
  "/markets/open-today",
  "/markets/tag/produce",
  "/vendors",
  "/vendors/hooked",
  "/products",
  "/find/bread-toronto",
  "/events",
  "/feed",
  "/about",
  "/blog",
  "/blog/this-weekend-at-the-market",
  "/privacy",
  "/terms",
  "/login",
  "/signup",
];

const privatePaths = [
  "/admin",
  "/admin/",
  "/admin/markets",
  "/account",
  "/account/password",
  "/account?next=/saved",
  "/vendor",
  "/vendor/",
  "/vendor/abc-uuid",
  "/vendor?error=1",
  "/market",
  "/market/",
  "/market/abc-uuid",
  "/market?request=1",
  "/auth/callback",
  "/auth/confirm",
  "/onboarding",
  "/onboarding?next=/vendor",
  "/saved",
  "/kept",
];

test("product search urls are not crawlable and the catalogue is", () => {
  assert.equal(isRobotsDisallowed("/products"), false);
  assert.equal(isRobotsDisallowed("/products?q=honey"), true);
  assert.equal(isRobotsDisallowed("/products?aisle=vegetables"), true);
  assert.equal(isRobotsDisallowed("/products/browse/all/featured"), true);
  assert.equal(isRobotsDisallowed("/products/search"), true);
  assert.equal(isRobotsDisallowed("/products/search?q=honey"), true);
});

test("public market and stall paths are crawlable", () => {
  for (const path of publicPaths) {
    assert.equal(isRobotsDisallowed(path), false, path);
  }
});

test("private portal paths stay disallowed", () => {
  for (const path of privatePaths) {
    assert.equal(isRobotsDisallowed(path), true, path);
  }
});

test("Disallow: /vendor does not appear as a prefix rule", () => {
  assert.equal(ROBOTS_DISALLOW.includes("/vendor"), false);
  assert.equal(ROBOTS_DISALLOW.includes("/market"), false);
  assert.ok(ROBOTS_DISALLOW.includes("/vendor$"));
  assert.ok(ROBOTS_DISALLOW.includes("/vendor/"));
  assert.ok(ROBOTS_DISALLOW.includes("/market$"));
  assert.ok(ROBOTS_DISALLOW.includes("/market/"));
});

test("the old /vendor prefix would have blocked stall pages", () => {
  assert.equal(robotsRuleMatches("/vendor", "/vendors/hooked"), true);
  assert.equal(robotsRuleMatches("/vendor$", "/vendors/hooked"), false);
  assert.equal(robotsRuleMatches("/vendor/", "/vendors/hooked"), false);
  assert.equal(robotsRuleMatches("/market", "/markets/wychwood-barns"), true);
  assert.equal(robotsRuleMatches("/market$", "/markets/wychwood-barns"), false);
});

test("sitemap listings are public paths robots allows", () => {
  const entries = publicSitemapEntries({
    markets: [{ slug: "wychwood-barns", updated_at: "2026-10-01T00:00:00.000Z" }],
    vendors: [{ slug: "hooked", updated_at: "2026-09-01T00:00:00.000Z" }],
    findSlugs: ["sourdough-toronto", "parsnips-toronto", "unknown-toronto", "sourdough-toronto"],
    posts: [{ slug: "in-season", date: "2026-09-15" }],
  });
  const paths = entries.map((entry) => entry.path);
  assert.ok(paths.includes("/"));
  assert.ok(paths.includes("/markets"));
  assert.ok(paths.includes("/products"));
  assert.ok(paths.includes("/events"));
  assert.ok(paths.includes("/markets/open-today"));
  assert.equal(paths.includes("/login"), false);
  assert.equal(paths.includes("/app/return"), false);
  assert.ok(paths.includes("/markets/wychwood-barns"));
  assert.ok(paths.includes("/vendors/hooked"));
  assert.ok(paths.includes("/blog/in-season"));
  assert.ok(paths.includes("/about"));
  assert.equal(paths.includes("/terms"), false);
  assert.equal(paths.includes("/privacy"), false);
  assert.equal(paths.includes("/vendors"), false);
  assert.equal(paths.includes("/vendor"), false);
  assert.equal(paths.includes("/market"), false);
  assert.equal(paths.includes("/admin"), false);
  for (const path of paths) {
    assert.equal(isRobotsDisallowed(path), false, path);
  }
  assert.deepEqual(paths.filter((path) => path.startsWith("/find/")), ["/find/sourdough-toronto"]);
  for (const day of DAY_SLUGS) {
    assert.ok(paths.includes(`/markets/day/${day}`), day);
  }
  for (const category of CATEGORIES) {
    assert.ok(paths.includes(`/markets/tag/${category.tag}`), category.tag);
  }
});

test("a blocked path never survives sitemap filtering", () => {
  const entries = publicSitemapEntries({
    markets: [{ slug: "wychwood-barns" }, { slug: "" }],
    vendors: [{ slug: "hooked" }, { slug: "" }],
    findSlugs: [],
    posts: [],
  });
  assert.equal(
    entries.some((entry) => isRobotsDisallowed(entry.path)),
    false,
  );
});

test("sitemap guide eligibility counts distinct vendors with eligible menus and market stalls", () => {
  const guide = findPageBySlug("ethiopian-food-toronto")!;
  const { slugs, classifiers } = findMatchKeys(guide);
  const rawMenus = ["a", "a", "b", "c", "d", "e", "off-roster", "pet-food", "not-classified"]
    .map((vendor_id, index) => ({
      id: `${index}`,
      vendor_id,
      product_category: vendor_id === "pet-food" ? "pet-food" : "prepared-foods",
    }));
  const assignments = rawMenus.slice(0, -1).map(({ id }) => ({
    menu_id: id,
    classifier_slug: classifiers[0]!,
  }));
  const matching = indexFindMenus(rawMenus, assignments)(slugs, classifiers);
  const eligible = new Set(["a", "b", "c", "d", "pet-food", "not-classified"]);
  assert.equal(hasIndexableFindVendors(guide, matching, eligible), false);
  eligible.add("e");
  assert.equal(hasIndexableFindVendors(guide, matching, eligible), true);
});

test("sitemap recognizes the same contact-only and empty vendor listings as vendor metadata", () => {
  const vendor = { about: null, website: null, instagram: null, tiktok: null, facebook: null, review_count: 0 };
  for (const contact of [
    { phone: "416-555-0110", email: null },
    { phone: null, email: "vendor@example.com" },
    { phone: " ", email: null },
    { phone: null, email: null },
  ]) {
    assert.equal(listingContactHasSubstance(contact), vendorHasSubstance(vendor, contact));
  }
  assert.equal(vendorHasSubstance(vendor, { phone: "416-555-0110", email: null }), true);
  assert.equal(vendorHasSubstance(vendor), false);
});

test("primary nav leads with markets and products", () => {
  assert.deepEqual(
    SITE_NAV.map((item) => item.href),
    ["/", "/markets", "/products", "/events", "/blog", "/saved"],
  );
});

test("every sign-in url stays crawlable and asks for noindex, follow", () => {
  assert.equal(isRobotsDisallowed("/login"), false);
  assert.equal(isRobotsDisallowed("/login?next=/saved"), false);
  assert.equal(isRobotsDisallowed("/login?error=session"), false);
  assert.equal(isRobotsDisallowed("/login?reset=1"), false);
  assert.equal(isRobotsDisallowed("/login?utm_source=test"), false);
  const login = pageMeta({
    title: siteCopy["/login"].title,
    description: siteCopy["/login"].description,
    path: "/login",
    index: false,
    follow: true,
  });
  assert.deepEqual(login.robots, {
    index: false,
    follow: true,
    googleBot: { index: false, follow: true },
  });
  assert.deepEqual(login.alternates, { canonical: "/login" });
});

test("sign-in returns to the account, the cookie page, or an explicit next", () => {
  assert.equal(loginReturnPath({ reset: "1", cookie: "/markets/example" }), "/account");
  assert.equal(loginReturnPath({ cookie: "/markets/example" }), "/markets/example");
  assert.equal(
    loginReturnPath({ next: "/vendors/river", cookie: "/markets/example" }),
    "/vendors/river",
  );
  assert.equal(loginReturnPath({}), "/account");
});

test("the homepage states the brand and the privacy lede does not", () => {
  const hero = copyText(siteCopy["/"].heroLede);
  assert.match(
    hero,
    /^MarketRegular helps you find farmers. markets across Toronto and the GTA, discover local vendors and see what they sell\.$/,
  );
  assert.equal(hero.includes("www.marketregular.com"), false);
  const privacy = copyText(siteCopy["/privacy"].lede, {
    effective: "7 December 2026",
  });
  assert.equal(
    privacy,
    "This policy explains how MarketRegular handles personal information. Current as of 7 December 2026.",
  );
  assert.equal(privacy.includes("www.marketregular.com"), false);
});

test("legal pages stay crawlable and ask for noindex, follow", () => {
  for (const path of ["/terms", "/privacy"] as const) {
    assert.equal(isRobotsDisallowed(path), false, path);
    const metadata = pageMeta({
      title: siteCopy[path].title,
      description: copyText(siteCopy[path].description),
      path,
      index: false,
      follow: true,
    });
    assert.deepEqual(metadata.robots, {
      index: false,
      follow: true,
      googleBot: { index: false, follow: true },
    });
  }
  const home = pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/" });
  assert.deepEqual(home.robots, { index: true, follow: true });
});

test("the homepage keeps the approved brand title and one consistent site name", () => {
  const metadata = pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/" });
  assert.deepEqual(metadata.title, { absolute: "MarketRegular | Farmers’ Markets in Toronto & the GTA" });
  assert.equal(
    metadata.description,
    "Discover farmers’ markets across Toronto and the GTA. Browse local vendors, explore their products and find out where and when to shop with MarketRegular.",
  );
  assert.equal(String(SITE_TITLE).includes(" · MarketRegular"), false);
  assert.equal(copyText(siteCopy["/"].heading), "MarketRegular: Toronto farmers’ market vendors");
  assert.equal(copyText(siteCopy["/"].heroLede).includes("Market Regular"), false);
  const graph = websiteJsonLd()["@graph"];
  const organizations = graph.filter((node) => node["@type"] === "Organization");
  const websites = graph.filter((node) => node["@type"] === "WebSite");
  assert.equal(organizations.length, 1);
  assert.equal(websites.length, 1);
  const organization = organizations[0];
  const website = websites[0];
  assert.equal(website?.name, "MarketRegular");
  assert.equal(organization?.name, "MarketRegular");
  assert.equal(website?.alternateName, "Market Regular");
  assert.equal("alternateName" in (organization ?? {}), false);
  assert.equal(organization?.legalName, "MarketRegular");
  assert.equal("sameAs" in (organization ?? {}), false);
  assert.equal("legalName" in (website ?? {}), false);
  assert.equal("potentialAction" in (website ?? {}), false);
  assert.equal(website?.publisher?.["@id"], organization?.["@id"]);
  const page = webPageJsonLd();
  assert.equal(page["@type"], "WebPage");
  assert.equal(page.name, SITE_TITLE);
  assert.equal(page.description, SITE_DESCRIPTION);
  assert.equal(page.isPartOf["@id"], website?.["@id"]);
  assert.equal(page.about["@id"], organization?.["@id"]);
});

test("top-level landing breadcrumbs include home and the current page", () => {
  for (const crumb of [MARKETS_CRUMB, PRODUCTS_CRUMB, EVENTS_CRUMB, ABOUT_CRUMB, BLOG_CRUMB]) {
    const trail = breadcrumbJsonLd([HOME_CRUMB, crumb]);
    assert.equal(trail.itemListElement.length >= 2, true, crumb.path);
    assert.equal(trail.itemListElement[0]?.item, absoluteUrl("/"));
    assert.equal(trail.itemListElement[1]?.item, absoluteUrl(crumb.path));
  }
});

test("sitelink landing titles stay unique and keep the brand suffix template", () => {
  assert.equal(copyText(siteCopy["/markets"].title), "Find Toronto farmers' markets");
  assert.equal(siteCopy["/products"].title, "Browse products");
  assert.equal(copyText(siteCopy["/events"].title), "Toronto market calendar");
  assert.equal(siteCopy["/events"].h1, "Market calendar");
  assert.equal(copyText(siteCopy["/about"].title), "About MarketRegular");
  assert.equal(copyText(siteCopy["/about"].h1), "About MarketRegular");
  for (const title of [
    copyText(siteCopy["/markets"].title),
    siteCopy["/products"].title,
    copyText(siteCopy["/events"].title),
  ]) {
    assert.equal(title.includes("MarketRegular"), false, title);
    const metadata = pageMeta({ title, description: "Example", path: "/example" });
    assert.equal(metadata.title, title);
  }
});

test("vendor snippet overrides affect only the reviewed listings", () => {
  const listing = { name: "Ordinary Bakery", about: null, marketNames: ["Test Market"], tags: ["bakery"] };
  assert.equal(vendorPageDescription({ ...listing, slug: "carousel-bakery" }),
    "Find Carousel Bakery at Toronto’s St. Lawrence Market. Browse its peameal bacon sandwiches, butter tarts and other menu items, and check market hours.");
  assert.equal(vendorPageDescription({ ...listing, slug: "chocosol-traders" }),
    "Find ChocoSol’s stone-ground chocolate and coffee at Toronto-area farmers’ markets. See its menu, market locations and hours.");
  assert.equal(vendorPageDescription({ ...listing, slug: "ordinary-bakery" }),
    "Ordinary Bakery sells bakery at Test Market.");
});
