import { foldLabel, headerKey } from "@/lib/imports/normalize";
import { DESTINATIONS, HEADER_CANDIDATES } from "@/lib/imports/registry";
import { plainCell, type CellMeta, type SheetVisibility } from "@/lib/imports/sources/cells";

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

function occupied(row: readonly string[] | undefined, hiddenColumns?: ReadonlySet<number>) {
  const indexes: number[] = [];
  (row ?? []).forEach((cell, index) => {
    if (hiddenColumns?.has(index)) return;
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

function headerScore(row: readonly string[], hiddenColumns?: ReadonlySet<number>) {
  const cells = occupied(row, hiddenColumns);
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

function visibleColumns(grid: CellGrid, hiddenColumns?: ReadonlySet<number>) {
  const indexes = new Set<number>();
  for (const row of grid) {
    for (const index of occupied(row, hiddenColumns)) indexes.add(index);
  }
  return [...indexes].sort((left, right) => left - right);
}

/** Label/value pair. A hidden value column still belongs to the pair; extra hidden columns do not. */
function verticalPairColumns(grid: CellGrid, hiddenColumns?: ReadonlySet<number>) {
  const visible = visibleColumns(grid, hiddenColumns);
  if (visible.length === 2) return visible;
  if (visible.length !== 1) return visible;
  const label = visible[0]!;
  const neighbour = [...(hiddenColumns ?? [])].find((column) => column === label + 1 || column === label - 1);
  if (neighbour == null) return visible;
  return [Math.min(label, neighbour), Math.max(label, neighbour)];
}

function hiddenSets(visibility?: SheetVisibility) {
  return {
    hiddenRows: new Set(visibility?.hiddenRows ?? []),
    hiddenColumns: new Set(visibility?.hiddenColumns ?? []),
  };
}

function onlyHiddenGap(from: number, to: number, hiddenColumns: ReadonlySet<number>) {
  for (let index = from + 1; index < to; index += 1) {
    if (!hiddenColumns.has(index)) return false;
  }
  return true;
}

/** After a two-column transpose, hidden source columns become hidden rows and hidden source rows become hidden columns. */
export function remapVisibilityAfterTranspose(grid: CellGrid, visibility?: SheetVisibility): SheetVisibility {
  const { hiddenColumns: sourceHidden } = hiddenSets(visibility);
  const columns = verticalPairColumns(grid, sourceHidden);
  const occupiedIndexes = grid.flatMap((row, index) => (occupied(row).length > 0 ? [index] : []));
  const hiddenRows = new Set<number>();
  const hiddenColumns = new Set<number>();
  for (const column of visibility?.hiddenColumns ?? []) {
    const next = columns.indexOf(column);
    if (next >= 0) hiddenRows.add(next);
  }
  for (const row of visibility?.hiddenRows ?? []) {
    const next = occupiedIndexes.indexOf(row);
    if (next >= 0) hiddenColumns.add(next);
  }
  return { hiddenRows: [...hiddenRows], hiddenColumns: [...hiddenColumns] };
}

/** transpose when every label is a known alias. abstain when most labels are known. */
export function inspectVertical(grid: CellGrid, visibility?: SheetVisibility): "transpose" | "abstain" | null {
  const hiddenColumns = new Set(visibility?.hiddenColumns ?? []);
  const columns = verticalPairColumns(grid, hiddenColumns);
  const rows = grid.filter((row) => occupied(row).length > 0);
  if (rows.length < 2 || columns.length !== 2) return null;
  if (rows.some((row) => (row[columns[0]!] ?? "").trim() === "")) return null;
  const labels = rows.map((row) => row[columns[0]!] ?? "");
  const keys = labels.map((label) => headerKey(label));
  if (keys.some((key) => !key)) return null;
  const known = keys.filter((key) => SIGNALS.has(key)).length;
  if (known * 2 <= keys.length) return null;
  const unique = new Set(keys).size === keys.length;
  if (unique && keys.every((key) => BIND_ALIASES.has(key))) return "transpose";
  return "abstain";
}

function occupiedIndexes(grid: CellGrid) {
  return grid.flatMap((row, index) => (occupied(row).length > 0 ? [index] : []));
}

function transposePairs(grid: CellGrid, visibility?: SheetVisibility): CellGrid {
  const hiddenColumns = new Set(visibility?.hiddenColumns ?? []);
  const columns = verticalPairColumns(grid, hiddenColumns);
  const rows = occupiedIndexes(grid).map((index) => grid[index] ?? []);
  return [rows.map((row) => row[columns[0]!] ?? ""), rows.map((row) => row[columns[1]!] ?? "")];
}

function transposeMeta(grid: CellGrid, cells?: readonly (readonly CellMeta[])[], visibility?: SheetVisibility) {
  if (!cells) return undefined;
  const hiddenColumns = new Set(visibility?.hiddenColumns ?? []);
  const columns = verticalPairColumns(grid, hiddenColumns);
  const indexes = occupiedIndexes(grid);
  return [
    indexes.map((index) => cells[index]?.[columns[0]!] ?? plainCell(grid[index]?.[columns[0]!] ?? "")),
    indexes.map((index) => cells[index]?.[columns[1]!] ?? plainCell(grid[index]?.[columns[1]!] ?? "")),
  ];
}

export type RangeSuggestion =
  | { ok: true; range: TableRange; warnings: string[] }
  | { ok: false; abstain: string };

/** Suggest one rectangular block. Mixed blocks and missing headers abstain. */
export function suggestRange(grid: CellGrid, visibility?: SheetVisibility): RangeSuggestion {
  if (!grid.length) return { ok: false, abstain: "Paste a header row and the rows beneath it." };
  if (inspectVertical(grid, visibility)) return { ok: false, abstain: LABEL_VALUE };
  const { hiddenRows, hiddenColumns } = hiddenSets(visibility);
  const scored = grid
    .map((row, index) => ({ index, score: hiddenRows.has(index) ? 0 : headerScore(row, hiddenColumns) }))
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

  const columns = occupied(grid[headerRow], hiddenColumns);
  for (let index = 1; index < columns.length; index += 1) {
    if (columns[index]! > columns[index - 1]! + 1 && !onlyHiddenGap(columns[index - 1]!, columns[index]!, hiddenColumns)) {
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
    if (hiddenRows.has(row)) continue;
    if (sameHeaderRow(grid[headerRow] ?? [], grid[row] ?? [])) {
      blankRun = 0;
      continue;
    }
    const cells = occupied(grid[row], hiddenColumns).filter((index) => index >= firstColumn && index <= lastColumn);
    if (!cells.length) {
      blankRun += 1;
      if (blankRun >= 2 && lastRow > headerRow) {
        const rest = grid.slice(row).some((line, offset) =>
          !hiddenRows.has(row + offset) && occupied(line, hiddenColumns).some((index) => index >= firstColumn && index <= lastColumn),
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

export function presentGrid(
  grid: CellGrid,
  visibility?: SheetVisibility,
  cells?: readonly (readonly CellMeta[])[],
): { grid: CellGrid; suggestion: RangeSuggestion; visibility: SheetVisibility; cells?: CellMeta[][] } {
  const source = visibility ?? { hiddenRows: [], hiddenColumns: [] };
  if (inspectVertical(grid, source) === "transpose") {
    const next = transposePairs(grid, source);
    const remapped = remapVisibilityAfterTranspose(grid, source);
    return { grid: next, suggestion: suggestRange(next, remapped), visibility: remapped, cells: transposeMeta(grid, cells, source) };
  }
  return { grid, suggestion: suggestRange(grid, source), visibility: source, cells: cells ? cells.map((row) => [...row]) : undefined };
}
