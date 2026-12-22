import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { columnPicture, inferMarketPurpose, inferPriceLocale } from "../src/lib/imports/present.ts";
import { presentGrid, suggestRange } from "../src/lib/imports/regions.ts";
import { abstentionSheets, applicationsSheet, englishMenuSheet, frenchMenuSheet } from "./fixtures/import-accuracy.ts";
import {
  bilingualNegativeGrid,
  cedarMarket,
  duplicatePriceGrid,
  honeyGrid,
  honeyVendor,
  misleadingPriceGrid,
  oneOffGrid,
  vendorStatusGrid,
} from "./fixtures/imports.ts";
import { parseDelimited } from "../src/lib/imports/sources/delimited.ts";
import { MAX_IMPORT_BYTES, MAX_IMPORT_CELL_CHARS, MAX_IMPORT_ROWS } from "../src/lib/imports/sources/limits.ts";
import { readDelimited } from "../src/lib/imports/sources/worker-client.ts";

test("quoted CSV, semicolons, tabs, and a byte order mark stay strings", () => {
  const csv = parseDelimited('\uFEFFItem code,Product name,Size,"Retail price CAD"\n0012,Honey,250 g,"$7.50"\n');
  assert.equal(csv.ok, true);
  if (!csv.ok) return;
  assert.equal(csv.grid[1]?.[0], "0012");
  assert.equal(csv.grid[1]?.[3], "$7.50");
  assert.match(csv.note, /can include hidden or filtered rows/);
  assert.match(csv.note, /Formulas are not calculated/);

  const semicolon = parseDelimited("Nom du produit;Prix de détail CAD\nMiel;7,50 $\n");
  assert.equal(semicolon.ok, true);
  if (!semicolon.ok) return;
  assert.equal(semicolon.grid[1]?.[0], "Miel");

  const tabs = parseDelimited('Item code\tProduct name\n"0013\nextra"\tHoney\n');
  assert.equal(tabs.ok, true);
  if (!tabs.ok) return;
  assert.equal(tabs.grid[1]?.[0], "0013\nextra");
  assert.deepEqual(
    parseDelimited(["Item code,Product name,Size,Retail price CAD", "0012,Honey,250 g,$7.50", "0013,Honey,500 g,$12.00"].join("\n")).ok &&
      parseDelimited(honeyGrid.map((row) => row.join(",")).join("\n")),
    parseDelimited(honeyGrid.map((row) => row.join(",")).join("\n")),
  );
});

test("binary files, broken quotes, and oversized input are rejected whole", () => {
  assert.equal(parseDelimited("a,b\u0000c").ok, false);
  assert.match(parseDelimited('"unterminated,row\n').error ?? "", /quoted/i);
  assert.match(parseDelimited("x".repeat(MAX_IMPORT_BYTES + 1)).error ?? "", /5 MB/);
  assert.match(parseDelimited(`a\n${"y".repeat(MAX_IMPORT_CELL_CHARS + 1)}`).error ?? "", /16 KB/);
  const rows = ["h", ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => "v")].join("\n");
  assert.match(parseDelimited(rows).error ?? "", /10,000/);
});

test("a title line does not decide the delimiter, and a mixed delimiter is refused", () => {
  const tabs = parseDelimited("East Market applications\nBusiness name\tBooth\nCedar\tA1\n");
  assert.equal(tabs.ok, true);
  if (!tabs.ok) return;
  assert.deepEqual(tabs.grid[1], ["Business name", "Booth"]);
  assert.deepEqual(tabs.grid[2], ["Cedar", "A1"]);

  const mixed = parseDelimited("Name,Price\nNom;Prix\n");
  assert.equal(mixed.ok, false);
  if (mixed.ok) return;
  assert.match(mixed.error, /commas and semicolons/i);
});

function csv(grid: string[][]) {
  return grid
    .map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(","))
    .join("\n");
}

function parsed(grid: string[][]) {
  const result = parseDelimited(csv(grid));
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  return result.grid;
}

