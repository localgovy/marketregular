import Papa from "papaparse";
import { displayCell } from "@/lib/imports/normalize";
import type { CellMeta, SheetExclusions, SheetInfo, SheetVisibility } from "@/lib/imports/sources/cells";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CELL_CHARS,
  MAX_IMPORT_CELLS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_MS,
  MAX_IMPORT_ROWS,
  TEXT_EXPORT_NOTE,
} from "@/lib/imports/sources/limits";

export type DelimitedGrid = {
  ok: true;
  grid: string[][];
  note: string;
  cells?: CellMeta[][];
  sheets?: SheetInfo[];
  exclusions?: SheetExclusions;
  visibility?: SheetVisibility;
  needsSheetChoice?: boolean;
};

export type DelimitedFailure = {
  ok: false;
  error: string;
};

export type DelimitedResult = DelimitedGrid | DelimitedFailure;

function lineVotes(line: string) {
  let quote = false;
  let comma = 0;
  let semicolon = 0;
  let tab = 0;
  for (const char of line) {
    if (char === '"') {
      quote = !quote;
      continue;
    }
    if (quote) continue;
    if (char === ",") comma += 1;
    else if (char === ";") semicolon += 1;
    else if (char === "\t") tab += 1;
  }
  return { comma, semicolon, tab };
}

/** Majority vote after a leading title. A tie refuses the file instead of guessing. */
function sniffDelimiter(text: string): "," | ";" | "\t" | "tie" | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20);
  let start = 0;
  while (start < lines.length) {
    const counts = lineVotes(lines[start] ?? "");
    if (counts.comma + counts.semicolon + counts.tab > 0) break;
    start += 1;
  }
  const votes = { comma: 0, semicolon: 0, tab: 0 };
  let sawComma = false;
  let sawSemicolon = false;
  let sawTab = false;
  for (const line of lines.slice(start)) {
    const counts = lineVotes(line);
    if (counts.comma > 0) sawComma = true;
    if (counts.semicolon > 0) sawSemicolon = true;
    if (counts.tab > 0) sawTab = true;
    const best = Math.max(counts.comma, counts.semicolon, counts.tab);
    if (best === 0) continue;
    const winners = (["comma", "semicolon", "tab"] as const).filter((name) => counts[name] === best);
    if (winners.length !== 1) continue;
    votes[winners[0]!] += 1;
  }
  const best = Math.max(votes.comma, votes.semicolon, votes.tab);
  if (best === 0) {
    const kinds = [sawComma, sawSemicolon, sawTab].filter(Boolean).length;
    return kinds > 1 ? "tie" : undefined;
  }
  const winners = (["comma", "semicolon", "tab"] as const).filter((name) => votes[name] === best);
  if (winners.length !== 1) return "tie";
  if (winners[0] === "comma") return ",";
  if (winners[0] === "semicolon") return ";";
  return "\t";
}

function brokenQuote(errors: Papa.ParseError[]) {
  return errors.some((error) => error.type === "Quotes" || error.code === "MissingQuotes" || error.code === "InvalidQuotes");
}

/** UTF-8 first. UTF-16 when a BOM is present. Windows-1252 only when the bytes are not valid UTF-8. */
export function decodeImportText(bytes: Uint8Array) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), windows: false };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), windows: false };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), windows: false };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), windows: true };
  }
}

function splitFrenchDecimals(grid: string[][], delimiter: "," | ";" | "\t" | undefined) {
  if (delimiter !== ",") return false;
  const width = grid[0]?.length ?? 0;
  if (width < 2) return false;
  return grid.slice(1).some((row) => {
    if (row.length <= width) return false;
    return row.some((cell) => /^\d{1,2}(?:\s*\$)?$/.test(cell.trim()));
  });
}

/** Quoted CSV, TSV, or semicolon text. Values stay strings. Oversized input is rejected, never cut down. */
export function parseDelimited(text: string, now = () => Date.now()): DelimitedResult {
  if (text.includes("\u0000")) {
    return { ok: false, error: "This is not a text file. Copy the visible cells, or export a CSV." };
  }
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_IMPORT_BYTES) return { ok: false, error: "This file is larger than 5 MB." };
  const started = now();
  const grid: string[][] = [];
  let cells = 0;
  let failed: string | null = null;
  const source = text.replace(/^\uFEFF/, "");
  const delimiter = sniffDelimiter(source);
  if (delimiter === "tie") {
    return { ok: false, error: "This file mixes commas and semicolons. Save it as CSV, or copy the cells." };
  }
  Papa.parse<string[]>(source, {
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    worker: false,
    ...(delimiter ? { delimiter } : {}),
    step(result, parser) {
      if (now() - started > MAX_IMPORT_MS) {
        failed = "This sheet took too long to read.";
        parser.abort();
        return;
      }
      if (brokenQuote(result.errors)) {
        failed = "A quoted row in this file is broken.";
        parser.abort();
        return;
      }
      const values = (Array.isArray(result.data) ? result.data : []).map((value) => displayCell(value));
      if (values.length > MAX_IMPORT_COLUMNS) {
        failed = "This file has more than 256 columns.";
        parser.abort();
        return;
      }
      if (grid.length >= MAX_IMPORT_ROWS) {
        failed = "This file has more than 10,000 rows.";
        parser.abort();
        return;
      }
      for (const value of values) {
        if (value.length > MAX_IMPORT_CELL_CHARS) {
          failed = "A cell is longer than 16 KB.";
          parser.abort();
          return;
        }
      }
      cells += Math.max(values.length, 1);
      if (cells > MAX_IMPORT_CELLS) {
        failed = "This file has more than 100,000 cells.";
        parser.abort();
        return;
      }
      grid.push(values);
    },
  });
  if (failed) return { ok: false, error: failed };
  if (!grid.length) return { ok: false, error: "That file has no rows." };
  if (splitFrenchDecimals(grid, delimiter)) {
    return { ok: false, error: "This file splits French amounts on commas. Save it with semicolons, or copy the cells." };
  }
  return { ok: true, grid, note: TEXT_EXPORT_NOTE };
}
