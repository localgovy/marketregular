import { foldLabel, headerKey } from "@/lib/imports/normalize";
import { DESTINATIONS, HEADER_CANDIDATES } from "@/lib/imports/registry";

export type CellGrid = string[][];

export type TableRange = {
  headerRow: number;
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
};

const TOTAL = /^(?:total|totals|subtotal|grand total|sous total|somme|total general)$/;

const BIND_ALIASES = new Set(Object.values(DESTINATIONS).flatMap((fields) => Object.values(fields).flat()));
const SIGNALS = new Set<string>([...BIND_ALIASES, ...HEADER_CANDIDATES]);

const LABEL_VALUE = "This sheet lists a label beside each value, so it was not read as rows.";

function occupied(row: readonly string[] | undefined) {
  const indexes: number[] = [];
  (row ?? []).forEach((cell, index) => {
    if (cell.trim()) indexes.push(index);
  });
  return indexes;
}

export function isTotalLabel(value: string) {
  return TOTAL.test(foldLabel(value));
}

function signalKeys(cell: string) {
  const parts = cell.split(/\s*\/\s*/);
  const bits = parts.length === 2 && parts[0]?.trim() && parts[1]?.trim() ? parts : [cell];
  return bits.map((bit) => headerKey(bit)).filter(Boolean);
}

const CURRENCY_VALUE = /^(?:cad|usd|eur|gbp|aud|nzd)$/;

function isSignal(cell: string) {
  return signalKeys(cell).some((key) => SIGNALS.has(key) && !CURRENCY_VALUE.test(key));
}

function headerScore(row: readonly string[]) {
  const cells = occupied(row);
  if (cells.length < 2) return 0;
  let known = 0;
  for (const index of cells) {
    if (isSignal(row[index] ?? "")) known += 1;
  }
  return known > 0 ? known * 10 + cells.length : 0;
}

function headerSignature(row: readonly string[]) {
  const parts: string[] = [];
  for (let index = 0; index < row.length; index += 1) parts.push(foldLabel(row[index] ?? ""));
  while (parts.length > 0 && parts[parts.length - 1] === "") parts.pop();
  return parts.join("\0");
}

export function sameHeaderRow(header: readonly string[], row: readonly string[]) {
  const signature = headerSignature(header);
  return signature.length > 0 && signature === headerSignature(row);
}

function occupiedExtent(grid: CellGrid) {
  return grid.reduce((max, row) => {
    const cells = occupied(row);
    return Math.max(max, cells.length ? cells[cells.length - 1]! + 1 : 0);
  }, 0);
}

/** transpose when every label is a known alias. abstain when most labels are known. */
export function inspectVertical(grid: CellGrid): "transpose" | "abstain" | null {
  const rows = grid.filter((row) => occupied(row).length > 0);
  if (rows.length < 2 || occupiedExtent(grid) !== 2) return null;
  if (rows.some((row) => occupied(row)[0] !== 0)) return null;
  const labels = rows.map((row) => row[0] ?? "");
  const keys = labels.map((label) => headerKey(label));
  if (keys.some((key) => !key)) return null;
  const known = keys.filter((key) => SIGNALS.has(key)).length;
  if (known * 2 <= keys.length) return null;
  const unique = new Set(keys).size === keys.length;
  if (unique && keys.every((key) => BIND_ALIASES.has(key))) return "transpose";
  return "abstain";
}

function transposePairs(grid: CellGrid): CellGrid {
  const rows = grid.filter((row) => occupied(row).length > 0);
  return [rows.map((row) => row[0] ?? ""), rows.map((row) => row[1] ?? "")];
}

export type RangeSuggestion =
  | { ok: true; range: TableRange; warnings: string[] }
  | { ok: false; abstain: string };

/** Suggest one rectangular block. Mixed blocks and missing headers abstain. */
export function suggestRange(grid: CellGrid): RangeSuggestion {
  if (!grid.length) return { ok: false, abstain: "Paste a header row and the rows beneath it." };
  if (inspectVertical(grid)) return { ok: false, abstain: LABEL_VALUE };
  const scored = grid
    .map((row, index) => ({ index, score: headerScore(row) }))
    .filter((row) => row.score > 0);
  if (!scored.length) return { ok: false, abstain: "Choose the header row. The first column is not used." };
  const best = Math.max(...scored.map((row) => row.score));
  const winners = scored.filter((row) => row.score === best);
  const winnerSig = headerSignature(grid[winners[0]!.index] ?? []);
  if (winners.length !== 1 && winners.some((row) => headerSignature(grid[row.index] ?? []) !== winnerSig)) {
    return { ok: false, abstain: "This sheet has more than one header row." };
  }
  const headerRow = winners[0]!.index;
  const headerSig = headerSignature(grid[headerRow] ?? []);
  const later = scored.filter((row) => row.index > headerRow + 1 && headerSignature(grid[row.index] ?? []) !== headerSig);
  if (later.length) return { ok: false, abstain: "This sheet mixes more than one block." };

  const columns = occupied(grid[headerRow]);
  for (let index = 1; index < columns.length; index += 1) {
    if (columns[index]! > columns[index - 1]! + 1) {
      return { ok: false, abstain: "This sheet has two blocks side by side." };
    }
  }
  const firstColumn = columns[0] ?? 0;
  const lastColumn = columns[columns.length - 1] ?? firstColumn;
  let lastRow = headerRow;
  let gap = false;
  let blankRun = 0;
  let cutRow: number | null = null;
  let totalCut: number | null = null;
  for (let row = headerRow + 1; row < grid.length; row += 1) {
    if (sameHeaderRow(grid[headerRow] ?? [], grid[row] ?? [])) {
      blankRun = 0;
      continue;
    }
    const cells = occupied(grid[row]).filter((index) => index >= firstColumn && index <= lastColumn);
    if (!cells.length) {
      blankRun += 1;
      if (blankRun >= 2 && lastRow > headerRow) {
        const rest = grid.slice(row).some((line) =>
          occupied(line).some((index) => index >= firstColumn && index <= lastColumn),
        );
        if (rest) cutRow = lastRow;
        break;
      }
      continue;
    }
    if (blankRun === 1 && lastRow > headerRow) gap = true;
    blankRun = 0;
    const lead = foldLabel(grid[row]?.[cells[0]!] ?? "");
    if (TOTAL.test(lead)) {
      totalCut = lastRow;
      break;
    }
    lastRow = row;
  }
  if (lastRow <= headerRow) return { ok: false, abstain: "There are no rows under that header." };
  const warnings = [
    ...(gap ? ["There is a gap in this block. Empty rows are left out and nothing is removed."] : []),
    ...(cutRow != null ? [`Rows below row ${cutRow + 1} were left out.`] : []),
    ...(totalCut != null && totalCut > headerRow ? [`Rows below row ${totalCut + 1} were left out.`] : []),
  ];
  return {
    ok: true,
    range: { headerRow, firstRow: headerRow + 1, lastRow, firstColumn, lastColumn },
    warnings,
  };
}

export function presentGrid(grid: CellGrid): { grid: CellGrid; suggestion: RangeSuggestion } {
  if (inspectVertical(grid) === "transpose") {
    const next = transposePairs(grid);
    return { grid: next, suggestion: suggestRange(next) };
  }
  return { grid, suggestion: suggestRange(grid) };
}
