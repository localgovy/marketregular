import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { columnPicture, inferMarketPurpose, inferPriceLocale } from "../src/lib/imports/present.ts";
import { presentGrid, suggestRange } from "../src/lib/imports/regions.ts";
import { abstentionSheets, applicationsSheet, englishMenuSheet, frenchMenuSheet, frenchPlainMenuSheet, plainMenuSheet, shopifyMenuSheet } from "./fixtures/import-accuracy.ts";
import { suggestedPriceBatch } from "../src/lib/imports/state.ts";
import { parseXlsx } from "../src/lib/imports/sources/xlsx.ts";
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
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CELL_CHARS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_INFLATED_BYTES,
  MAX_IMPORT_ROWS,
} from "../src/lib/imports/sources/limits.ts";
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
  const wide = `${Array.from({ length: MAX_IMPORT_COLUMNS + 1 }, (_, i) => `c${i}`).join(",")}\n`;
  assert.match(parseDelimited(wide).error ?? "", /256 columns/);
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
        if (!row.reason.startsWith("Pick one item") && !/flavour or variant/i.test(row.reason)) {
          differences.push(`${sheet.label} row ${sheetRow}: expected an ambiguous match`);
        }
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
  assert.deepEqual(counts, { correctMatches: 14, wrongMatches: 0, missedMatches: 1, unmatchedRows: 2, ambiguousRows: 2, heldRows: 6, excludedRows: 2, abstainedSheets: 2 });
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function storedZip(files: Record<string, string>) {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(text);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, locals.length, true);
  eocdView.setUint16(10, locals.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out.buffer;
}

function deflatedZip(files: Record<string, string>) {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const raw = encoder.encode(text);
    const data = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(8, 8, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, raw.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(10, 8, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, raw.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, locals.length, true);
  eocdView.setUint16(10, locals.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out.buffer;
}

function priceBook(sheet: string, styles?: string) {
  const files: Record<string, string> = {
    "xl/workbook.xml": '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
  };
  if (styles) files["xl/styles.xml"] = styles;
  return deflatedZip(files);
}

test("an xlsx first sheet reads stored values and leaves a blank formula", async () => {
  const workbook = storedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Name</t></si><si><t>Price</t></si><si><t>Honey 250 g</t></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><f>1+1</f></c></row></sheetData></worksheet>',
  });
  const parsed = await parseXlsx(workbook);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.grid[0], ["Name", "Price"]);
  assert.equal(parsed.grid[1]?.[0], "Honey 250 g");
  assert.equal(parsed.grid[1]?.[1], "");
  assert.match(parsed.note, /formula with no stored value/i);

  const older = await parseXlsx(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0).buffer);
  assert.equal(older.ok, false);
  if (older.ok) return;
  assert.match(older.error, /older Excel file/);
});

test("a deflated xlsx keeps blank styled cells and currency formats in their columns", async () => {
  const styles = `<styleSheet>
    <numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts>
    <cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="1"/><xf numFmtId="164"/></cellXfs>
  </styleSheet>`;
  const blank = await parseXlsx(priceBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Notes</t></is></c><c r="C1" t="inlineStr"><is><t>Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"/><c r="C2" s="2"><v>12</v></c></row>
      <row r="3" spans="1:3"/>
      <row r="4"><c r="A4" t="inlineStr"><is><t>Jam</t></is></c><c r="C4" s="2"><v>8.9900000000000002</v></c></row>
    </sheetData></worksheet>`,
    styles,
  ));
  assert.equal(blank.ok, true);
  if (!blank.ok) return;
  assert.deepEqual(blank.grid[0], ["Name", "Notes", "Price"]);
  assert.deepEqual(blank.grid[1], ["Honey", "", "12.00"]);
  assert.deepEqual(blank.grid[2], []);
  assert.deepEqual(blank.grid[3], ["Jam", "", "8.99"]);

  const whole = await parseXlsx(priceBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>12</v></c></row>
    </sheetData></worksheet>`,
  ));
  assert.equal(whole.ok, true);
  if (!whole.ok) return;
  assert.equal(whole.grid[1]?.[1], "12");
});

