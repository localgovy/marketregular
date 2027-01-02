import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { presentGrid } from "../src/lib/imports/regions.ts";
import { columnPicture, inferMarketPurpose, inferPriceLocale } from "../src/lib/imports/present.ts";
import { blankHiddenCells } from "../src/lib/imports/sources/cells.ts";
import { decodeImportText, parseDelimited } from "../src/lib/imports/sources/delimited.ts";
import { parseXlsx } from "../src/lib/imports/sources/xlsx.ts";
import { emptyDesk, reviewDesk, selectedPriceItems, suggestedPriceBatch, withGrid } from "../src/lib/imports/state.ts";
import { plainCents } from "../src/lib/imports/classify.ts";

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

async function book(sheet: string, extra: Record<string, string> = {}, workbook?: string) {
  return parseXlsx(storedZip({
    "xl/workbook.xml": workbook ?? '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
    ...extra,
  }));
}

const honey = {
  id: "honey",
  name: "Honey",
  priceCents: 700,
  revision: "a".repeat(32),
  forSale: false,
  containsAlcohol: false,
  productCategory: null,
};

function menuReview(grid: string[][], extra: Record<string, unknown> = {}) {
  return reviewGrid({
    purpose: "menu",
    grid,
    range: { headerRow: 0, firstRow: 1, lastRow: grid.length - 1, firstColumn: 0, lastColumn: (grid[0]?.length ?? 1) - 1 },
    locale: "en-CA",
    menu: [honey],
    ...extra,
  });
}

