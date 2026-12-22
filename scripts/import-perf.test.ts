import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { suggestRange } from "../src/lib/imports/regions.ts";
import { parseDelimited } from "../src/lib/imports/sources/delimited.ts";
import { parseXlsx } from "../src/lib/imports/sources/xlsx.ts";

function csvRows(count: number) {
  return ["Product name,Retail price CAD", ...Array.from({ length: count }, (_, index) => `Item ${index + 1},$7.50`)].join("\n");
}

test("local parse and review stay inside the import time cap", async () => {
  const csvStart = Date.now();
  const csv = parseDelimited(csvRows(1000));
  const csvMs = Date.now() - csvStart;
  assert.equal(csv.ok, true);
  assert.ok(csvMs < 10_000, `CSV parse took ${csvMs} ms`);

  const largeStart = Date.now();
  const large = parseDelimited(csvRows(9_999));
  const largeMs = Date.now() - largeStart;
  assert.equal(large.ok, true);
  assert.ok(largeMs < 10_000, `10,000-row CSV parse took ${largeMs} ms`);

  const menu = Array.from({ length: 80 }, (_, index) => ({
    id: `item-${index}`,
    name: `Item ${index + 1}`,
    priceCents: 700,
    revision: "a".repeat(32),
    forSale: false,
    containsAlcohol: false,
    productCategory: null,
  }));
  const grid = [
    ["Product name", "Retail price CAD"],
    ...Array.from({ length: 500 }, (_, index) => [`Item ${(index % 80) + 1}`, "$7.50"]),
  ];
  const range = suggestRange(grid);
  assert.equal(range.ok, true);
  if (!range.ok) return;
  const reviewStart = Date.now();
  const review = reviewGrid({ purpose: "menu", grid, range: range.range, locale: "en-CA", menu });
  const reviewMs = Date.now() - reviewStart;
  assert.equal(review.rows.length, 500);
  assert.ok(reviewMs < 10_000, `Review took ${reviewMs} ms`);

  const xlsxStart = Date.now();
  const workbook = await parseXlsx(
    new TextEncoder().encode("not-a-workbook").buffer,
  );
  assert.equal(workbook.ok, false);
  assert.ok(Date.now() - xlsxStart < 10_000);
});
