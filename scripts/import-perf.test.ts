import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyDesk, reviewDesk, selectedPriceItems, withGrid } from "../src/lib/imports/state.ts";

function item(id: string, name: string) {
  return { id, name, priceCents: 700, revision: "a".repeat(32), forSale: false, containsAlcohol: false, productCategory: null };
}

function snapshot() {
  return {
    kind: "vendor" as const,
    listingId: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
    listingName: "Jam Co",
    menu: Array.from({ length: 80 }, (_, index) => item(`jam-${index}`, `Jam ${index}`)),
  };
}

function deskFor(rowCount: number, name: (index: number) => string) {
  const grid = [
    ["Item Name", "Retail Price"],
    ...Array.from({ length: rowCount }, (_, index) => [name(index), "$7.50"]),
  ];
  const desk = withGrid(emptyDesk(snapshot()), grid);
  desk.locale = "en-CA";
  return desk;
}

function measure(rowCount: number, name: (index: number) => string) {
  const desk = deskFor(rowCount, name);
  const started = performance.now();
  const review = reviewDesk(desk);
  selectedPriceItems(desk, review);
  return { ms: performance.now() - started, review };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

test("Jam review workload stays correct and reports timings", () => {
  const hundred = Array.from({ length: 5 }, () => measure(100, (index) => `Jam ${index}`));
  const thousand = Array.from({ length: 3 }, () => measure(1000, (index) => `Jam ${index}`));
  const large = Array.from({ length: 3 }, () => measure(9999, (index) => `Jam ${index}`));
  const unmatched = measure(1000, (index) => `Other ${index}`);

  assert.equal(hundred[0]?.review.rows.filter((row) => row.suggestedRecordId).length, 80);
  assert.equal(thousand[0]?.review.rows.filter((row) => row.suggestedRecordId).length, 80);
  assert.equal(large[0]?.review.rows.length, 9999);
  assert.equal(large[0]?.review.rows.filter((row) => row.suggestedRecordId).length, 80);
  assert.equal(unmatched.review.rows.filter((row) => row.suggestedRecordId).length, 0);

  const hundredMs = median(hundred.map((entry) => entry.ms));
  const thousandMs = median(thousand.map((entry) => entry.ms));
  const largeMs = median(large.map((entry) => entry.ms));
  console.log(JSON.stringify({
    hundredMs: Math.round(hundredMs * 100) / 100,
    thousandMs: Math.round(thousandMs * 100) / 100,
    largeMs: Math.round(largeMs * 100) / 100,
    unmatchedMs: Math.round(unmatched.ms * 100) / 100,
    targets: { hundred: 100, thousand: 500, large: 3000 },
  }));

  assert.ok(hundredMs < 100, `100-row review took ${hundredMs} ms`);
  assert.ok(thousandMs < 500, `1,000-row review took ${thousandMs} ms`);
  assert.ok(largeMs < 3000, `9,999-row review took ${largeMs} ms`);
});
