import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { presentGrid, suggestRange } from "../src/lib/imports/regions.ts";
import { blankHiddenCells } from "../src/lib/imports/sources/cells.ts";
import { parseXlsx } from "../src/lib/imports/sources/xlsx.ts";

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

async function book(sheet: string, extra: Record<string, string> = {}, workbook?: string, rels?: string) {
  return parseXlsx(storedZip({
    "xl/workbook.xml": workbook ?? '<workbook><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": rels ?? '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
    ...extra,
  }));
}

const honey = [{
  id: "honey",
  name: "Honey",
  priceCents: 700,
  revision: "a".repeat(32),
  forSale: false,
  containsAlcohol: false,
  productCategory: null,
}];

test("hidden columns do not hide visible product rows or leak hidden values", async () => {
  const notes = await book(`<worksheet>
    <cols><col min="3" max="3" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c><c r="C1" t="inlineStr"><is><t>Notes</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c><c r="C2" t="inlineStr"><is><t>secret note</t></is></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(notes.ok, true);
  if (!notes.ok) return;
  assert.equal(notes.visibility?.hiddenColumns.includes(2), true);
  assert.equal(notes.visibility?.hiddenRows.includes(1), false);
  assert.equal(JSON.stringify(blankHiddenCells(notes.grid, notes.visibility)).includes("secret note"), false);
  const notesRange = presentGrid(notes.grid).suggestion;
  assert.equal(notesRange.ok, true);
  if (!notesRange.ok) return;
  const notesReview = reviewGrid({
    purpose: "menu",
    grid: notes.grid,
    range: notesRange.range,
    locale: "en-CA",
    menu: honey,
    cells: notes.cells,
    visibility: notes.visibility,
  });
  assert.equal(notesReview.rows[0]?.itemName, "Honey");
  assert.equal(notesReview.rows[0]?.suggestedRecordId, "honey");
  assert.notEqual(notesReview.rows[0]?.reason, "This row is hidden in the file.");
  assert.equal(JSON.stringify(notesReview).includes("secret note"), false);

  const sku = await book(`<worksheet>
    <cols><col min="3" max="3" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c><c r="C1" t="inlineStr"><is><t>SKU</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c><c r="C2" t="inlineStr"><is><t>H1</t></is></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(sku.ok, true);
  if (!sku.ok) return;
  const skuRange = presentGrid(sku.grid).suggestion;
  assert.equal(skuRange.ok, true);
  if (!skuRange.ok) return;
  const skuReview = reviewGrid({
    purpose: "menu",
    grid: sku.grid,
    range: skuRange.range,
    locale: "en-CA",
    menu: honey,
    cells: sku.cells,
    visibility: sku.visibility,
  });
  assert.equal(skuReview.rows[0]?.itemName, "Honey");
  assert.equal(skuReview.rows[0]?.sourceKey, null);

  const hiddenPrice = await book(`<worksheet>
    <cols><col min="2" max="2" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(hiddenPrice.ok, true);
  if (!hiddenPrice.ok) return;
  const priceReview = reviewGrid({
    purpose: "menu",
    grid: hiddenPrice.grid,
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honey,
    cells: hiddenPrice.cells,
    visibility: hiddenPrice.visibility,
  });
  assert.equal(priceReview.rows[0]?.priceCents, null);
  assert.notEqual(priceReview.rows[0]?.reason, "This row is hidden in the file.");

  const hiddenName = await book(`<worksheet>
    <cols><col min="1" max="1" hidden="1"/></cols>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(hiddenName.ok, true);
  if (!hiddenName.ok) return;
  const nameReview = reviewGrid({
    purpose: "menu",
    grid: hiddenName.grid,
    range: { headerRow: 0, firstRow: 1, lastRow: 1, firstColumn: 0, lastColumn: 1 },
    locale: "en-CA",
    menu: honey,
    cells: hiddenName.cells,
    visibility: hiddenName.visibility,
  });
  assert.equal(nameReview.rows[0]?.suggestedRecordId, null);
  assert.notEqual(nameReview.rows[0]?.itemName, "Honey");

  const hiddenRow = await book(`<worksheet>
    <sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2" hidden="1"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>7.50</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Jam</t></is></c><c r="B3"><v>6.00</v></c></row>
    </sheetData>
  </worksheet>`);
  assert.equal(hiddenRow.ok, true);
  if (!hiddenRow.ok) return;
  const hiddenRowRange = suggestRange(hiddenRow.grid);
  assert.equal(hiddenRowRange.ok, true);
  if (!hiddenRowRange.ok) return;
  const hiddenRowReview = reviewGrid({
    purpose: "menu",
    grid: hiddenRow.grid,
    range: hiddenRowRange.range,
    locale: "en-CA",
    menu: [...honey, { ...honey[0]!, id: "jam", name: "Jam", priceCents: 500 }],
    cells: hiddenRow.cells,
    visibility: hiddenRow.visibility,
  });
  assert.equal(hiddenRowReview.rows[0]?.reason, "This row is hidden in the file.");

  const sheets = await book(
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Honey</t></is></c><c r="B2"><v>99</v></c></row>
    </sheetData></worksheet>`,
    {
      "xl/worksheets/sheet2.xml": `<worksheet>
        <cols><col min="3" max="3" hidden="1"/></cols>
        <sheetData>
          <row r="1"><c r="A1" t="inlineStr"><is><t>Item Name</t></is></c><c r="B1" t="inlineStr"><is><t>Retail Price</t></is></c><c r="C1" t="inlineStr"><is><t>Notes</t></is></c></row>
          <row r="2"><c r="A2" t="inlineStr"><is><t>Jam</t></is></c><c r="B2"><v>6.00</v></c><c r="C2" t="inlineStr"><is><t>second sheet note</t></is></c></row>
        </sheetData>
      </worksheet>`,
    },
    '<workbook><sheets><sheet name="Secret" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Public" sheetId="2" r:id="rId2"/></sheets></workbook>',
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  );
  assert.equal(sheets.ok, true);
  if (!sheets.ok) return;
  assert.equal(sheets.grid[1]?.[0], "Jam");
  assert.equal(sheets.visibility?.hiddenColumns.includes(2), true);
  assert.equal(sheets.visibility?.hiddenRows.length, 0);
});
