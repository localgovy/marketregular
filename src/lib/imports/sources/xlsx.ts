import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CELL_CHARS,
  MAX_IMPORT_CELLS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_INFLATED_BYTES,
  MAX_IMPORT_INFLATED_TOTAL_BYTES,
  MAX_IMPORT_MS,
  MAX_IMPORT_ROWS,
} from "@/lib/imports/sources/limits";
import type { DelimitedResult } from "@/lib/imports/sources/delimited";
import type { CellKind, CellMeta, SheetExclusions, SheetInfo, SheetVisibility } from "@/lib/imports/sources/cells";

const XLSX_NOTE =
  "Formulas are not calculated here. Hidden rows, columns, and sheets are left out. Copy just the cells you mean to check.";

const EXPORT_CSV = "Export a CSV, or copy the cells.";

const TWO_DECIMAL_BUILTINS = new Set([2, 4, 7, 8, 39, 40, 41, 42, 43, 44]);
const DATE_BUILTINS = new Set([14, 15, 16, 17, 22]);
const TIME_BUILTINS = new Set([18, 19, 20, 21, 45, 46, 47]);
const PERCENT_BUILTINS = new Set([9, 10]);
const FRACTION_BUILTINS = new Set([12, 13]);
const SCIENTIFIC_BUILTINS = new Set([11]);

function fail(error: string): DelimitedResult {
  return { ok: false, error };
}

function u16(view: DataView, offset: number) {
  return view.getUint16(offset, true);
}

function u32(view: DataView, offset: number) {
  return view.getUint32(offset, true);
}

async function inflate(bytes: Uint8Array, method: number, now: () => number, started: number) {
  if (method === 0) {
    if (bytes.byteLength > MAX_IMPORT_INFLATED_BYTES) throw new Error("too large");
    return bytes;
  }
  if (method !== 8) throw new Error("unsupported");
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    if (now() - started > MAX_IMPORT_MS) {
      await reader.cancel().catch(() => undefined);
      throw new Error("timeout");
    }
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMPORT_INFLATED_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function findEocd(bytes: Uint8Array) {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
    if (bytes[offset] === 0x50 && bytes[offset + 1] === 0x4b && bytes[offset + 2] === 0x05 && bytes[offset + 3] === 0x06) {
      return offset;
    }
  }
  return -1;
}

type ZipEntry = { name: string; method: number; flags: number; compressed: number; uncompressed: number; start: number };

function readCentral(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes);
  if (eocd < 0) return null;
  const count = u16(view, eocd + 10);
  let offset = u32(view, eocd + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || u32(view, offset) !== 0x02014b50) return null;
    const flags = u16(view, offset + 8);
    const method = u16(view, offset + 10);
    const compressed = u32(view, offset + 20);
    const uncompressed = u32(view, offset + 24);
    const nameLen = u16(view, offset + 28);
    const extraLen = u16(view, offset + 30);
    const commentLen = u16(view, offset + 32);
    const local = u32(view, offset + 42);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, flags, compressed, uncompressed, start: local });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry, now: () => number, started: number, inflated: { total: number }) {
  if (entry.uncompressed !== 0xffffffff && entry.uncompressed > MAX_IMPORT_INFLATED_BYTES) throw new Error("too large");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.start + 30 > bytes.length || u32(view, entry.start) !== 0x04034b50) throw new Error("bad zip");
  const nameLen = u16(view, entry.start + 26);
  const extraLen = u16(view, entry.start + 28);
  const dataStart = entry.start + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressed);
  const raw = await inflate(compressed, entry.method, now, started);
  inflated.total += raw.byteLength;
  if (inflated.total > MAX_IMPORT_INFLATED_TOTAL_BYTES) throw new Error("too large");
  return raw;
}

function xmlCodePoint(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "";
  return String.fromCodePoint(value);
}