test("an xlsx yes-or-no cell and a date cell are not read as prices", async () => {
  const styles = `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`;
  const parsed = await parseXlsx(priceBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" t="b"><v>1</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Jam</t></is></c><c r="B3" s="1"><v>44927</v></c></row>
    </sheetData></worksheet>`,
    styles,
  ));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.grid[1]?.[1], "Yes");
  assert.match(parsed.grid[2]?.[1] ?? "", /^\d{4}-\d{2}-\d{2}$/);
});

test("excel percentages, fractions, hidden cells, and cached formulas are not ordinary prices", async () => {
  const honeyMenu = [{
    id: "honey",
    name: "Honey",
    priceCents: 700,
    revision: "a".repeat(32),
    forSale: false,
    containsAlcohol: false,
    productCategory: null,
  }];

  async function reviewBook(sheet: string, styles?: string, extra?: Record<string, string>, workbook?: string, rels?: string) {
    const files: Record<string, string> = {
      "xl/workbook.xml": workbook ?? '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": rels ?? '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": sheet,
      ...(extra ?? {}),
    };
    if (styles) files["xl/styles.xml"] = styles;
    const parsed = await parseXlsx(deflatedZip(files));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) throw new Error(parsed.error);
    const range = suggestRange(parsed.grid);
    assert.equal(range.ok, true);
    if (!range.ok) throw new Error(range.abstain);
    const review = reviewGrid({
      purpose: "menu",
      grid: parsed.grid,
      range: range.range,
      locale: "en-CA",
      menu: honeyMenu,
      cells: parsed.cells,
    });
    return { parsed, review };
  }

  const percentStyles = `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="10"/></cellXfs></styleSheet>`;
  const percent = await reviewBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>0.75</v></c></row>
    </sheetData></worksheet>`,
    percentStyles,
  );
  assert.notEqual(percent.parsed.grid[1]?.[1], "0.75");
  assert.equal(percent.review.rows[0]?.priceCents, null);
  assert.equal(percent.review.rows[0]?.includeInBatch, false);
  assert.match(percent.review.rows[0]?.reason ?? "", /percentage/i);
  assert.deepEqual(suggestedPriceBatch(percent.review.rows), {});

  const builtinNine = await reviewBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>0.75</v></c></row>
    </sheetData></worksheet>`,
    `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="9"/></cellXfs></styleSheet>`,
  );
  assert.equal(builtinNine.review.rows[0]?.priceCents, null);

  const customPercent = await reviewBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>0.75</v></c></row>
    </sheetData></worksheet>`,
    `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00%"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
  );
  assert.equal(customPercent.review.rows[0]?.priceCents, null);

  const fraction = await reviewBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>0.5</v></c></row>
    </sheetData></worksheet>`,
    `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="12"/></cellXfs></styleSheet>`,
  );
  assert.equal(fraction.review.rows[0]?.priceCents, null);
  assert.equal(fraction.review.rows[0]?.includeInBatch, false);

  const currency = `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`;
  const hiddenRow = await parseXlsx(priceBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2" hidden="1"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>9.99</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Jam</t></is></c><c r="B3" s="1"><v>6.00</v></c></row>
    </sheetData></worksheet>`,
    currency,
  ));
  assert.equal(hiddenRow.ok, true);
  if (!hiddenRow.ok) return;
  const hiddenRange = suggestRange(hiddenRow.grid);
  assert.equal(hiddenRange.ok, true);
  if (!hiddenRange.ok) return;
  const hiddenReview = reviewGrid({
    purpose: "menu",
    grid: hiddenRow.grid,
    range: hiddenRange.range,
    locale: "en-CA",
    menu: [
      ...honeyMenu,
      { id: "jam", name: "Jam", priceCents: 500, revision: "a".repeat(32), forSale: false, containsAlcohol: false, productCategory: null },
    ],
    cells: hiddenRow.cells,
  });
  const hiddenHoney = hiddenReview.rows.find((row) => row.itemName === "Honey" || row.reason.toLowerCase().includes("hidden"));
  assert.ok(hiddenHoney);
  assert.notEqual(hiddenHoney?.priceCents, 999);
  assert.equal(hiddenHoney?.includeInBatch, false);
  assert.equal(hiddenReview.rows.some((row) => row.itemName === "Honey" && row.includeInBatch), false);
  assert.equal(Object.values(suggestedPriceBatch(hiddenReview.rows)).includes("honey"), false);

  const hiddenCol = await parseXlsx(priceBook(
    `<worksheet><cols><col min="2" max="2" hidden="1"/></cols><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>7.50</v></c></row>
    </sheetData></worksheet>`,
    currency,
  ));
  assert.equal(hiddenCol.ok, true);
  if (!hiddenCol.ok) return;
  const hiddenColRange = suggestRange(hiddenCol.grid.map((row, index) => index === 0 ? ["Product name", "Item description"] : ["Honey", "Raw"]));
  const priceHidden = reviewGrid({
    purpose: "menu",
    grid: hiddenCol.grid,
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honeyMenu,
    cells: hiddenCol.cells,
  });
  assert.equal(priceHidden.rows[0]?.priceCents, null);
  assert.equal(priceHidden.rows[0]?.includeInBatch, false);
  void hiddenColRange;

  const hiddenSheet = await parseXlsx(deflatedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Secret" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Public" sheetId="2" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>99</v></c></row>
    </sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml": `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Jam</t></is></c><c r="B2"><v>6</v></c></row>
    </sheetData></worksheet>`,
  }));
  assert.equal(hiddenSheet.ok, true);
  if (!hiddenSheet.ok) return;
  assert.equal(hiddenSheet.grid[1]?.[0], "Jam");
  assert.notEqual(hiddenSheet.grid[1]?.[0], "Honey");

  const formula = await reviewBook(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Product name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail price CAD</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><f>4+5</f><v>7.50</v></c></row>
    </sheetData></worksheet>`,
  );
  assert.equal(formula.parsed.cells?.[1]?.[1]?.formula, true);
  assert.equal(formula.review.rows[0]?.includeInBatch, false);
  assert.equal(formula.review.rows[0]?.needsFormulaConfirm, true);
  assert.match(formula.review.rows[0]?.reason ?? "", /formula/i);
  assert.deepEqual(suggestedPriceBatch(formula.review.rows), {});
});

