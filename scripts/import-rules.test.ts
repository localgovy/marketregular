import assert from "node:assert/strict";
import { test } from "node:test";
import { cad, classify, classifyColumns, parseRecurringDays, rosterEligibility, statusPresence } from "../src/lib/imports/classify.ts";
import { priceRequestBody, sensitiveCell } from "../src/lib/imports/privacy.ts";
import { presentGrid, suggestRange } from "../src/lib/imports/regions.ts";
import { cedarGrid } from "./fixtures/imports.ts";

test("Canadian cents are parsed as integers", () => {
  assert.equal(cad("0.29", "en-CA"), 29);
  assert.equal(cad("8.1", "en-CA"), 810);
  assert.equal(cad("7,5", "fr-CA"), 750);
  assert.equal(cad("$8,00", "fr-CA"), 800);
  assert.equal(cad("8,00 $", "fr-CA"), 800);
  assert.equal(cad("10000", "en-CA"), 1_000_000);
  assert.equal(cad("10000.00", "en-CA"), 1_000_000);
  assert.equal(cad("$0.00", "en-CA"), null);
  assert.equal(cad("1.2.3", "en-CA"), null);
});

test("a status-like header is not treated as absent", () => {
  assert.equal(statusPresence(["Business name", "Vendor status"]), "unresolved");
  assert.equal(statusPresence(["Business name", "Application status"]), "resolved");
  assert.equal(statusPresence(["Business name", "Application status"], [1]), "unresolved");
  assert.equal(statusPresence(["Business name", "Booth"]), "absent");
  assert.equal(statusPresence(["Status", "Decision"]), "unresolved");
});

test("skipping a status column cannot make the block status-free", () => {
  const headers = ["Business name", "Application status", "Confirmed weekdays"];
  const classified = classifyColumns("roster", headers, { skip: [1] });
  assert.equal(classified[1]?.action, "skip");
  assert.equal(statusPresence(headers, [1]), "unresolved");
});

test("French refusals stay excluded and unknown decisions stay unresolved", () => {
  assert.equal(rosterEligibility({ origin: "applications", status: "Refusé", confirmedWeekly: true }), "exclude");
  assert.equal(rosterEligibility({ origin: "applications", status: "rejeté", confirmedWeekly: true }), "exclude");
  assert.equal(rosterEligibility({ origin: "applications", status: "liste d'attente", confirmedWeekly: true }), "exclude");
  assert.equal(rosterEligibility({ origin: "applications", status: "Annulé", confirmedWeekly: true }), "resolve-status");
});

test("a title row does not become the header, and two blocks abstain", () => {
  const suggested = suggestRange(cedarGrid);
  assert.equal(suggested.ok, true);
  if (!suggested.ok) return;
  assert.equal(suggested.range.headerRow, 1);
  assert.deepEqual(suggestRange([
    ["Business name", "Booth"],
    ["Cedar", "007"],
    [],
    [],
    ["Product name", "Notes"],
    ["Honey", "A jar"],
  ]), { ok: false, abstain: "This sheet mixes more than one block." });
  assert.equal(suggestRange([["Just a title"], ["007", "Saturday"]]).ok, false);
});

test("grouped Canadian amounts parse, and a bare thousands group does not", () => {
  assert.equal(cad("$1,250.00", "en-CA"), 125_000);
  assert.equal(cad("1,250.00", "en-CA"), 125_000);
  assert.equal(cad("CAD 7.50", "en-CA"), 750);
  assert.equal(cad("CA$7.50", "en-CA"), 750);
  assert.equal(cad("7.50 CAD", "en-CA"), 750);
  assert.equal(cad("1 250,00 $", "fr-CA"), 125_000);
  assert.equal(cad("1\u202f250,00 $", "fr-CA"), 125_000);
  assert.equal(cad("1,099", "en-CA"), null);
  assert.equal(cad("$8/lb", "en-CA"), null);
  assert.equal(cad("750", "en-CA"), 75_000);
});

test("a weekday with hours stays weekly, and a date or alternating week does not", () => {
  assert.deepEqual(parseRecurringDays("Saturday 8-2"), [6]);
  assert.deepEqual(parseRecurringDays("Sat 8:00-14:00"), [6]);
  assert.deepEqual(parseRecurringDays("Samedi 8 h"), [6]);
  assert.deepEqual(parseRecurringDays("Saturday only"), [6]);
  assert.deepEqual(parseRecurringDays("Saturdays"), [6]);
  assert.deepEqual(parseRecurringDays("Monday to Friday"), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseRecurringDays("Du lundi au vendredi"), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseRecurringDays("Weekends"), [0, 6]);
  assert.equal(parseRecurringDays("2026-07-04"), "one-off");
  assert.equal(parseRecurringDays("Every other Saturday"), "unresolved");
  assert.equal(parseRecurringDays("MWF"), "unresolved");
});

