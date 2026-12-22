import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CELL_CHARS,
  MAX_IMPORT_CELLS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_MS,
  MAX_IMPORT_ROWS,
} from "@/lib/imports/sources/limits";
import type { DelimitedResult } from "@/lib/imports/sources/delimited";

const XLSX_NOTE =
  "Only the first sheet is read. Formulas are not calculated here. Copy just the cells you mean to check.";

const EXPORT_CSV = "Export a CSV, or copy the cells.";

const TWO_DECIMAL_BUILTINS = new Set([2, 4, 7, 8, 39, 40, 41, 42, 43, 44]);
const DATE_BUILTINS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function fail(error: string): DelimitedResult {
  return { ok: false, error };
}

function u16(view: DataView, offset: number) {
  return view.getUint16(offset, true);
}

function u32(view: DataView, offset: number) {
  return view.getUint32(offset, true);
}

async function inflate(bytes: Uint8Array, method: number) {
  if (method === 0) return bytes;
  if (method !== 8) throw new Error("unsupported");
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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

type ZipEntry = { name: string; method: number; flags: number; compressed: number; start: number };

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
    const nameLen = u16(view, offset + 28);
    const extraLen = u16(view, offset + 30);
    const commentLen = u16(view, offset + 32);
    const local = u32(view, offset + 42);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, flags, compressed, start: local });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.start + 30 > bytes.length || u32(view, entry.start) !== 0x04034b50) throw new Error("bad zip");
  const nameLen = u16(view, entry.start + 26);
  const extraLen = u16(view, entry.start + 28);
  const dataStart = entry.start + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressed);
  return inflate(compressed, entry.method);
}