test("hidden qualifiers, totals, status, and transposed sheets stay out of review", async () => {
  const hiddenUsd = menuReview(
    [["Item Name", "Retail Price", "Currency"], ["Honey", "7.50", "USD"]],
    { visibility: { hiddenRows: [], hiddenColumns: [2] } },
  );
  assert.equal(hiddenUsd.rows[0]?.includeInBatch, false);
  assert.equal(suggestedPriceBatch(hiddenUsd.rows)[1], undefined);

  const hiddenTotal = await book(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c></row>
    <row r="3" hidden="1"><c r="A3" t="inlineStr"><is><t>Total</t></is></c><c r="B3"><v>13.50</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>Jam</t></is></c><c r="B4"><v>6.00</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(hiddenTotal.ok, true);
  if (!hiddenTotal.ok) return;
  const ranged = presentGrid(hiddenTotal.grid, hiddenTotal.visibility);
  assert.equal(ranged.suggestion.ok, true);
  if (!ranged.suggestion.ok) return;
  assert.equal(ranged.suggestion.range.lastRow, 3);

  const vertical = presentGrid(
    [["Item Name", "SECRETNAME"], ["Retail Price", "7.50"]],
    { hiddenRows: [], hiddenColumns: [1] },
  );
  assert.equal(vertical.visibility.hiddenRows.includes(1), true);
  const blanked = blankHiddenCells(vertical.grid, vertical.visibility);
  assert.equal(JSON.stringify(blanked).includes("SECRETNAME"), false);
  assert.equal(blanked[0]?.[1], "Retail Price");

  const statusGrid = [
    ["Business name", "Application status", "Confirmed weekdays"],
    ["Lake Bakery", "Approved", "Saturday"],
    ["Cedar Orchard", "Rejected", "Saturday"],
  ];
  assert.equal(
    inferMarketPurpose(statusGrid, { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 2 }, [1]),
    "ask",
  );

  const hiddenPrice = menuReview(
    [["Product name", "Retail price CAD"], ["Honey", "7.50"]],
    { visibility: { hiddenRows: [], hiddenColumns: [1] } },
  );
  assert.equal(hiddenPrice.rows[0]?.priceCents, null);
  assert.match(hiddenPrice.rows[0]?.reason ?? "", /hidden|left out/i);

  const hiddenUnit = reviewGrid({
    purpose: "menu",
    grid: [["Product name", "Retail price CAD"], ["Honey", "750"], ["Jam", "$6.00"]],
    range: { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [honey, { ...honey, id: "jam", name: "Jam", priceCents: 500 }],
    visibility: { hiddenRows: [1], hiddenColumns: [] },
  });
  assert.equal(hiddenUnit.amountUnitRequired, false);
  assert.equal(hiddenUnit.rows[1]?.priceCents, 600);
});

test("variant, flavour, unit, and dollar-cent mistakes stay blocked or ordinary", () => {
  const jar = menuReview(
    [["Product name", "Size", "Retail price CAD"], ["Honey", "Jar", "$9.00"]],
    { selections: new Map([[1, "honey"]]) },
  );
  assert.notEqual(jar.rows[0]?.state, "ready");
  const desk = withGrid(emptyDesk({ kind: "vendor", listingId: "v", listingName: "Honey Co", menu: [honey] }), [
    ["Product name", "Size", "Retail price CAD"],
    ["Honey", "Jar", "$9.00"],
  ]);
  desk.locale = "en-CA";
  desk.selections = { 1: "honey" };
  assert.equal(selectedPriceItems(desk, reviewDesk(desk)).length, 0);

  const van = menuReview(
    [["Product name", "Retail price CAD", "Flavour"], ["Vanilla Honey", "$7.50", "Van"]],
    { menu: [{ ...honey, name: "Vanilla Honey" }] },
  );
  assert.equal(van.rows[0]?.includeInBatch, false);

  const andFlavour = menuReview(
    [["Product name", "Retail price CAD", "Flavour"], ["Salt & Pepper", "$4.00", "Salt and Pepper"]],
    { menu: [{ ...honey, id: "salt", name: "Salt & Pepper", priceCents: 400 }] },
  );
  assert.equal(andFlavour.rows[0]?.suggestedRecordId, "salt");

  const unit = menuReview([["Item Name", "Retail Price", "Price Unit"], ["Honey", "7.50", "lb"]]);
  assert.equal(unit.rows[0]?.includeInBatch, false);

  const fair = menuReview([["Item Name", "Retail Price", "Price Type"], ["Honey", "7.50", "Fair trade"]]);
  assert.equal(fair.rows[0]?.includeInBatch, true);

  assert.equal(plainCents("$750"), null);
  const cents = menuReview(
    [["Product name", "Retail price CAD"], ["Honey", "$750"]],
    { moneyUnit: "cents", selections: new Map([[1, "honey"]]) },
  );
  assert.notEqual(cents.rows[0]?.priceCents, 750);

  const loose = reviewGrid({
    purpose: "menu",
    grid: [["Product name", "Retail price CAD"], ["Honey 250g", "$7.50"]],
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: [{ ...honey, name: "Honey 250 g" }],
  });
  assert.equal(loose.rows[0]?.looseMatch, false);
  assert.equal(loose.rows[0]?.includeInBatch, true);

  const missing = menuReview([
    ["Product name", "Retail price CAD"],
    ["Wildflower jar", ""],
    ["Honey", "$7.50"],
  ]);
  assert.notEqual(missing.rows[0]?.reason, "This row is a heading.");
  assert.equal(missing.rows[0]?.itemName, "Wildflower jar");

  const dup = menuReview(
    [["Product name", "Retail price CAD"], ["Honey", "$7.50"]],
    { menu: [honey, { ...honey, id: "honey2", name: "Honey!" }] },
  );
  assert.match(dup.rows[0]?.reason ?? "", /shares this name/);
});

test("xlsx and csv parser gaps read the visible cells", async () => {
  const noRef = await book(`<worksheet><sheetData>
    <row r="1"><c t="inlineStr"><is><t>Item Name</t></is></c><c t="inlineStr"><is><t>Retail Price</t></is></c></row>
    <row r="2"><c t="inlineStr"><is><t>Honey</t></is></c><c><v>7.50</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(noRef.ok, true);
  if (!noRef.ok) return;
  assert.equal(noRef.grid[1]?.[0], "Honey");
  assert.equal(noRef.grid[1]?.[1], "7.5");

  const wide = await book(`<worksheet>
    <cols><col min="3" max="16384" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c><c r="C1" t="inlineStr"><is><t>Notes</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c><c r="C2" t="inlineStr"><is><t>n</t></is></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(wide.ok, true);
  if (!wide.ok) return;
  assert.ok((wide.visibility?.hiddenColumns.length ?? 0) <= 256);
  assert.equal(wide.visibility?.hiddenColumns.includes(2), true);

  const emptyHidden = await book(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
    <row r="2" hidden="1"/>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Honey</t></is></c><c r="B3"><v>7.50</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(emptyHidden.ok, true);
  if (!emptyHidden.ok) return;
  assert.equal(emptyHidden.visibility?.hiddenRows.includes(1), true);

  const phonetic = await book(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>7.50</v></c></row>
    </sheetData></worksheet>`,
    { "xl/sharedStrings.xml": '<sst><si><t>Item Name</t></si><si><r><t>Honey</t></r><rPh sb="0" eb="5"><t>HNY</t></rPh></si></sst>' },
  );
  assert.equal(phonetic.ok, true);
  if (!phonetic.ok) return;
  assert.equal(phonetic.grid[1]?.[0], "Honey");

  const entity = await book(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Honey&#32;Jar</t></is></c><c r="B2"><v>7.50</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(entity.ok, true);
  if (!entity.ok) return;
  assert.equal(entity.grid[1]?.[0], "Honey Jar");

  const time = await book(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Open</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2" s="1"><v>0.3333333333</v></c></row>
    </sheetData></worksheet>`,
    { "xl/styles.xml": '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="18"/></cellXfs></styleSheet>' },
  );
  assert.equal(time.ok, true);
  if (!time.ok) return;
  assert.equal(time.cells?.[1]?.[1]?.kind, "time");
  assert.notEqual(time.grid[1]?.[1], "1899-12-30");

  const prefixed = await book(`<x:worksheet xmlns:x="urn:x"><x:sheetData>
    <x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Item Name</x:t></x:is></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>Retail Price</x:t></x:is></x:c></x:row>
    <x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>Honey</x:t></x:is></x:c><x:c r="B2"><x:v>7.50</x:v></x:c></x:row>
  </x:sheetData></x:worksheet>`);
  assert.equal(prefixed.ok, true);
  if (!prefixed.ok) return;
  assert.equal(prefixed.grid[1]?.[0], "Honey");

  const utf16 = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x6f, 0x00, 0x6e, 0x00, 0x65, 0x00, 0x79, 0x00]);
  const decoded = decodeImportText(utf16);
  assert.equal(decoded.text.includes("Honey"), true);
  const parsed = parseDelimited("Item Name,Retail Price\nHoney,7.50");
  assert.equal(parsed.ok, true);

  const sparse = await book(`<worksheet>
    <cols><col min="2" max="2" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="C1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="C2"><v>7.50</v></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(sparse.ok, true);
  if (!sparse.ok) return;
  assert.equal(sparse.cells?.[0]?.[1]?.columnHidden, true);
});

test("review keeps headings, visible prices, and transposed formula checks", async () => {
  const prepared = menuReview([
    ["Product name", "Size", "Retail price CAD", "Item description", "Internal notes"],
    ["Prepared foods", "", "", "", ""],
    ["Honey", "", "$7.50", "", ""],
  ]);
  assert.equal(prepared.rows[0]?.reason, "This row is a heading.");
  assert.equal(prepared.rows[1]?.suggestedRecordId, "honey");

  const hiddenWholesale = menuReview(
    [["Item Name", "Retail Price", "Wholesale Price"], ["Honey", "7.50", "4.00"]],
    { visibility: { hiddenRows: [], hiddenColumns: [2] } },
  );
  assert.equal(hiddenWholesale.rows[0]?.includeInBatch, true);
  assert.equal(hiddenWholesale.rows[0]?.priceCents, 750);

  const hiddenLead = menuReview(
    [["Notes", "Item Name", "Retail Price"], ["Total", "Honey", "7.50"]],
    { visibility: { hiddenRows: [], hiddenColumns: [0] } },
  );
  assert.equal(hiddenLead.rows[0]?.itemName, "Honey");
  assert.equal(hiddenLead.rows[0]?.suggestedRecordId, "honey");

  const hiddenExtra = menuReview(
    [["Item Name", "Retail Price"], ["Honey", "7.50", "secret"]],
    { visibility: { hiddenRows: [], hiddenColumns: [2] } },
  );
  assert.equal(hiddenExtra.rows[0]?.itemName, "Honey");

  const unmatched = menuReview([["Product name", "Retail price CAD", "Flavour"], ["Wildflower", "$7.50", "Vanilla"]]);
  assert.equal(unmatched.rows[0]?.reason, "This item is not on the menu yet. Add it on Menu.");

  const bareSize = menuReview(
    [["Product name", "Size", "Retail price CAD"], ["Honey", "250", "$7.50"]],
    { menu: [{ ...honey, id: "h250", name: "Honey 250 g" }] },
  );
  assert.equal(bareSize.rows[0]?.suggestedRecordId, "h250");

  const packOnly = menuReview(
    [["Product name", "Size", "Retail price CAD"], ["Honey", "2", "$12.00"]],
    { menu: [{ ...honey, id: "pack", name: "Honey 2 x 250 g" }] },
  );
  assert.equal(packOnly.rows[0]?.suggestedRecordId, null);
  assert.equal(packOnly.rows[0]?.includeInBatch, false);
  assert.deepEqual(suggestedPriceBatch(packOnly.rows), {});

  const packAndKg = menuReview(
    [["Product name", "Size", "Retail price CAD"], ["Honey", "2", "$12.00"]],
    { menu: [
      { ...honey, id: "pack", name: "Honey 2 x 250 g" },
      { ...honey, id: "kg", name: "Honey 2 kg" },
    ] },
  );
  assert.equal(packAndKg.rows[0]?.suggestedRecordId, null);
  assert.equal(packAndKg.rows[0]?.includeInBatch, false);
  assert.deepEqual(suggestedPriceBatch(packAndKg.rows), {});

  const sizeMismatch = menuReview(
    [["Product name", "Size", "Retail price CAD"], ["Honey", "250 g", "$8.50"]],
    { selections: new Map([[1, "honey"]]) },
  );
  assert.notEqual(sizeMismatch.rows[0]?.state, "ready");
  assert.match(sizeMismatch.rows[0]?.reason ?? "", /size/i);
  const mismatchDesk = withGrid(emptyDesk({ kind: "vendor", listingId: "v", listingName: "Honey Co", menu: [honey] }), [
    ["Product name", "Size", "Retail price CAD"],
    ["Honey", "250 g", "$8.50"],
  ]);
  mismatchDesk.locale = "en-CA";
  mismatchDesk.selections = { 1: "honey" };
  assert.equal(selectedPriceItems(mismatchDesk, reviewDesk(mismatchDesk)).length, 0);

  const locale = inferPriceLocale(
    [["Product name", "Retail price CAD"], ["Miel", "7,50 $"], ["Honey", "$8.00"]],
    { headerRow: 0, firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 1 },
    1,
    { hiddenRows: [1], hiddenColumns: [] },
  );
  assert.equal(locale, "en-CA");

  const picture = columnPicture(
    "menu",
    [["Name", "Price", "Retail price CAD"], ["Honey", "$8.00", "$7.50"]],
    { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 2 },
    undefined,
    { hiddenColumns: [2] },
  );
  assert.equal(picture.retailIndex, 1);

  const vertical = await book(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Honey</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Size</t></is></c><c r="B2" t="inlineStr"><is><t>250 g</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Retail Price</t></is></c><c r="B3"><f>1+1</f><v>7.50</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(vertical.ok, true);
  if (!vertical.ok) return;
  const hiddenVertical = presentGrid(
    [["Item Name", "Honey", "secret"], ["Retail Price", "7.50", "note"]],
    { hiddenRows: [], hiddenColumns: [2] },
  );
  assert.equal(hiddenVertical.suggestion.ok, true);
  assert.deepEqual(hiddenVertical.grid[0], ["Item Name", "Retail Price"]);
  assert.equal(JSON.stringify(hiddenVertical.grid).includes("secret"), false);

  const presented = presentGrid(vertical.grid, vertical.visibility, vertical.cells);
  assert.equal(presented.suggestion.ok, true);
  if (!presented.suggestion.ok) return;
  const transposed = reviewGrid({
    purpose: "menu",
    grid: presented.grid,
    range: presented.suggestion.range,
    locale: "en-CA",
    menu: [{ ...honey, id: "h250", name: "Honey 250 g" }],
    cells: presented.cells,
    visibility: presented.visibility,
  });
  assert.equal(transposed.rows[0]?.needsFormulaConfirm, true);

  const badEntity = await book(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Honey&#x110000;</t></is></c><c r="B2"><v>7.50</v></c></row>
  </sheetData></worksheet>`);
  assert.equal(badEntity.ok, true);
  if (!badEntity.ok) return;
  assert.equal(badEntity.grid[1]?.[0], "Honey");
});