test("payment status does not hide a decision, and feminine approvals count", () => {
  assert.equal(statusPresence(["Business name", "Application status", "Payment status"]), "resolved");
  assert.equal(statusPresence(["Business name", "Application status"], [1]), "unresolved");
  assert.equal(statusPresence(["Business name", "Payment status"]), "unresolved");
  assert.equal(rosterEligibility({ origin: "applications", status: "Acceptée", confirmedWeekly: true }), "review-match");
  assert.equal(rosterEligibility({ origin: "applications", status: "Confirmé", confirmedWeekly: true }), "review-match");
  assert.equal(rosterEligibility({ origin: "applications", status: "Waiting list", confirmedWeekly: true }), "exclude");
  assert.equal(rosterEligibility({ origin: "applications", status: "Cancelled", confirmedWeekly: true }), "resolve-status");
});

test("exact confirmed decisions count, but extra words and unresolved status headers do not", () => {
  for (const status of ["Confirmed", " CONFIRMED ", "Confirmé", "Confirmée"]) {
    assert.equal(rosterEligibility({ origin: "applications", status, confirmedWeekly: true }), "review-match", status);
  }
  for (const status of ["Accepted - paid", "Confirmed by phone", "Not confirmed", "Confirmé sous réserve"]) {
    assert.equal(rosterEligibility({ origin: "applications", status, confirmedWeekly: true }), "resolve-status", status);
  }
  const bilingual = ["Business name", "Application status / Statut", "Payment status"];
  assert.equal(classify("roster", bilingual)[1]?.field, "statusFilter");
  assert.equal(statusPresence(bilingual), "resolved");
  assert.equal(statusPresence(bilingual, [1]), "unresolved");
  assert.equal(statusPresence(["Business name", "Application status / Payment status"]), "unresolved");
});

test("privacy label words only affect headers; private value checks still apply to cells", () => {
  for (const name of ["Gluten-free brownie", "Chicken stock", "Alcohol-free cider", "Bank Street Bakery"]) {
    assert.equal(sensitiveCell(name, "item", "Product name"), null, name);
    assert.equal(classifyColumns("menu", [name], { fields: [{ index: 0, field: "item" }] })[0]?.action, "skip", name);
  }
  for (const value of ["owner@example.invalid", "+1 (416) 555-0101", "4111 1111 1111 1111", "Password: example only", "Account number: example only", "SIN: example only"]) {
    assert.equal(sensitiveCell(value, "description", "Item description"), "private-value", value);
  }
  assert.equal(sensitiveCell("123-456-789", "description", "Notes"), "private-value");
  assert.equal(sensitiveCell("000246810", "sourceKey", "SKU"), null);
  assert.equal(sensitiveCell("4000000000006", "sourceKey", "SKU"), null);
  assert.equal(sensitiveCell(`${"a".repeat(200)} honey`, "description", "Item description"), null);
  assert.equal(sensitiveCell("4165550101", "description", "Notes"), "private-value");
  assert.equal(sensitiveCell("4165550101", "item", "Product name"), "private-value");
  assert.equal(sensitiveCell("14165550101", "description", "Notes"), "private-value");
  assert.equal(sensitiveCell("4165550101", "sourceKey", "SKU"), null);
  assert.equal(sensitiveCell("4165550101", "sourceKey", "Item code"), null);
  const started = Date.now();
  assert.equal(sensitiveCell("a".repeat(16_384), "description", "Notes"), null);
  assert.ok(Date.now() - started < 50, "email scan stayed linear on a 16 KB cell");
  assert.equal(classify("menu", ["claimed_by"])[0]?.action, "skip");
  assert.equal(classifyColumns("menu", ["claimed_by"], { fields: [{ index: 0, field: "item" }] })[0]?.action, "skip");
  assert.equal(classify("menu", ["Claimed by"])[0]?.action, "skip");
});

