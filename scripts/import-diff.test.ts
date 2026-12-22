import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { suggestRange } from "../src/lib/imports/regions.ts";
import { emptyDesk, reviewDesk, selectedPriceItems, suggestedPriceBatch, withGrid } from "../src/lib/imports/state.ts";
import {
  bilingualNegativeGrid,
  cedarGrid,
  cedarMarket,
  duplicatePriceGrid,
  honeyGrid,
  honeyVendor,
  misleadingPriceGrid,
  oneOffGrid,
  vendorStatusGrid,
  HONEY_LARGE_ID,
  HONEY_SMALL_ID,
} from "./fixtures/imports.ts";

function ranged(grid: string[][]) {
  const suggested = suggestRange(grid);
  assert.equal(suggested.ok, true);
  if (!suggested.ok) throw new Error(suggested.abstain);
  return suggested.range;
}

test("Cedar stays unselected and Lake Bakery is excluded", () => {
  const review = reviewGrid({
    purpose: "applications",
    grid: cedarGrid,
    range: ranged(cedarGrid),
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  const cedar = review.rows.find((row) => row.fields.some((field) => field.display === "Cedar Orchard"));
  const lake = review.rows.find((row) => row.fields.some((field) => field.display === "Lake Bakery"));
  assert.ok(cedar);
  assert.equal(cedar.state, "review");
  assert.equal(cedar.selectedRecordId, null);
  assert.equal(cedar.fields.find((field) => field.field === "stall")?.display, "007");
  assert.match(cedar.reason, /Already on this market/);
  assert.equal(lake?.state, "excluded");
  assert.equal(JSON.stringify(review).includes("orchard@example.com"), false);
});

test("Honey sizes stay distinct and unselected at 750 and 1200 cents", () => {
  const review = reviewGrid({
    purpose: "menu",
    grid: honeyGrid,
    range: ranged(honeyGrid),
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(review.rows.length, 2);
  assert.deepEqual(
    review.rows.map((row) => [row.sourceKey, row.size, row.priceCents, row.selectedRecordId]),
    [
      ["0012", "250 g", 750, null],
      ["0013", "500 g", 1200, null],
    ],
  );
  assert.deepEqual(review.rows.map((row) => row.suggestedRecordId), [HONEY_SMALL_ID, HONEY_LARGE_ID]);
});

test("choosing an existing Honey item can make only that price ready", () => {
  const desk = withGrid(emptyDesk(honeyVendor()), honeyGrid);
  desk.locale = "en-CA";
  desk.selections = { 1: HONEY_SMALL_ID };
  const review = reviewDesk(desk);
  assert.equal(review.rows[0]?.state, "ready");
  assert.equal(review.rows[0]?.currentCents, 700);
  assert.equal(review.rows[1]?.state, "review");
  assert.deepEqual(selectedPriceItems(desk), [
    { id: HONEY_SMALL_ID, revision: honeyVendor().menu[0]!.revision, priceCents: 750, confirmExtreme: false },
  ]);
});

test("a market preview never produces a price request", () => {
  const rows = Array.from({ length: 57 }, (_, index) => [`Vendor ${index}`, `${index}`, "Saturday", "Approved"]);
  const grid = [["Business name", "Booth", "Confirmed weekdays", "Application status"], ...rows];
  const desk = withGrid(emptyDesk(cedarMarket()), grid);
  assert.equal(selectedPriceItems(desk).length, 0);
});

test("misleading, duplicate, one-off, and unresolved status rows are not prices or admissions", () => {
  const misleading = reviewGrid({
    purpose: "menu",
    grid: misleadingPriceGrid,
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(misleading.rows[0]?.priceCents, 750);
  assert.equal(misleading.rows[0]?.itemName, null);
  assert.notEqual(misleading.rows[0]?.state, "ready");

  const duplicate = reviewGrid({
    purpose: "menu",
    grid: duplicatePriceGrid,
    range: ranged(duplicatePriceGrid),
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(duplicate.rows[0]?.priceCents, null);
  assert.equal(duplicate.rows[0]?.state, "held");

  const dated = reviewGrid({
    purpose: "confirmed-roster",
    grid: oneOffGrid,
    range: ranged(oneOffGrid),
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(dated.rows[0]?.state, "held");
  assert.match(dated.rows[0]?.reason ?? "", /single date/);

  const unresolved = reviewGrid({
    purpose: "confirmed-roster",
    grid: vendorStatusGrid,
    range: ranged(vendorStatusGrid),
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(unresolved.rows[0]?.state, "held");
  assert.notEqual(unresolved.rows[0]?.state, "ready");

  const refused = reviewGrid({
    purpose: "applications",
    grid: bilingualNegativeGrid,
    range: ranged(bilingualNegativeGrid),
    locale: "fr-CA",
    openDays: [6],
    roster: [],
  });
  assert.equal(refused.rows[0]?.state, "excluded");
});

test("a split thousands price is held, and a grouped price is read in full", () => {
  const split = parsePrice([
    ["Product name", "Retail price CAD"],
    ["Honey", "$1", "250.00"],
  ]);
  assert.equal(split.rows[0]?.priceCents, null);
  assert.equal(split.rows[0]?.state, "held");
  assert.match(split.rows[0]?.reason ?? "", /line up/);

  const grouped = parsePrice([
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "$1,250.00"],
  ]);
  assert.equal(grouped.rows[0]?.priceCents, 125_000);
  assert.notEqual(grouped.rows[0]?.state, "held");

  const whole = parsePrice([
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "750"],
  ]);
  assert.equal(whole.rows[0]?.priceCents, null);
  assert.equal(whole.rows[0]?.state, "review");
  assert.match(whole.warnings.join(" "), /no cents written/);
});

test("bare, mixed, and French grouped amounts stay unread until the unit is chosen", () => {
  const bare = parsePrice([
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "50"],
  ]);
  assert.equal(bare.amountUnitRequired, true);
  assert.equal(bare.rows[0]?.priceCents, null);
  assert.equal(bare.rows[0]?.state, "review");

  const mixed = parsePrice([
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "7.50"],
    ["Honey 500 g", "750"],
  ]);
  assert.equal(mixed.amountUnitRequired, true);
  assert.equal(mixed.rows.every((row) => row.priceCents == null && row.state !== "ready"), true);

  const french = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey 250 g", "1 099"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "fr-CA",
    menu: honeyVendor().menu,
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(french.amountUnitRequired, true);
  assert.equal(french.rows[0]?.priceCents, null);
  assert.equal(french.rows[0]?.state, "review");

  const dollars = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey 250 g", "50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    moneyUnit: "dollars",
    menu: honeyVendor().menu,
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(dollars.rows[0]?.priceCents, 5_000);
  assert.equal(dollars.rows[0]?.state, "ready");

  const cents = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey 250 g", "1 099"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "fr-CA",
    moneyUnit: "cents",
    menu: honeyVendor().menu,
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(cents.rows[0]?.priceCents, 1_099);
});

test("French acceptance is reviewed, and a paid column is named", () => {
  const accepted = reviewGrid({
    purpose: "applications",
    grid: [
      ["Nom du commerce", "Statut", "Jours confirmés"],
      ["Boulangerie du lac", "Acceptée", "Samedi"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    locale: null,
    openDays: [6],
    roster: [],
  });
  assert.equal(accepted.rows[0]?.state, "review");

  const paid = reviewGrid({
    purpose: "confirmed-roster",
    grid: [
      ["Business name", "Booth", "Confirmed weekdays", "Paid"],
      ["Cedar Orchard", "A1", "Saturday", "Yes"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 3 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(paid.rows[0]?.state, "held");
  assert.match(paid.rows[0]?.reason ?? "", /Paid/);

  const missing = reviewGrid({
    purpose: "applications",
    grid: [
      ["Business name", "Confirmed weekdays"],
      ["Cedar Orchard", "Saturday"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(missing.rows[0]?.state, "held");
  assert.match(missing.rows[0]?.reason ?? "", /decision column is missing/);
});

test("an empty duplicate is ignored and a filled duplicate still collides", () => {
  const headers = ["Business name", "Nom du commerce", "Booth", "Confirmed weekdays", "Application status"];
  const empty = reviewGrid({
    purpose: "applications",
    grid: [headers, ["Cedar Orchard", "", "A1", "Saturday", "Approved"]],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 4 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(empty.warnings.some((warning) => /same field/.test(warning)), false);
  assert.equal(empty.rows[0]?.fields.find((field) => field.field === "vendorCandidate")?.display, "Cedar Orchard");

  const filled = reviewGrid({
    purpose: "applications",
    grid: [headers, ["Cedar Orchard", "Verger Cedar", "A1", "Saturday", "Approved"]],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 4 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.match(filled.warnings.join(" "), /Business name and Nom du commerce/);
  assert.equal(filled.rows[0]?.fields.some((field) => field.field === "vendorCandidate"), false);
});

test("a barcode and a description link do not drop the price", () => {
  const review = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Item description", "SKU", "Retail price CAD"],
      ["Honey 250 g", "See https://shop.example/honey", "0123456789012", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 3 },
    locale: "en-CA",
    menu: honeyVendor().menu,
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(review.rows[0]?.state, "ready");
  assert.equal(review.rows[0]?.priceCents, 750);
  assert.equal(review.rows[0]?.suggestedRecordId, null);
});

test("private menu rows expose only their coordinate and exclusion, even if selected", () => {
  const grid = [
    ["Product name", "Size", "SKU", "Retail price CAD"],
    ["example@example.invalid", "250 g", "0012", "$7.50"],
    ["Honey 250 g", "(416) 555-0101", "0012", "$7.50"],
    ["Honey 250 g", "250 g", "Password: example only", "$7.50"],
    ["Honey 250 g", "250 g", "0012", "4111 1111 1111 1111"],
  ];
  const desk = {
    ...withGrid(emptyDesk(honeyVendor()), grid),
    locale: "en-CA" as const,
    selections: { 1: HONEY_SMALL_ID, 2: HONEY_SMALL_ID, 3: HONEY_SMALL_ID, 4: HONEY_SMALL_ID },
  };
  const review = reviewDesk(desk);
  assert.equal(review.counts.excluded, 4);
  assert.deepEqual(review.rows.map(({ coordinate }) => coordinate), ["A2", "A3", "A4", "A5"]);
  for (const { sourceRow, coordinate, ...details } of review.rows) {
    assert.equal(coordinate, `A${sourceRow + 1}`);
    assert.deepEqual(details, {
      state: "excluded",
      reason: "A private cell was left out.",
      fields: [],
      itemName: null,
      size: null,
      sourceKey: null,
      priceCents: null,
      currentCents: null,
      weekdays: null,
      stall: null,
      suggestedRecordId: null,
      selectedRecordId: null,
      publicEffect: "",
      includeInBatch: false,
      needsPriceConfirm: false,
      looseMatch: false,
      matchReason: "",
      priceSource: "",
      needsFormulaConfirm: false,
    });
  }
  assert.deepEqual(selectedPriceItems(desk), []);
});

test("private roster rows have no derived stall, weekdays, or match", () => {
  const grid = [
    ["Business name", "Booth", "Saturday", "Application status"],
    ["Cedar Orchard", "(416) 555-0101", "yes", "Confirmed"],
    ["Cedar Orchard", "007", "example@example.invalid", "Approved"],
  ];
  const review = reviewGrid({
    purpose: "applications",
    grid,
    range: ranged(grid),
    locale: null,
    roster: cedarMarket().roster,
  });
  assert.equal(review.counts.excluded, 2);
  for (const row of review.rows) {
    assert.deepEqual(row.fields, []);
    assert.equal(row.weekdays, null);
    assert.equal(row.stall, null);
    assert.equal(row.suggestedRecordId, null);
  }
  assert.doesNotMatch(JSON.stringify(review), /555-0101|example\.invalid|Cedar Orchard|007/);
});

test("sizes, stalls, headings, and weekday columns stay specific", () => {
  const sized = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Size", "Retail price CAD"],
      ["Honey", "250g", "$7.50"],
      ["Honey 250 g", "250 g", "$8.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 2 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.deepEqual(sized.rows.map((row) => row.suggestedRecordId), [HONEY_SMALL_ID, HONEY_SMALL_ID]);

  const ambiguous = reviewGrid({
    purpose: "applications",
    grid: [
      ["Business name", "Booth", "Application status"],
      ["Cedar Orchard Inc.", "", "Approved"],
      ["Cedar Orchard Inc.", "A1", "Approved"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 2 },
    locale: null,
    openDays: [6],
    roster: [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", name: "Cedar Orchard", stall: "A1", days: [6] },
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", name: "Cedar Orchard", stall: "B2", days: [6] },
    ],
  });
  assert.equal(ambiguous.rows[0]?.suggestedRecordId, null);
  assert.equal(ambiguous.rows[1]?.suggestedRecordId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");

  const headed = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Vegetables", ""],
      ["Tomato", "$4.00"],
      ["Total Health", "$5.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 3, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(headed.rows[0]?.state, "held");
  assert.match(headed.rows[0]?.reason ?? "", /heading/);
  assert.equal(headed.rows[0]?.itemName, null);
  assert.equal(headed.rows[2]?.itemName, "Total Health");

  const days = reviewGrid({
    purpose: "applications",
    grid: [
      ["Business name", "Saturday", "Sunday", "Application status"],
      ["Cedar Orchard", "x", "", "Approved"],
      ["Lake Bakery", "maybe", "", "Approved"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 3 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.deepEqual(days.rows[0]?.weekdays, [6]);
  assert.equal(days.rows[1]?.weekdays, null);

  const desk = withGrid(emptyDesk(cedarMarket()), [
    ["Business name", "Booth"],
    ["Cedar Orchard", "A1"],
    [],
    [],
    ["Lake Bakery", "B2"],
  ]);
  const review = reviewDesk({ ...desk, purpose: "applications" });
  assert.match(review.warnings.join(" "), /Rows below row 2 were left out/);
  assert.equal(review.rows.length, 1);
});

test("whole-number prices, large swings, and loose names are not a bulk update", () => {
  const whole = withGrid(emptyDesk(honeyVendor()), [
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "750"],
  ]);
  whole.locale = "en-CA";
  whole.selections = { 1: HONEY_SMALL_ID };
  assert.notEqual(reviewDesk(whole).rows[0]?.state, "ready");
  whole.moneyUnit = "dollars";
  assert.equal(reviewDesk(whole).rows[0]?.priceCents, 75_000);
  assert.equal(reviewDesk(whole).rows[0]?.needsPriceConfirm, true);
  whole.confirmedRows = [1];
  assert.equal(reviewDesk(whole).rows[0]?.state, "ready");
  assert.equal(selectedPriceItems(whole)[0]?.confirmExtreme, true);

  whole.moneyUnit = "cents";
  whole.confirmedRows = [];
  const cents = reviewDesk(whole);
  assert.equal(cents.rows[0]?.priceCents, 750);
  assert.equal(cents.rows[0]?.state, "ready");

  const loose = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["The Honey Co", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honeyVendor().menu[0]!, name: "Honey" }],
  });
  assert.equal(loose.rows[0]?.suggestedRecordId, null);
  assert.equal(loose.rows[0]?.looseMatch, false);

  const andName = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey and Jam", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honeyVendor().menu[0]!, name: "Honey Jam" }],
  });
  assert.equal(andName.rows[0]?.looseMatch, true);
  assert.equal(andName.rows[0]?.includeInBatch, false);
  assert.equal(Object.keys(suggestedPriceBatch(andName.rows)).length, 0);

  const amp = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey & Jam", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honeyVendor().menu[0]!, name: "Honey and Jam" }],
  });
  assert.equal(amp.rows[0]?.suggestedRecordId, honeyVendor().menu[0]!.id);
  assert.equal(amp.rows[0]?.looseMatch, true);
  assert.equal(amp.rows[0]?.includeInBatch, false);

  const unmatched = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Wildflower jar", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(unmatched.rows[0]?.suggestedRecordId, null);
  assert.match(unmatched.rows[0]?.reason ?? "", /not on the menu/);
  const picked = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Wildflower jar", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(picked.rows[0]?.selectedRecordId, HONEY_SMALL_ID);
  assert.equal(picked.rows[0]?.includeInBatch, false);
  assert.equal(picked.rows[0]?.state, "ready");

  const nine = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Notes", "Retail price CAD"],
      ["Honey 250 g", "123-456-789", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    locale: "en-CA",
    menu: honeyVendor().menu,
    overrides: { fields: [{ index: 1, field: "description" }] },
    selections: new Map([[1, HONEY_SMALL_ID]]),
  });
  assert.equal(nine.rows[0]?.state, "excluded");
});

function parsePrice(grid: string[][]) {
  return reviewGrid({
    purpose: "menu",
    grid,
    range: { headerRow: 0, firstRow: 1, lastRow: grid.length - 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
}

test("a lookalike status header does not become a final roster", () => {
  const review = reviewGrid({
    purpose: "confirmed-roster",
    grid: [
      ["Business name", "St\u0430tus", "Confirmed weekdays"],
      ["Cedar Orchard", "Rejected", "Saturday"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(review.rows[0]?.state, "held");
  assert.doesNotMatch(review.rows[0]?.reason ?? "", /Already on this market/);
});

test("non-Latin names stay distinct, and a Shopify size does not pick the wrong jar", () => {
  const pork = {
    ...honeyVendor().menu[0]!,
    id: HONEY_SMALL_ID,
    name: "Dumplings (豬肉)",
    priceCents: 1200,
  };
  const beef = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Dumplings (牛肉)", "15.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [pork],
  });
  assert.equal(beef.rows[0]?.suggestedRecordId, null);
  assert.notEqual(beef.rows[0]?.state, "ready");

  const sized = reviewGrid({
    purpose: "menu",
    grid: [
      ["Title", "Option1 Value", "Variant Price"],
      ["Honey", "250 g", "$7.00"],
      ["Honey", "Default Title", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 2 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(sized.rows[0]?.suggestedRecordId, HONEY_SMALL_ID);
  assert.equal(sized.rows[1]?.suggestedRecordId, null);

  const honey = { ...honeyVendor().menu[0]!, name: "Honey", priceCents: 1200 };
  const clash = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey", "$6.00"],
      ["Honey", "$130.00"],
      ["Honey 500 g", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 3, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [honey, honeyVendor().menu[1]!],
  });
  assert.equal(Object.keys(suggestedPriceBatch(clash.rows)).includes("1"), false);
});

test("sheet variants suggest the named item and do not borrow a neighbour", () => {
  const salt = { ...honeyVendor().menu[0]!, id: HONEY_SMALL_ID, name: "Salt", priceCents: 400 };
  const saltCo = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Salt Co", "$4.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [salt],
  });
  assert.equal(saltCo.rows[0]?.suggestedRecordId, null);

  const flavour = { ...honeyVendor().menu[0]!, id: HONEY_SMALL_ID, name: "Honey Wildflower", priceCents: 900 };
  const jar = { ...honeyVendor().menu[1]!, id: HONEY_LARGE_ID, name: "Honey 250 g", priceCents: 700 };
  const shopify = reviewGrid({
    purpose: "menu",
    grid: [
      ["Title", "Option1 Name", "Option1 Value", "Option2 Name", "Option2 Value", "Variant Price"],
      ["Honey", "Flavour", "Wildflower", "Size", "250 g", "$7.50"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 5 },
    locale: "en-CA",
    menu: [flavour, jar],
  });
  assert.equal(shopify.rows[0]?.suggestedRecordId, null);
  assert.equal(shopify.rows[0]?.includeInBatch, false);
  assert.match(shopify.rows[0]?.reason ?? "", /flavour or variant/i);
  assert.equal(shopify.rows[0]?.size, "250 g");

  const continued = reviewGrid({
    purpose: "menu",
    grid: [
      ["Handle", "Title", "Option1 Value", "Variant Price"],
      ["honey", "Honey", "250 g", "$7.50"],
      ["honey", "", "500 g", "$12.00"],
      ["jam", "", "250 g", "$6.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 3, firstColumn: 0, lastColumn: 3 },
    locale: "en-CA",
    menu: [
      { ...honeyVendor().menu[0]!, name: "Honey 250 g" },
      { ...honeyVendor().menu[1]!, name: "Honey 500 g" },
    ],
  });
  assert.equal(continued.rows[0]?.suggestedRecordId, HONEY_SMALL_ID);
  assert.equal(continued.rows[1]?.suggestedRecordId, HONEY_LARGE_ID);
  assert.equal(continued.rows[1]?.itemName, "Honey");
  assert.equal(continued.rows[2]?.itemName, null);

  const kilo = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Size", "Retail price CAD"],
      ["Honey", "1 kg", "$18.00"],
      ["Honey", "0.5 kg", "$10.00"],
      ["Honey", "250 grams", "$7.50"],
      ["Cider", "1 L", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 4, firstColumn: 0, lastColumn: 2 },
    locale: "en-CA",
    menu: [
      { ...honeyVendor().menu[0]!, id: "kilo", name: "Honey 1000 g", priceCents: 1800 },
      { ...honeyVendor().menu[0]!, id: "half", name: "Honey 500 g", priceCents: 1000 },
      { ...honeyVendor().menu[0]!, id: "grams", name: "Honey 250 g", priceCents: 750 },
      { ...honeyVendor().menu[0]!, id: "litre", name: "Cider 1000 ml", priceCents: 1200 },
    ],
  });
  assert.deepEqual(kilo.rows.map((row) => row.suggestedRecordId), ["kilo", "half", "grams", "litre"]);

  const frenchSize = reviewGrid({
    purpose: "menu",
    grid: [
      ["Nom du produit", "Taille", "Prix de vente"],
      ["Miel", "250 g", "7,50 $"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    locale: "fr-CA",
    menu: [{ ...honeyVendor().menu[0]!, name: "Miel 250 g", priceCents: 700 }],
  });
  assert.equal(frenchSize.rows[0]?.suggestedRecordId, HONEY_SMALL_ID);

  const twins = reviewGrid({
    purpose: "confirmed-roster",
    grid: [
      ["Business name", "Booth", "Confirmed weekdays"],
      ["Twin Farm", "7", "Saturday"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    locale: null,
    openDays: [6],
    roster: [
      { id: "twin-a", name: "Twin Farm", stall: "07", days: [6] },
      { id: "twin-b", name: "Twin Farm", stall: "12", days: [6] },
    ],
  });
  assert.equal(twins.rows[0]?.suggestedRecordId, "twin-a");

  const whole = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Wildflower honey", "$8"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honeyVendor().menu[0]!, name: "Wildflower honey", priceCents: 800 }],
  });
  assert.equal(whole.rows[0]?.suggestedRecordId, HONEY_SMALL_ID);
  assert.equal(whole.rows[0]?.priceCents, null);
  assert.match(whole.rows[0]?.reason ?? "", /dollars or cents/);
});

test("a total leaves the later products out and says so", () => {
  const grid = [
    ["Product name", "Retail price CAD"],
    ["Honey 250 g", "$7.50"],
    ["Total", ""],
    ["Jam", "$5.00"],
  ];
  const suggested = suggestRange(grid);
  assert.equal(suggested.ok, true);
  if (!suggested.ok) return;
  assert.equal(suggested.range.lastRow, 1);
  assert.match(suggested.warnings.join(" "), /Rows below row 2 were left out/);
});

test("leading decimal sizes never match the integer size", () => {
  const five = { ...honeyVendor().menu[0]!, id: "five", name: "Honey 5 kg", priceCents: 1800 };
  const half = { ...honeyVendor().menu[0]!, id: "half", name: "Honey 500 g", priceCents: 1000 };
  const fifty = { ...honeyVendor().menu[0]!, id: "fifty", name: "Honey 50 kg", priceCents: 4000 };
  const modelFive = { ...honeyVendor().menu[0]!, id: "model-5", name: "Soap Model 5", priceCents: 900 };

  const againstFive = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey .5 kg", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [five],
  });
  assert.equal(againstFive.rows[0]?.suggestedRecordId, null);
  assert.equal(againstFive.rows[0]?.includeInBatch, false);
  assert.deepEqual(suggestedPriceBatch(againstFive.rows), {});

  const againstHalf = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey .5 kg", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [half],
  });
  assert.equal(againstHalf.rows[0]?.suggestedRecordId, "half");
  assert.match(againstHalf.rows[0]?.matchReason ?? againstHalf.rows[0]?.reason ?? "", /500 g|\.5 kg|0\.5 kg/);

  for (const name of ["Honey ,5 kg", "Honey 0,5 kg", "Honey 0.50 kg", "Honey 500g", "Honey 1/2 kg", "Honey ½ kg"]) {
    const review = reviewGrid({
      purpose: "menu",
      grid: [
        ["Product name", "Retail price CAD"],
        [name, "$12.00"],
      ],
      range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
      locale: "en-CA",
      menu: [half, five],
    });
    assert.equal(review.rows[0]?.suggestedRecordId, "half", name);
    assert.notEqual(review.rows[0]?.suggestedRecordId, "five", name);
  }

  const pointFiveZero = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey .50 kg", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [fifty, half],
  });
  assert.notEqual(pointFiveZero.rows[0]?.suggestedRecordId, "fifty");
  assert.equal(pointFiveZero.rows[0]?.suggestedRecordId, "half");

  const model = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Soap Model .5", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [modelFive],
  });
  assert.equal(model.rows[0]?.suggestedRecordId, null);
  assert.equal(model.rows[0]?.includeInBatch, false);

  const comma = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey ,5 kg", "$12.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [five],
  });
  assert.equal(comma.rows[0]?.suggestedRecordId, null);
});

test("units, pack counts, and dimensions stay distinct", () => {
  const review = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Cider 500 ml", "$9.00"],
      ["Cider 1 L", "$12.00"],
      ["Honey 2 x 250 g", "$12.00"],
      ["Print 8x10", "$20.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 4, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [
      { ...honeyVendor().menu[0]!, id: "g", name: "Cider 500 g", priceCents: 900 },
      { ...honeyVendor().menu[0]!, id: "lb", name: "Cider 1 lb", priceCents: 1200 },
      { ...honeyVendor().menu[0]!, id: "half", name: "Honey 500 g", priceCents: 1000 },
      { ...honeyVendor().menu[0]!, id: "print", name: "Print 8 x 10", priceCents: 2000 },
    ],
  });
  assert.deepEqual(review.rows.map((row) => row.suggestedRecordId), [null, null, null, null]);
});

test("two sheet rows that suggest the same item ask the owner to pick", () => {
  const review = reviewGrid({
    purpose: "menu",
    grid: [
      ["Product name", "Retail price CAD"],
      ["Honey", "$7.50"],
      ["Honey", "$8.00"],
    ],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honeyVendor().menu[0]!, id: "honey", name: "Honey", priceCents: 700 }],
  });
  assert.equal(review.rows[0]?.reason, "Pick one item for this price.");
  assert.equal(review.rows[1]?.reason, "Pick one item for this price.");
  assert.equal(review.rows[0]?.includeInBatch, false);
  assert.equal(review.rows[1]?.includeInBatch, false);
  assert.deepEqual(suggestedPriceBatch(review.rows), {});
});

test("cutting the status column out of the range does not admit the row", () => {
  const range = ranged(cedarGrid);
  const review = reviewGrid({
    purpose: "confirmed-roster",
    grid: cedarGrid,
    range: { ...range, lastColumn: 2 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.ok(review.rows.every((row) => row.state === "held"));
});
