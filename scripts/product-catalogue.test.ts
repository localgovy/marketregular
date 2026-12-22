import assert from "node:assert/strict";
import { test } from "node:test";
import { FIND_SLUGS_AT_PRODUCTS } from "../src/data/find-redirects.ts";
import {
  BREAKFAST_ID,
  BREAKFAST_SLUGS,
  FEATURED_PRODUCT_SLUGS,
  canonicalBrowsePath,
  canonicalProductPath,
  catalogueAisles,
  catalogueSpotlightView,
  filterCatalogue,
  liveFindPages,
  parseAisle,
  sortCatalogue,
} from "../src/lib/product-catalogue.ts";

const live = liveFindPages();
const liveSlugs = new Set(live.map((page) => page.slug));

test("folded find slugs stay out of the products directory", () => {
  assert.equal(FIND_SLUGS_AT_PRODUCTS.includes("oranges-toronto"), true);
  assert.equal(FIND_SLUGS_AT_PRODUCTS.includes("sourdough-toronto"), false);
  for (const slug of FIND_SLUGS_AT_PRODUCTS) {
    assert.equal(liveSlugs.has(slug), false, slug);
  }
});

test("featured and breakfast products are live find pages", () => {
  for (const slug of FEATURED_PRODUCT_SLUGS) assert.equal(liveSlugs.has(slug), true, slug);
  for (const slug of BREAKFAST_SLUGS) assert.equal(liveSlugs.has(slug), true, slug);
  assert.equal(filterCatalogue(live, BREAKFAST_ID).length, BREAKFAST_SLUGS.length);
});

test("general bread leads the bakery aisle", () => {
  const bakery = sortCatalogue(filterCatalogue(live, "bread-and-bakery"), "featured", "bread-and-bakery");
  assert.equal(bakery[0]?.slug, "bread-toronto");
  assert.equal(bakery[0]?.term, "General Bread");
});

test("featured order leads with sourdough and name order is alphabetical", () => {
  assert.equal(sortCatalogue(live, "featured")[0]?.slug, "sourdough-toronto");
  const named = sortCatalogue(live, "name").map((page) => page.term);
  const sorted = [...named].sort((a, b) => a.localeCompare(b, "en-CA"));
  assert.deepEqual(named, sorted);
});

test("redundant and invalid browse params canonicalize", () => {
  assert.equal(canonicalBrowsePath(undefined, undefined), null);
  assert.equal(canonicalBrowsePath("", "featured"), "/products");
  assert.equal(canonicalBrowsePath("vegetables", "featured"), "/products?aisle=vegetables");
  assert.equal(canonicalBrowsePath("vegetables", "name"), null);
  assert.equal(canonicalBrowsePath("nope", "name"), "/products?sort=name");
  assert.equal(canonicalBrowsePath("nope", "price"), "/products");
});

test("product filters that the page ignores are dropped from the URL", () => {
  assert.equal(
    canonicalProductPath({
      q: "honey",
      openRaw: "1",
      openToday: true,
      market: "wychwood",
      marketRaw: "wychwood",
      dayRaw: "6",
      day: 6,
      aisleRaw: "",
      sortRaw: "",
    }),
    null,
  );
  assert.equal(
    canonicalProductPath({
      q: "honey",
      openRaw: "1",
      openToday: true,
      market: "",
      marketRaw: "missing",
      dayRaw: "9",
      day: null,
      aisleRaw: "vegetables",
      sortRaw: "name",
    }),
    "/products?q=honey&open=1&aisle=vegetables&sort=name",
  );
  assert.equal(
    canonicalProductPath({
      q: "",
      openRaw: "yes",
      openToday: false,
      market: "",
      marketRaw: "",
      dayRaw: "",
      day: null,
      aisleRaw: "",
      sortRaw: "featured",
    }),
    "/products",
  );
});

test("an unknown aisle is ignored and every live aisle has a page", () => {
  assert.equal(parseAisle("not-an-aisle"), null);
  assert.equal(parseAisle("  vegetables  "), "vegetables");
  assert.equal(parseAisle("breakfast"), "breakfast");
  const aisles = catalogueAisles(live);
  assert.ok(aisles.length > 16);
  assert.ok(aisles.some((aisle) => aisle.id === "spices-and-seasonings"));
  assert.ok(aisles.some((aisle) => aisle.id === "oils-and-vinegars"));
  assert.ok(aisles.some((aisle) => aisle.id === "clothing-and-accessories"));
  assert.ok(aisles.some((aisle) => aisle.id === "flour-and-grains"));
  assert.ok(aisles.some((aisle) => aisle.id === "jewellery-and-accessories"));
  assert.ok(aisles.some((aisle) => aisle.id === "body-care"));
  assert.ok(aisles.some((aisle) => aisle.id === "candles-and-crafts"));
  assert.ok(aisles.some((aisle) => aisle.id === "plants-and-flowers"));
  assert.equal(aisles.some((aisle) => aisle.id === "cuisine"), false);
  assert.equal(aisles.some((aisle) => aisle.id === "production"), false);
  assert.equal(aisles.some((aisle) => aisle.id === "format"), false);
  assert.equal(parseAisle("cuisine"), "cuisine");
  assert.equal(aisles[0]?.id, "vegetables");
  const cheese = aisles.find((aisle) => aisle.id === "cheese-and-dairy");
  assert.deepEqual(
    cheese?.pages.map((page) => page.slug),
    ["cheese-toronto", "milk-toronto", "butter-toronto", "yogurt-toronto"],
  );
  const drinks = aisles.find((aisle) => aisle.id === "beverages");
  assert.ok(drinks?.pages.some((page) => page.slug === "juices-toronto"));
  assert.ok(aisles.every((aisle) => aisle.pages.length > 0));
});

test("alcohol spotlight lists wine and beer without leaving the catalogue", () => {
  const guides = live.map((page) => ({ ...page, imageUrl: null, imageAlt: null }));
  const aisles = catalogueAisles(live);
  const alcohol = catalogueSpotlightView({
    guides,
    aisles,
    aisle: "alcohol",
    aislePhotos: {},
  });
  assert.equal(alcohol.label, "Alcohol");
  assert.equal(alcohol.blurb, "Wine and beer");
  assert.deepEqual(
    alcohol.topGuides.map((guide) => guide.slug),
    ["wine-toronto", "beer-toronto"],
  );
  const cuisine = catalogueSpotlightView({
    guides,
    aisles,
    aisle: "cuisine",
    aislePhotos: {},
  });
  assert.equal(cuisine.label, "Featured market products");
  assert.equal(filterCatalogue(guides, "alcohol").length, 2);
  assert.ok(filterCatalogue(guides, null).length > filterCatalogue(guides, "alcohol").length);
});