test("specific headers bind, and Price, Name, and private headers do not", () => {
  const shopify = suggestRange([
    ["Title", "Option1 Value", "Variant Price"],
    ["Honey", "250 g", "$7.50"],
  ]);
  assert.equal(shopify.ok, true);
  const columns = classify("menu", ["Title", "Option1 Value", "Variant Price", "Price", "Name"]);
  assert.equal(columns[0]?.field, "item");
  assert.equal(columns[1]?.field, "variantHint");
  assert.equal(columns[1]?.action, "match-only");
  assert.equal(columns[2]?.field, "retail");
  assert.equal(columns[3]?.field, undefined);
  assert.equal(columns[3]?.hint, "retail");
  assert.equal(columns[4]?.field, undefined);
  assert.equal(columns[4]?.hint, "item");
  assert.equal(classify("roster", ["businessName"])[0]?.field, "vendorCandidate");
  assert.equal(classify("roster", ["Business name (required)"])[0]?.field, "vendorCandidate");
  assert.equal(classify("roster", ["Business name / Nom du commerce"])[0]?.field, "vendorCandidate");
  assert.equal(classify("hours", ["Opening time (24h)"])[0]?.field, "opens");
  assert.equal(classify("vendor", ["Web address"])[0]?.field, "website");
  assert.equal(classify("menu", ["Price / Cost"])[0]?.action, "skip");
  assert.equal(classify("menu", ["Description"])[0]?.hint, "description");
  assert.equal(classify("menu", ["Taille"])[0]?.field, "variantHint");
  const plain = classifyColumns("menu", ["Name", "Price"], undefined, {
    grid: [
      ["Name", "Price"],
      ["Honey", "$7.50"],
      ["Jam", "$6.00"],
    ],
    firstRow: 1,
    lastRow: 2,
  });
  assert.equal(plain[0]?.field, "item");
  assert.equal(plain[1]?.field, "retail");
  const twoPrices = classifyColumns("menu", ["Name", "Price", "Unit price"], undefined, {
    grid: [
      ["Name", "Price", "Unit price"],
      ["Honey", "$7.50", "$7.50"],
    ],
    firstRow: 1,
    lastRow: 1,
  });
  assert.equal(twoPrices[1]?.field, undefined);
  assert.equal(twoPrices[2]?.field, undefined);
  assert.equal(classify("menu", ["Description"])[0]?.field, undefined);
  const cost = `c${"\u043e"}st`;
  assert.equal(classify("menu", [cost])[0]?.action, "skip");
  assert.equal(classifyColumns("menu", [cost], { fields: [{ index: 0, field: "retail" }] })[0]?.action, "skip");
  assert.equal(classifyColumns("menu", ["Email"], { fields: [{ index: 0, field: "item" }] })[0]?.action, "skip");
  assert.equal(classifyColumns("menu", ["Tasting notes"], { fields: [{ index: 0, field: "description" }] })[0]?.field, "description");
  assert.equal(classifyColumns("menu", [""], { fields: [{ index: 0, field: "item" }] })[0]?.field, "item");
});

test("repeated titles stay one block, gaps and label lists do not guess", () => {
  const cut = suggestRange([
    ["Business name", "Booth"],
    ["Cedar", "A1"],
    [],
    [],
    ["Lake", "B2"],
  ]);
  assert.equal(cut.ok, true);
  if (!cut.ok) return;
  assert.equal(cut.range.lastRow, 1);
  assert.match(cut.warnings.join(" "), /Rows below row 2 were left out/);

  const repeated = suggestRange([
    ["Business name", "Booth"],
    ["Cedar", "A1"],
    ["Business name", "Booth"],
    ["Lake", "B2"],
  ]);
  assert.equal(repeated.ok, true);
  if (!repeated.ok) return;
  assert.equal(repeated.range.lastRow, 3);

  const side = suggestRange([
    ["Business name", "Booth", "", "Product name", "Retail price CAD"],
    ["Cedar", "A1", "", "Honey", "$7.50"],
  ]);
  assert.deepEqual(side, { ok: false, abstain: "This sheet has two blocks side by side." });

  const transposed = presentGrid([
    ["Market name", "East Market"],
    ["Public bio", "A weekly market"],
    ["Website", "https://east.example"],
  ]);
  assert.equal(transposed.suggestion.ok, true);
  assert.deepEqual(transposed.grid[0], ["Market name", "Public bio", "Website"]);
  assert.equal(transposed.grid[1]?.[0], "East Market");

  const labeled = presentGrid([
    ["Market name", "East Market"],
    ["About", "A weekly market"],
    ["Website", "https://east.example"],
  ]);
  assert.equal(labeled.suggestion.ok, false);
  if (labeled.suggestion.ok) return;
  assert.match(labeled.suggestion.abstain, /label beside each value/);
});

test("a price request carries ids, revisions, and cents only", () => {
  const body = priceRequestBody({
    vendorId: "CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCC1",
    requestKey: "request-key-123456",
    items: [
      {
        id: "DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDD13",
        revision: "a".repeat(32),
        priceCents: 1200,
        confirmExtreme: false,
      },
      {
        id: "DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDD12",
        revision: "b".repeat(32),
        priceCents: 750,
        confirmExtreme: false,
      },
    ],
  });
  assert.deepEqual(Object.keys(body).sort(), ["items", "requestKey", "vendorId"]);
  assert.equal(body.items[0]?.id.endsWith("dd12"), true);
  assert.equal(JSON.stringify(body).includes("Honey"), false);
  assert.equal(JSON.stringify(body).includes("@"), false);
  assert.throws(() => priceRequestBody({ ...body, items: body.items.map((item) => ({ ...item, name: "Honey" }) as never) }));
});