function xmlText(xml: string) {
  return xml
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => xmlCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => xmlCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function sharedStrings(xml: string) {
  return [...xml.matchAll(/<(?:[\w]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?si>/g)].map((match) => {
    const body = (match[1] ?? "").replace(/<(?:[\w]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[\w]+:)?rPh>/g, "");
    const texts = [...body.matchAll(/<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/g)].map((part) => xmlText(part[1] ?? ""));
    return texts.join("");
  });
}

function columnIndex(ref: string) {
  const letters = ref.match(/^[A-Z]+/i)?.[0]?.toUpperCase() ?? "";
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function rowIndex(ref: string) {
  const digits = ref.match(/\d+$/)?.[0];
  return digits ? Number(digits) - 1 : -1;
}

function relTarget(rels: string, id: string) {
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find((match) => match[0].includes(`Id="${id}"`));
  const target = rel?.[0].match(/Target="([^"]+)"/)?.[1];
  if (!target) return null;
  const cleaned = target.replace(/^\//, "");
  return cleaned.startsWith("xl/") ? cleaned : `xl/${cleaned}`;
}

function workbookSheets(workbook: string, rels: string): (SheetInfo & { path: string })[] {
  return [...workbook.matchAll(/<(?:[\w]+:)?sheet\b([^>]*)\/?>/g)].flatMap((match, index) => {
    const attrs = match[1] ?? "";
    const id = attrs.match(/\br:id="([^"]+)"/)?.[1];
    const path = id ? relTarget(rels, id) : null;
    if (!path) return [];
    const state = attrs.match(/\bstate="([^"]+)"/)?.[1]?.toLowerCase() ?? "";
    const name = xmlText(attrs.match(/\bname="([^"]*)"/)?.[1] ?? `Sheet ${index + 1}`);
    return [{ name, hidden: state === "hidden" || state === "veryhidden", index, path }];
  });
}

function flagHidden(attrs: string) {
  return /\bhidden="(?:1|true)"/i.test(attrs);
}

function formatBare(code: string) {
  return code.replace(/"[^"]*"/g, "").replace(/\\./g, "").toLowerCase();
}

function formatShowsCents(code: string) {
  const bare = formatBare(code);
  if (bare.includes("%")) return false;
  if (formatIsDate(code) || formatIsTime(code) || formatIsFraction(code) || formatIsScientific(code)) return false;
  return /(?:0|#)\.00/.test(bare) || /\.00/.test(bare);
}

function formatIsDate(code: string) {
  const bare = formatBare(code);
  if (bare.includes("%")) return false;
  if (formatIsTime(code)) return false;
  return /(?:yy|yyyy|dd|mmm|mmmm)/.test(bare) || /(?:^|[^a-z])m{1,2}(?:[^a-z]|$)/.test(bare);
}

function formatIsTime(code: string) {
  const bare = formatBare(code);
  return /(?:h{1,2}|ss|am\/pm|\[h)/.test(bare);
}

function formatIsPercent(code: string) {
  return formatBare(code).includes("%");
}

function formatIsFraction(code: string) {
  return /\?\/\?/.test(formatBare(code));
}

function formatIsScientific(code: string) {
  return /e[+-]/i.test(formatBare(code));
}

type CellStyle = {
  cents: boolean;
  date: boolean;
  time: boolean;
  percent: boolean;
  fraction: boolean;
  scientific: boolean;
};

function styleKinds(stylesXml: string): CellStyle[] {
  const custom = new Map<number, string>();
  for (const match of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = Number(match[1]?.match(/\bnumFmtId="(\d+)"/)?.[1]);
    const code = match[1]?.match(/\bformatCode="([^"]*)"/)?.[1] ?? "";
    if (Number.isInteger(id)) custom.set(id, xmlText(code));
  }
  const block = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "";
  return [...block.matchAll(/<xf\b([^>]*)\/?>/g)].map((match) => {
    const id = Number(match[1]?.match(/\bnumFmtId="(\d+)"/)?.[1] ?? "0");
    const code = custom.get(id) ?? "";
    const percent = PERCENT_BUILTINS.has(id) || Boolean(code && formatIsPercent(code));
    const fraction = !percent && (FRACTION_BUILTINS.has(id) || Boolean(code && formatIsFraction(code)));
    const scientific = !percent && !fraction && (SCIENTIFIC_BUILTINS.has(id) || Boolean(code && formatIsScientific(code)));
    const time = !percent && (TIME_BUILTINS.has(id) || Boolean(code && formatIsTime(code)));
    const date = !percent && !time && (DATE_BUILTINS.has(id) || Boolean(code && formatIsDate(code)));
    const cents = !date && !time && !percent && !fraction && !scientific && (TWO_DECIMAL_BUILTINS.has(id) || Boolean(code && formatShowsCents(code)));
    return { cents, date, time, percent, fraction, scientific };
  });
}

function hiddenColumns(sheet: string) {
  const hidden = new Set<number>();
  const block = sheet.match(/<(?:[\w]+:)?cols\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?cols>/)?.[1] ?? "";
  for (const match of block.matchAll(/<(?:[\w]+:)?col\b([^>]*)\/?>/g)) {
    const attrs = match[1] ?? "";
    if (!flagHidden(attrs)) continue;
    const min = Number(attrs.match(/\bmin="(\d+)"/)?.[1] ?? "");
    const max = Number(attrs.match(/\bmax="(\d+)"/)?.[1] ?? min);
    if (!Number.isInteger(min) || min < 1) continue;
    const last = Math.min(Number.isInteger(max) ? max : min, MAX_IMPORT_COLUMNS);
    for (let column = min; column <= last; column += 1) hidden.add(column - 1);
  }
  return hidden;
}

function excelDate(serial: number, date1904 = false) {
  if (!Number.isFinite(serial)) return "";
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const utc = epoch + Math.round(serial) * 86_400_000;
  return new Date(utc).toISOString().slice(0, 10);
}

function excelTime(serial: number) {
  if (!Number.isFinite(serial)) return "";
  const fraction = ((serial % 1) + 1) % 1;
  const minutes = Math.round(fraction * 24 * 60) % (24 * 60);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}:${String(mins).padStart(2, "0")}`;
}

function displayNumber(raw: string, twoDecimals: boolean) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return xmlText(raw);
  const cents = Math.round(value * 100) / 100;
  const noisy = Math.abs(value - cents) <= 1e-8 * Math.max(1, Math.abs(value));
  if (twoDecimals && noisy) return cents.toFixed(2);
  if (noisy) return Number.isInteger(cents) ? String(cents) : String(cents);
  return String(value);
}

function percentText(raw: string) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return xmlText(raw);
  const pct = Math.round(value * 10000) / 100;
  return `${Number.isInteger(pct) ? String(pct) : String(pct)}%`;
}

function cellValue(cell: string, strings: string[], styles: CellStyle[], rowHidden: boolean, columnHidden: boolean, date1904 = false) {
  const type = cell.match(/\bt="([^"]+)"/)?.[1] ?? "";
  const formula = /<(?:[\w]+:)?f[\s>\/]/.test(cell);
  const raw = cell.match(/<(?:[\w]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?v>/)?.[1];
  const inline = cell.match(/<(?:[\w]+:)?is\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?is>/)?.[1];
  const finish = (value: string, kind: CellKind, missingFormula = false): { value: string; missingFormula: boolean; meta: CellMeta } => ({
    value,
    missingFormula,
    meta: {
      text: value,
      kind: formula ? "formula" : kind,
      formula,
      hidden: rowHidden || columnHidden,
      rowHidden,
      columnHidden,
    },
  });
  if (type === "inlineStr" && inline) return finish(xmlText(inline), "plain");
  if (type === "s" && raw != null) return finish(strings[Number(raw)] ?? "", "plain");
  if (type === "b" && raw != null) return finish(raw.trim() === "1" ? "Yes" : "No", "boolean");
  if (type === "e") return finish(raw != null ? xmlText(raw) : "#ERROR!", "error");
  if (type === "d" && raw != null) return finish(xmlText(raw).slice(0, 10), "date");
  if (raw != null) {
    const style = Number(cell.match(/\bs="(\d+)"/)?.[1] ?? "");
    const kind = Number.isInteger(style) ? styles[style] : undefined;
    const numeric = type === "" || type === "n";
    if (numeric && kind?.percent) return finish(percentText(raw), "percent");
    if (numeric && kind?.fraction) return finish(displayNumber(raw, false), "fraction");
    if (numeric && kind?.scientific) return finish(displayNumber(raw, false), "scientific");
    if (numeric && kind?.time) return finish(excelTime(Number(raw)), "time");
    if (numeric && kind?.date) return finish(excelDate(Number(raw), date1904), "date");
    return finish(numeric ? displayNumber(raw, kind?.cents === true) : xmlText(raw), numeric ? "plain" : "plain");
  }
  if (formula) return finish("", "formula", true);
  return finish("", "blank");
}

function placeRow(grid: string[][], rowNumber: number, row: string[]) {
  if (rowNumber < 0) {
    grid.push(row);
    return;
  }
  while (grid.length < rowNumber) grid.push([]);
  grid[rowNumber] = row;
}

function placeMeta(cells: CellMeta[][], rowNumber: number, row: CellMeta[]) {
  if (rowNumber < 0) {
    cells.push(row);
    return;
  }
  while (cells.length < rowNumber) cells.push([]);
  cells[rowNumber] = row;
}

export type XlsxParseOptions = {
  sheetIndex?: number;
};

/** Visible worksheet of an xlsx, as text. Formulas are not calculated. */
export async function parseXlsx(buffer: ArrayBuffer, now = () => Date.now(), options: XlsxParseOptions = {}): Promise<DelimitedResult> {
  if (buffer.byteLength > MAX_IMPORT_BYTES) return fail("This file is larger than 5 MB.");
  const bytes = new Uint8Array(buffer.byteLength);
  bytes.set(new Uint8Array(buffer));
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return fail(`This is an older Excel file. ${EXPORT_CSV}`);
  }
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return fail(`This workbook could not be read. ${EXPORT_CSV}`);
  }
  const started = now();
  const entries = readCentral(bytes);
  if (!entries) return fail(`This workbook could not be read. ${EXPORT_CSV}`);
  if (entries.some((entry) => (entry.flags & 1) === 1 || /encrypt/i.test(entry.name))) {
    return fail(`This workbook is locked. ${EXPORT_CSV}`);
  }
  const byName = new Map(entries.map((entry) => [entry.name.replace(/^\//, ""), entry]));
  const inflated = { total: 0 };
  try {
    const workbookEntry = byName.get("xl/workbook.xml");
    const relsEntry = byName.get("xl/_rels/workbook.xml.rels");
    if (!workbookEntry || !relsEntry) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const workbook = new TextDecoder().decode(await readEntry(bytes, workbookEntry, now, started, inflated));
    const rels = new TextDecoder().decode(await readEntry(bytes, relsEntry, now, started, inflated));
    const sheets = workbookSheets(workbook, rels);
    if (!sheets.length) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const visible = sheets.filter((sheet) => !sheet.hidden);
    if (!visible.length) return fail(`Every sheet in this file is hidden. Unhide the sheet you mean, or export a CSV.`);
    const requested = options.sheetIndex;
    const chosen =
      requested != null
        ? sheets.find((sheet) => sheet.index === requested && !sheet.hidden)
        : visible[0];
    if (!chosen) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const sheetEntry = byName.get(chosen.path);
    if (!sheetEntry) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const stringsEntry = byName.get("xl/sharedStrings.xml");
    const strings = stringsEntry ? sharedStrings(new TextDecoder().decode(await readEntry(bytes, stringsEntry, now, started, inflated))) : [];
    const stylesEntry = byName.get("xl/styles.xml");
    const styles = stylesEntry ? styleKinds(new TextDecoder().decode(await readEntry(bytes, stylesEntry, now, started, inflated))) : [];
    const sheet = new TextDecoder().decode(await readEntry(bytes, sheetEntry, now, started, inflated));
    const date1904 = /\bdate1904="(?:1|true)"/i.test(workbook);
    const hiddenCols = hiddenColumns(sheet);
    const grid: string[][] = [];
    const cells: CellMeta[][] = [];
    const hiddenRowIndexes: number[] = [];
    let cellCount = 0;
    let missingFormula = false;
    let hiddenRows = 0;
    let nextRow = 0;
    for (const rowMatch of sheet.matchAll(/<(?:[\w]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?row>)/g)) {
      if (now() - started > MAX_IMPORT_MS) return fail("This sheet took too long to read.");
      if (grid.length >= MAX_IMPORT_ROWS) return fail("This file has more than 10,000 rows.");
      const rowAttrs = rowMatch[1] ?? "";
      const body = rowMatch[2] ?? "";
      const declared = Number(rowAttrs.match(/\br="(\d+)"/)?.[1] ?? "");
      const rowNumber = Number.isInteger(declared) && declared > 0 ? declared - 1 : nextRow;
      if (rowNumber >= MAX_IMPORT_ROWS) return fail("This file has more than 10,000 rows.");
      const rowHidden = flagHidden(rowAttrs);
      if (rowHidden) {
        hiddenRows += 1;
        hiddenRowIndexes.push(rowNumber);
      }
      const row: string[] = [];
      const meta: CellMeta[] = [];
      let nextColumn = 0;
      for (const cellMatch of body.matchAll(/<(?:[\w]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?c>)/g)) {
        const attrs = cellMatch[1] ?? "";
        const cellBody = cellMatch[2] ?? "";
        const ref = attrs.match(/\br="([^"]+)"/)?.[1] ?? "";
        const column = ref ? columnIndex(ref) : nextColumn;
        const cellRow = ref ? rowIndex(ref) : rowNumber;
        if (column < 0 || cellRow < 0) continue;
        if (column >= MAX_IMPORT_COLUMNS) return fail("This file has more than 256 columns.");
        const parsed = cellValue(`<c ${attrs}>${cellBody}</c>`, strings, styles, rowHidden, hiddenCols.has(column), date1904);
        if (parsed.missingFormula) missingFormula = true;
        if (parsed.value.length > MAX_IMPORT_CELL_CHARS) return fail("A cell is longer than 16 KB.");
        while (row.length <= column) {
          const padIndex = row.length;
          row.push("");
          meta.push({
            text: "",
            kind: "blank",
            formula: false,
            hidden: rowHidden || hiddenCols.has(padIndex),
            rowHidden,
            columnHidden: hiddenCols.has(padIndex),
          });
        }
        row[column] = parsed.value;
        meta[column] = parsed.meta;
        nextColumn = column + 1;
        cellCount += 1;
        if (cellCount > MAX_IMPORT_CELLS) return fail("This file has more than 100,000 cells.");
      }
      placeRow(grid, rowNumber, row);
      placeMeta(cells, rowNumber, meta);
      nextRow = Math.max(nextRow, rowNumber + 1);
      if (grid.length > MAX_IMPORT_ROWS) return fail("This file has more than 10,000 rows.");
    }
    if (!grid.length) return fail("That file has no rows.");
    const usedWidth = Math.max(0, ...grid.map((row) => row.length), ...[...hiddenCols].map((column) => column + 1));
    const visibleHiddenColumns = [...hiddenCols].filter((column) => column < Math.min(MAX_IMPORT_COLUMNS, Math.max(usedWidth, 1))).sort((a, b) => a - b);
    const visibility: SheetVisibility = {
      hiddenRows: hiddenRowIndexes,
      hiddenColumns: visibleHiddenColumns,
    };
    const exclusions: SheetExclusions = {
      hiddenRows,
      hiddenColumns: visibleHiddenColumns.length,
      hiddenSheets: sheets.filter((item) => item.hidden).length,
      skippedHiddenFirst: sheets[0]?.hidden ? sheets[0].name : null,
      readSheet: chosen.name,
    };
    const notes = [XLSX_NOTE];
    if (missingFormula) notes.push("A formula with no stored value was left blank.");
    if (exclusions.skippedHiddenFirst && chosen.name) {
      notes.push(`The first sheet is hidden, so ${chosen.name} was read.`);
    }
    if (hiddenRows) notes.push(`${hiddenRows} hidden ${hiddenRows === 1 ? "row was" : "rows were"} left out.`);
    if (visibleHiddenColumns.length) notes.push(`${visibleHiddenColumns.length} hidden ${visibleHiddenColumns.length === 1 ? "column was" : "columns were"} left out.`);
    return {
      ok: true,
      grid,
      note: notes.join(" "),
      cells,
      sheets: sheets.map(({ name, hidden, index }) => ({ name, hidden, index })),
      exclusions,
      visibility,
      needsSheetChoice: visible.length > 1 && requested == null,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "timeout") return fail("This sheet took too long to read.");
    return fail(`This workbook could not be read. ${EXPORT_CSV}`);
  }
}

export function looksLikeXlsx(bytes: Uint8Array) {
  return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

export function looksLikeXls(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}