test("an xlsx refuses an oversized inflate and a sparse row past the row cap", async () => {
  const oversized = "x".repeat(MAX_IMPORT_INFLATED_BYTES + 1);
  const bomb = await parseXlsx(deflatedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": `<sst><si><t>${oversized}</t></si></sst>`,
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row></sheetData></worksheet>',
  }));
  assert.equal(bomb.ok, false);
  if (bomb.ok) return;
  assert.match(bomb.error, /could not be read|larger|too long/i);

  const declared = storedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Name</t></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
  });
  const declaredBytes = new Uint8Array(declared);
  const view = new DataView(declaredBytes.buffer, declaredBytes.byteOffset, declaredBytes.byteLength);
  for (let offset = 0; offset < declaredBytes.length - 46; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;
    const nameLen = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(declaredBytes.subarray(offset + 46, offset + 46 + nameLen));
    if (name === "xl/sharedStrings.xml") view.setUint32(offset + 24, MAX_IMPORT_INFLATED_BYTES + 1, true);
  }
  const declaredBomb = await parseXlsx(declaredBytes.buffer);
  assert.equal(declaredBomb.ok, false);

  const sparse = await parseXlsx(storedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row>
      <row r="${MAX_IMPORT_ROWS + 1}"><c r="A${MAX_IMPORT_ROWS + 1}" t="inlineStr"><is><t>Honey</t></is></c></row>
    </sheetData></worksheet>`,
  }));
  assert.equal(sparse.ok, false);
  if (sparse.ok) return;
  assert.match(sparse.error, /10,000 rows/);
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