test("raw paste and CSV keep the held-out roster and price cases", () => {
  const refusedGrid = parsed(bilingualNegativeGrid);
  const refusedRange = suggestRange(refusedGrid);
  assert.equal(refusedRange.ok, true);
  if (!refusedRange.ok) return;
  const refusedReview = reviewGrid({
    purpose: "applications",
    grid: refusedGrid,
    range: refusedRange.range,
    locale: "fr-CA",
    openDays: [6],
    roster: [],
  });
  assert.equal(refusedReview.rows[0]?.state, "excluded");

  const skipped = parsed(vendorStatusGrid);
  const skippedRange = suggestRange(skipped);
  assert.equal(skippedRange.ok, true);
  if (!skippedRange.ok) return;
  const statusReview = reviewGrid({
    purpose: "confirmed-roster",
    grid: skipped,
    range: { ...skippedRange.range, lastColumn: 0 },
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.equal(statusReview.rows[0]?.state, "held");

  const bare = reviewGrid({
    purpose: "menu",
    grid: parsed(misleadingPriceGrid),
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(bare.rows[0]?.priceCents, 750);
  assert.equal(bare.rows[0]?.itemName, null);

  const priceGrid = parsed(duplicatePriceGrid);
  const priceRange = suggestRange(priceGrid);
  assert.equal(priceRange.ok, true);
  if (!priceRange.ok) return;
  const prices = reviewGrid({
    purpose: "menu",
    grid: priceGrid,
    range: priceRange.range,
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.equal(prices.rows[0]?.state, "held");

  const datedRange = suggestRange(parsed(oneOffGrid));
  assert.equal(datedRange.ok, true);
  if (!datedRange.ok) return;
  const dated = reviewGrid({
    purpose: "confirmed-roster",
    grid: parsed(oneOffGrid),
    range: datedRange.range,
    locale: null,
    openDays: [6],
    roster: cedarMarket().roster,
  });
  assert.match(dated.rows[0]?.reason ?? "", /single date/);

  const honey = parsed(honeyGrid);
  const honeyRange = suggestRange(honey);
  assert.equal(honeyRange.ok, true);
  if (!honeyRange.ok) return;
  const sized = reviewGrid({
    purpose: "menu",
    grid: honey,
    range: honeyRange.range,
    locale: "en-CA",
    menu: honeyVendor().menu,
  });
  assert.deepEqual(sized.rows.map((row) => row.priceCents), [750, 1200]);
  assert.equal(sized.rows[0]?.size, "250 g");
  assert.equal(sized.rows[1]?.size, "500 g");
});

test("held-out exports count wrong matches, misses, held rows, and sheet abstentions separately", (t) => {
  const counts = { correctMatches: 0, wrongMatches: 0, missedMatches: 0, unmatchedRows: 0, ambiguousRows: 0, heldRows: 0, excludedRows: 0, abstainedSheets: 0 };
  const differences: string[] = [];
  for (const sheet of [englishMenuSheet, frenchMenuSheet, applicationsSheet, shopifyMenuSheet, plainMenuSheet, frenchPlainMenuSheet]) {
    const parsed = parseDelimited(sheet.raw);
    if (!parsed.ok) assert.fail(`${sheet.label}: ${parsed.error}`);
    const { grid, suggestion } = presentGrid(parsed.grid);
    if (!suggestion.ok) assert.fail(`${sheet.label}: ${suggestion.abstain}`);
    const { range } = suggestion;
    const picture = columnPicture("menu", grid, range);
    const marketPurpose = inferMarketPurpose(grid, range);
    const result = "menu" in sheet
      ? reviewGrid({ purpose: "menu", grid, range, locale: inferPriceLocale(grid, range, picture.retailIndex), menu: sheet.menu })
      : reviewGrid({ purpose: "applications", grid, range, locale: null, openDays: [6], roster: sheet.roster });
    if (!("menu" in sheet) && marketPurpose !== "applications") differences.push(`${sheet.label}: classified as ${marketPurpose}`);
    assert.deepEqual(result.rows.map((row) => row.sourceRow + 1), sheet.expected.map(([sheetRow]) => sheetRow), sheet.label);
    assert.ok(result.rows.every((row) => row.selectedRecordId == null), sheet.label);
    for (const [sheetRow, outcome, expectedId] of sheet.expected) {
      const row = result.rows.find((row) => row.sourceRow + 1 === sheetRow)!;
      const actualId = row.suggestedRecordId;
      const state = outcome === "held" || outcome === "excluded" ? outcome : "review";
      if (row.state !== state) differences.push(`${sheet.label} row ${sheetRow}: expected ${state}, got ${row.state} (${row.reason})`);
      if (actualId && actualId !== expectedId) {
        counts.wrongMatches += 1;
        differences.push(`${sheet.label} row ${sheetRow}: suggested ${actualId}, expected ${expectedId ?? "no match"}`);
      } else if (actualId) counts.correctMatches += 1;
      else if (expectedId) counts.missedMatches += 1;
      else if (row.state === "review" && outcome === "ambiguous") {
        counts.ambiguousRows += 1;
        if (!row.reason.startsWith("Pick one item")) differences.push(`${sheet.label} row ${sheetRow}: expected an ambiguous match`);
      } else if (row.state === "review") counts.unmatchedRows += 1;
      else if (row.state === "held") counts.heldRows += 1;
      else if (row.state === "excluded") counts.excludedRows += 1;
      if (outcome === "match" && !actualId) differences.push(`${sheet.label} row ${sheetRow}: missed ${expectedId}`);
    }
  }
  for (const sheet of abstentionSheets) {
    const parsed = parseDelimited(sheet.raw);
    const suggestion = parsed.ok ? presentGrid(parsed.grid).suggestion : null;
    const reason = !parsed.ok ? parsed.error : suggestion && !suggestion.ok ? suggestion.abstain : "";
    assert.match(reason, sheet.reason, sheet.label);
    counts.abstainedSheets += 1;
  }
  t.diagnostic(JSON.stringify(counts));
  assert.deepEqual(differences, []);
  assert.deepEqual(counts, { correctMatches: 16, wrongMatches: 0, missedMatches: 1, unmatchedRows: 2, ambiguousRows: 1, heldRows: 5, excludedRows: 2, abstainedSheets: 2 });
});

test("cancellation drops the parse and does not return cells", async () => {
  const controller = new AbortController();
  let seen = "";
  const pending = readDelimited("secret-marker,Honey", controller.signal, async (text, signal) => {
    seen = text;
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (signal.aborted) return { ok: false, error: "Cancelled." };
    return { ok: true, grid: [[text]], note: "" };
  });
  controller.abort();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes("secret-marker"), false);
  assert.equal(seen.includes("secret-marker"), true);
});