function xmlText(xml: string) {
  return xml
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function sharedStrings(xml: string) {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) => {
    const texts = [...match[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((part) => xmlText(part[1] ?? ""));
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

function firstSheetPath(workbook: string, rels: string) {
  const sheet = workbook.match(/<sheet\b[^>]*r:id="([^"]+)"/);
  if (!sheet?.[1]) return null;
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find((match) => match[0].includes(`Id="${sheet[1]}"`));
  const target = rel?.[0].match(/Target="([^"]+)"/)?.[1];
  if (!target) return null;
  const cleaned = target.replace(/^\//, "");
  return cleaned.startsWith("xl/") ? cleaned : `xl/${cleaned}`;
}

function formatShowsCents(code: string) {
  const bare = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").toLowerCase();
  if (bare.includes("%")) return false;
  if (formatIsDate(code)) return false;
  return /(?:0|#)\.00/.test(bare) || /\.00/.test(bare);
}

function formatIsDate(code: string) {
  const bare = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").toLowerCase();
  if (bare.includes("%")) return false;
  return /(?:yy|yyyy|dd|mmm|mmmm|hh|ss)/.test(bare) || /(?:^|[^a-z])m{1,2}(?:[^a-z]|$)/.test(bare);
}

type CellStyle = { cents: boolean; date: boolean };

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
    const date = DATE_BUILTINS.has(id) || Boolean(code && formatIsDate(code));
    const cents = !date && (TWO_DECIMAL_BUILTINS.has(id) || Boolean(code && formatShowsCents(code)));
    return { cents, date };
  });
}

function excelDate(serial: number) {
  if (!Number.isFinite(serial)) return "";
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
  return new Date(utc).toISOString().slice(0, 10);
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

function cellValue(cell: string, strings: string[], styles: CellStyle[]) {
  const type = cell.match(/\bt="([^"]+)"/)?.[1] ?? "";
  const formula = /<f[\s>]/.test(cell);
  const raw = cell.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
  const inline = cell.match(/<is\b[^>]*>([\s\S]*?)<\/is>/)?.[1];
  if (type === "inlineStr" && inline) return { value: xmlText(inline), missingFormula: false };
  if (type === "s" && raw != null) return { value: strings[Number(raw)] ?? "", missingFormula: false };
  if (type === "b" && raw != null) return { value: raw.trim() === "1" ? "Yes" : "No", missingFormula: false };
  if (type === "d" && raw != null) return { value: xmlText(raw).slice(0, 10), missingFormula: false };
  if (raw != null) {
    const style = Number(cell.match(/\bs="(\d+)"/)?.[1] ?? "");
    const kind = Number.isInteger(style) ? styles[style] : undefined;
    const numeric = type === "" || type === "n";
    if (numeric && kind?.date) return { value: excelDate(Number(raw)), missingFormula: false };
    return { value: numeric ? displayNumber(raw, kind?.cents === true) : xmlText(raw), missingFormula: false };
  }
  if (formula) return { value: "", missingFormula: true };
  return { value: "", missingFormula: false };
}

function placeRow(grid: string[][], rowNumber: number, row: string[]) {
  if (rowNumber < 0) {
    grid.push(row);
    return;
  }
  while (grid.length < rowNumber) grid.push([]);
  grid[rowNumber] = row;
}

/** First worksheet of an xlsx, as text. Formulas are not calculated. */
export async function parseXlsx(buffer: ArrayBuffer, now = () => Date.now()): Promise<DelimitedResult> {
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
  try {
    const workbookEntry = byName.get("xl/workbook.xml");
    const relsEntry = byName.get("xl/_rels/workbook.xml.rels");
    if (!workbookEntry || !relsEntry) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const workbook = new TextDecoder().decode(await readEntry(bytes, workbookEntry));
    const rels = new TextDecoder().decode(await readEntry(bytes, relsEntry));
    const sheetPath = firstSheetPath(workbook, rels);
    const sheetEntry = sheetPath ? byName.get(sheetPath) : undefined;
    if (!sheetEntry) return fail(`This workbook has no readable sheet. ${EXPORT_CSV}`);
    const stringsEntry = byName.get("xl/sharedStrings.xml");
    const strings = stringsEntry ? sharedStrings(new TextDecoder().decode(await readEntry(bytes, stringsEntry))) : [];
    const stylesEntry = byName.get("xl/styles.xml");
    const styles = stylesEntry ? styleKinds(new TextDecoder().decode(await readEntry(bytes, stylesEntry))) : [];
    const sheet = new TextDecoder().decode(await readEntry(bytes, sheetEntry));
    const grid: string[][] = [];
    let cells = 0;
    let missingFormula = false;
    let nextRow = 0;
    for (const rowMatch of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      if (now() - started > MAX_IMPORT_MS) return fail("This sheet took too long to read.");
      if (grid.length >= MAX_IMPORT_ROWS) return fail("This file has more than 10,000 rows.");
      const rowAttrs = rowMatch[1] ?? "";
      const body = rowMatch[2] ?? "";
      const declared = Number(rowAttrs.match(/\br="(\d+)"/)?.[1] ?? "");
      const rowNumber = Number.isInteger(declared) && declared > 0 ? declared - 1 : nextRow;
      const row: string[] = [];
      for (const cellMatch of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cellMatch[1] ?? "";
        const cellBody = cellMatch[2] ?? "";
        const ref = attrs.match(/\br="([^"]+)"/)?.[1] ?? "";
        const column = columnIndex(ref);
        const cellRow = rowIndex(ref);
        if (column < 0 || cellRow < 0) continue;
        if (column >= MAX_IMPORT_COLUMNS) return fail("This file has more than 256 columns.");
        const parsed = cellValue(`<c ${attrs}>${cellBody}</c>`, strings, styles);
        if (parsed.missingFormula) missingFormula = true;
        if (parsed.value.length > MAX_IMPORT_CELL_CHARS) return fail("A cell is longer than 16 KB.");
        while (row.length <= column) row.push("");
        row[column] = parsed.value;
        cells += 1;
        if (cells > MAX_IMPORT_CELLS) return fail("This file has more than 100,000 cells.");
      }
      placeRow(grid, rowNumber, row);
      nextRow = Math.max(nextRow, rowNumber + 1);
      if (grid.length > MAX_IMPORT_ROWS) return fail("This file has more than 10,000 rows.");
    }
    if (!grid.length) return fail("That file has no rows.");
    const note = missingFormula
      ? `${XLSX_NOTE} A formula with no stored value was left blank.`
      : XLSX_NOTE;
    return { ok: true, grid, note };
  } catch {
    return fail(`This workbook could not be read. ${EXPORT_CSV}`);
  }
}

export function looksLikeXlsx(bytes: Uint8Array) {
  return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

export function looksLikeXls(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}
