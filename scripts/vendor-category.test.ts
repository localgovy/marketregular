import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  categoryIdsForVendor,
  categoryLabel,
  vendorSummaryLine,
} from "../src/lib/vendor-category.ts";

test("a stall with no matching tag has no product category", () => {
  assert.deepEqual(categoryIdsForVendor("Fudge Apothecary Beer Nut Co", []), []);
  assert.deepEqual(categoryIdsForVendor("Candle maker", ["vegan", "gluten-free"]), []);
  assert.deepEqual(categoryIdsForVendor("Neighbourhood stall", ["indoor", "seasonal"]), []);
});

test("produce and vegetable tags still map to vegetables", () => {
  assert.deepEqual(categoryIdsForVendor("Field farm", ["produce"]), ["vegetables"]);
  assert.deepEqual(categoryIdsForVendor("Organic farm", ["organic"]), ["vegetables"]);
  assert.deepEqual(categoryIdsForVendor("Mushroom grower", ["mushrooms"]), ["vegetables"]);
  assert.equal(categoryLabel("vegetables"), "Vegetables");
});

test("non-food tags use an existing display category", () => {
  assert.deepEqual(categoryIdsForVendor("Jeweller", ["jewelry"]), ["clothing-and-accessories"]);
  assert.deepEqual(categoryIdsForVendor("Potter", ["crafts"]), ["art-and-stationery"]);
  assert.deepEqual(categoryIdsForVendor("Florist", ["flowers"]), ["garden-and-outdoor"]);
  assert.deepEqual(categoryIdsForVendor("Nursery", ["plants"]), ["garden-and-outdoor"]);
  assert.deepEqual(categoryIdsForVendor("Brewery", ["beer"]), ["alcohol"]);
  assert.deepEqual(categoryIdsForVendor("Cidery", ["cider"]), ["alcohol"]);
  assert.deepEqual(categoryIdsForVendor("Winery", ["wine"]), ["alcohol"]);
  assert.equal(categoryLabel("clothing-and-accessories"), "Clothing and accessories");
  assert.equal(categoryLabel("art-and-stationery"), "Art and stationery");
  assert.equal(categoryLabel("alcohol"), "Alcohol");
});

test("a known category keeps the market sentence", () => {
  const line = vendorSummaryLine({
    name: "Field farm",
    about: null,
    categoryLabel: "Vegetables",
    marketNames: ["Wychwood Barns", "Evergreen Brick Works", "Sorauren"],
  });
  assert.equal(
    line,
    "Field farm brings vegetables and seasonal market goods to Wychwood Barns and Evergreen Brick Works, and 1 other Ontario farmers' market.",
  );
});

test("an empty about does not invent a category", () => {
  const line = vendorSummaryLine({
    name: "Fudge Apothecary Beer Nut Co",
    about: "  ",
    categoryLabel: null,
    marketNames: ["Junction Flea"],
  });
  assert.equal(line, "Fudge Apothecary Beer Nut Co sells at Junction Flea.");
  assert.equal(line.toLowerCase().includes("vegetable"), false);
});

test("several markets stay in the neutral sentence", () => {
  const line = vendorSummaryLine({
    name: "North Studio",
    about: null,
    categoryLabel: null,
    marketNames: ["Withrow", "Riverdale", "Dufferin Grove"],
  });
  assert.equal(
    line,
    "North Studio sells at Withrow and Riverdale, and 1 other Ontario farmers' market.",
  );
});

test("a stall with no markets and no category stays neutral", () => {
  const line = vendorSummaryLine({
    name: "North Studio",
    about: null,
    categoryLabel: null,
    marketNames: [],
  });
  assert.equal(line, "North Studio is a Toronto & Ontario farmers' market vendor.");
  assert.equal(line.toLowerCase().includes("vegetable"), false);
});

test("a written about is left alone", () => {
  assert.equal(
    vendorSummaryLine({
      name: "Field farm",
      about: "Grown on the farm.",
      categoryLabel: null,
      marketNames: ["Wychwood Barns"],
    }),
    "Grown on the farm.",
  );
});

test("stall pages do not default a missing category to vegetables", () => {
  const files = [
    "src/lib/vendor-atlas-data.ts",
    "src/lib/home-atlas-data.ts",
    "src/app/preview/_lib/home-preview-data.ts",
    "src/app/preview/_lib/vendor-preview-data.ts",
    "src/app/preview/_lib/markets-preview-data.ts",
  ];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.equal(source.includes('?? "vegetables"'), false, file);
    assert.equal(source.includes('add("vegetables")'), false, file);
  }
});
