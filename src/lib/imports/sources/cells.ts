export type CellKind =
  | "plain"
  | "percent"
  | "fraction"
  | "scientific"
  | "date"
  | "time"
  | "boolean"
  | "error"
  | "formula"
  | "blank";

export type CellMeta = {
  text: string;
  kind: CellKind;
  formula: boolean;
  hidden: boolean;
  rowHidden: boolean;
  columnHidden: boolean;
};

export type SheetInfo = {
  name: string;
  hidden: boolean;
  index: number;
};

export type SheetVisibility = {
  hiddenRows: number[];
  hiddenColumns: number[];
};

export type SheetExclusions = {
  hiddenRows: number;
  hiddenColumns: number;
  hiddenSheets: number;
  skippedHiddenFirst: string | null;
  readSheet: string | null;
};

export function plainCell(text: string): CellMeta {
  return {
    text,
    kind: text.trim() ? "plain" : "blank",
    formula: false,
    hidden: false,
    rowHidden: false,
    columnHidden: false,
  };
}

export function blankHiddenCells(
  grid: string[][],
  visibility?: SheetVisibility,
): string[][] {
  if (!visibility) return grid;
  const hiddenRows = new Set(visibility.hiddenRows);
  const hiddenColumns = new Set(visibility.hiddenColumns);
  if (hiddenRows.size === 0 && hiddenColumns.size === 0) return grid;
  return grid.map((row, rowIndex) =>
    row.map((value, columnIndex) => (hiddenRows.has(rowIndex) || hiddenColumns.has(columnIndex) ? "" : value)),
  );
}

export function visibilityFromCells(cells: readonly (readonly CellMeta[])[] | undefined): SheetVisibility {
  const hiddenRows = new Set<number>();
  const hiddenColumns = new Set<number>();
  cells?.forEach((row, rowIndex) => {
    row?.forEach((cell, columnIndex) => {
      if (cell?.rowHidden) hiddenRows.add(rowIndex);
      if (cell?.columnHidden) hiddenColumns.add(columnIndex);
    });
  });
  return { hiddenRows: [...hiddenRows], hiddenColumns: [...hiddenColumns] };
}

export function unsafePriceKind(kind: CellKind | undefined) {
  return kind === "percent" || kind === "fraction" || kind === "scientific" || kind === "date" || kind === "time" || kind === "boolean" || kind === "error";
}

export function unsafePriceReason(kind: CellKind | undefined) {
  if (kind === "percent") return "This cell is a percentage, so it was not read as a price.";
  if (kind === "fraction") return "This cell is a fraction, so it was not read as a price.";
  if (kind === "scientific") return "This cell uses scientific notation, so it was not read as a price.";
  if (kind === "date" || kind === "time") return "This cell is a date or time, so it was not read as a price.";
  if (kind === "boolean") return "This cell is yes or no, so it was not read as a price.";
  if (kind === "error") return "This cell has an error, so it was not read as a price.";
  return null;
}
