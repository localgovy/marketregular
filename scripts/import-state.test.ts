import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { columnPicture, inferMarketPurpose, inferPriceLocale } from "../src/lib/imports/present.ts";
import { suggestRange } from "../src/lib/imports/regions.ts";
import { emptyDesk, reviewDesk, selectedPriceItems, withGrid, withLocale, withMoneyUnit } from "../src/lib/imports/state.ts";
import { cedarGrid, cedarMarket, honeyGrid, honeyVendor, HONEY_SMALL_ID } from "./fixtures/imports.ts";

test("Cedar requires confirmation and Honey stays two unselected prices", () => {
  const market = reviewDesk({ ...withGrid(emptyDesk(cedarMarket()), cedarGrid), purpose: "applications" });
  const cedar = market.rows.find((row) => row.stall === "007");
  assert.equal(cedar?.state, "review");
  assert.equal(cedar?.selectedRecordId, null);
  assert.equal(market.rows.some((row) => row.state === "excluded"), true);

  const vendor = withGrid(emptyDesk(honeyVendor()), honeyGrid);
  vendor.locale = "en-CA";
  vendor.selections = { 1: HONEY_SMALL_ID };
  const review = reviewDesk(vendor);
  assert.equal(review.rows[0]?.priceCents, 750);
  assert.equal(review.rows[0]?.state, "ready");
  assert.equal(review.rows[1]?.priceCents, 1200);
  assert.equal(review.rows[1]?.selectedRecordId, null);
});

test("an ordinary food name stays eligible for a price change without reading private columns", () => {
  const vendor = honeyVendor();
  const item = { ...vendor.menu[0]!, name: "Gluten-free brownie" };
  const desk = {
    ...withGrid(emptyDesk({ ...vendor, menu: [item] }), [
      ["Product name", "Retail price CAD", "Contact email", "Stock"],
      ["Gluten-free brownie", "$7.50", "owner@example.invalid", "12"],
    ]),
    locale: "en-CA" as const,
  };
  const preview = reviewDesk(desk);
  assert.equal(preview.rows[0]?.suggestedRecordId, item.id);
  assert.doesNotMatch(JSON.stringify(preview), /owner@example\.invalid/);
  assert.deepEqual(selectedPriceItems(desk), []);
  assert.deepEqual(selectedPriceItems({ ...desk, selections: { 1: item.id } }), [
    { id: item.id, revision: item.revision, priceCents: 750, confirmExtreme: false },
  ]);
});

test("a plain weekly list is who is coming, and a decision column is an application", () => {
  const weekly = [
    ["Business name", "Confirmed weekdays"],
    ["Cedar Orchard", "Saturday"],
  ];
  const weeklyRange = suggestRange(weekly);
  assert.equal(weeklyRange.ok, true);
  if (!weeklyRange.ok) return;
  assert.equal(inferMarketPurpose(weekly, weeklyRange.range), "confirmed-roster");

  const cedarRange = suggestRange(cedarGrid);
  assert.equal(cedarRange.ok, true);
  if (!cedarRange.ok) return;
  assert.equal(inferMarketPurpose(cedarGrid, cedarRange.range), "applications");

  const paid = [
    ["Business name", "Paid"],
    ["Cedar Orchard", "Yes"],
  ];
  const paidRange = suggestRange(paid);
  assert.equal(paidRange.ok, true);
  if (!paidRange.ok) return;
  assert.equal(inferMarketPurpose(paid, paidRange.range), "ask");
});

test("choosing one price leaves the other price column available", () => {
  const grid = [
    ["Product name", "Retail price CAD", "Market retail CAD"],
    ["Honey 250 g", "$7.50", "$8.00"],
  ];
  const range = { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 };
  assert.equal(columnPicture("menu", grid, range).conflicts.length, 1);
  const chosen = columnPicture("menu", grid, range, { skip: [2], fields: [{ index: 1, field: "retail" }] });
  assert.equal(chosen.retailIndex, 1);
  assert.deepEqual(chosen.unused.map((column) => column.label), ["Market retail CAD"]);
});

test("dollar prices read as English and comma prices read as French", () => {
  const english = [["Retail price CAD"], ["$7.50"], ["$12.00"]];
  assert.equal(
    inferPriceLocale(english, { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 0 }, 0),
    "en-CA",
  );
  const french = [["Prix de vente"], ["7,50 $"]];
  assert.equal(
    inferPriceLocale(french, { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 0 }, 0),
    "fr-CA",
  );
  const plain = [["Retail price CAD"], ["12"]];
  assert.equal(
    inferPriceLocale(plain, { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 0 }, 0),
    null,
  );
});

test("changing locale or money unit clears chosen prices", () => {
  const vendor = withGrid(emptyDesk(honeyVendor()), honeyGrid);
  vendor.locale = "en-CA";
  vendor.selections = { 1: HONEY_SMALL_ID };
  vendor.confirmedRows = [1];
  const nextLocale = withLocale(vendor, "fr-CA");
  assert.equal(nextLocale.locale, "fr-CA");
  assert.deepEqual(nextLocale.selections, {});
  assert.deepEqual(nextLocale.confirmedRows, []);

  const centsDesk = withGrid(emptyDesk(honeyVendor()), [
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "750"],
  ]);
  centsDesk.locale = "en-CA";
  centsDesk.moneyUnit = "dollars";
  centsDesk.selections = { 1: HONEY_SMALL_ID };
  centsDesk.confirmedRows = [1];
  const nextUnit = withMoneyUnit(centsDesk, "cents");
  assert.equal(nextUnit.moneyUnit, "cents");
  assert.deepEqual(nextUnit.selections, {});
  assert.deepEqual(nextUnit.confirmedRows, []);
});

test("selected prices come from the same review result", () => {
  const vendor = withGrid(emptyDesk(honeyVendor()), honeyGrid);
  vendor.locale = "en-CA";
  vendor.selections = { 1: HONEY_SMALL_ID };
  const review = reviewDesk(vendor);
  assert.deepEqual(selectedPriceItems(vendor, review), selectedPriceItems(vendor));
  const deskSource = readFileSync(new URL("../src/components/imports/import-desk.tsx", import.meta.url), "utf8");
  assert.match(deskSource, /selectedPriceItems\(desk, review \?\? undefined\)/);
  assert.equal(deskSource.includes("selectedPriceItems(desk)"), false);
});
