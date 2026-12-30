import {
  applicationLike,
  cad,
  classifyColumns,
  statusPresence,
  weekdayNumber,
  type ColumnOverrides,
} from "@/lib/imports/classify";
import { headerKey } from "@/lib/imports/normalize";
import { menuProtected } from "@/lib/imports/prices";
import { HARD_HEADER, SOFT_HEADER, type ImportKind } from "@/lib/imports/registry";
import type { CellGrid, TableRange } from "@/lib/imports/regions";

export const FIELD_LABEL: Record<string, string> = {
  vendorCandidate: "Business name",
  marketCandidate: "Market name",
  statusFilter: "Status",
  stall: "Stall label",
  days: "Weekly days",
  item: "Item name",
  section: "Menu section",
  description: "Description",
  season: "Season",
  variantHint: "Size",
  sourceKey: "Item code",
  retail: "Price",
  name: "Name",
  about: "Public description",
  website: "Website",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  weekday: "Weekday",
  opens: "Opens",
  closes: "Closes",
  start: "Season start",
  end: "Season end",
};

const FIELD_ROLE: Record<string, string> = {
  vendorCandidate: "the business name",
  marketCandidate: "the market name",
  statusFilter: "the status",
  stall: "the stall",
  days: "the weekly days",
  item: "the item name",
  section: "the menu section",
  description: "the description",
  season: "the season",
  variantHint: "the size",
  sourceKey: "the item code",
  retail: "the price",
  name: "the name",
  about: "the description",
  website: "the website",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  weekday: "the weekday",
  opens: "the opening time",
  closes: "the closing time",
  start: "the season start",
  end: "the season end",
};

export type ColumnChoice = { index: number; label: string };

export type ColumnPicture = {
  using: string[];
  leftOut: string[];
  unused: { index: number; label: string; hint?: string }[];
  conflicts: { field: string; role: string; choices: ColumnChoice[] }[];
  retailIndex: number | null;
  hasName: boolean;
};

const EMPTY_PICTURE: ColumnPicture = {
  using: [],
  leftOut: [],
  unused: [],
  conflicts: [],
  retailIndex: null,
  hasName: false,
};

export function joinAnd(items: readonly string[]) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

export function sheetSummary(using: readonly string[], range: TableRange) {
  const rows =
    range.firstRow === range.lastRow
      ? `Row ${range.firstRow + 1}.`
      : `Rows ${range.firstRow + 1} to ${range.lastRow + 1}.`;
  if (!using.length) return `The columns need a look. ${rows}`;
  return `Using ${joinAnd(using)}. ${rows}`;
}

export function leftOutSentence(labels: readonly string[]) {
  if (labels.length === 0) return "";
  if (labels.length === 1) return `${labels[0]} was left out.`;
  return `${joinAnd(labels)} were left out.`;
}

export function unusedSentence(labels: readonly string[]) {
  if (labels.length === 0) return "";
  if (labels.length === 1) return `${labels[0]} was not used.`;
  return `${joinAnd(labels)} were not used.`;
}

export function rangeSentence(range: TableRange, noun: "vendors" | "items") {
  const header = `Header on row ${range.headerRow + 1}`;
  const body =
    range.firstRow === range.lastRow
      ? `${noun} on row ${range.firstRow + 1}`
      : `${noun} from row ${range.firstRow + 1} to row ${range.lastRow + 1}`;
  return `${header}, ${body}.`;
}

export function conflictQuestion(labels: readonly string[], role: string) {
  const names = joinAnd(labels);
  return labels.length === 2
    ? `${names} both look like ${role}. Which one should we use?`
    : `${names} look like ${role}. Which one should we use?`;
}

export function fieldRole(field: string) {
  return FIELD_ROLE[field] ?? "the same thing";
}

function headerLabel(header: readonly string[], index: number) {
  const label = header[index]?.trim();
  return label || `Column ${index + 1}`;
}

function columnFilled(grid: CellGrid, range: TableRange, index: number, label: string, hiddenRows?: ReadonlySet<number>) {
  if (label !== `Column ${index + 1}`) return true;
  for (let row = range.firstRow; row <= range.lastRow; row += 1) {
    if (hiddenRows?.has(row)) continue;
    if ((grid[row]?.[index] ?? "").trim()) return true;
  }
  return false;
}

export function columnPicture(
  kind: ImportKind,
  grid: CellGrid,
  range: TableRange | null,
  overrides?: ColumnOverrides,
  visibility?: { hiddenRows?: number[]; hiddenColumns: number[] },
): ColumnPicture {
  if (!range) return EMPTY_PICTURE;
  const hiddenColumns = new Set(visibility?.hiddenColumns ?? []);
  const hiddenRows = new Set(visibility?.hiddenRows ?? []);
  const header = [...(grid[range.headerRow] ?? [])];
  while (header.length <= range.lastColumn) header.push("");
  const columns = classifyColumns(kind, header, {
    skip: [...(overrides?.skip ?? []), ...hiddenColumns],
    fields: overrides?.fields,
  }, {
    grid,
    firstRow: range.firstRow,
    lastRow: range.lastRow,
    hiddenRows: visibility?.hiddenRows,
    hiddenColumns,
  }).filter((column) => column.index >= range.firstColumn && column.index <= range.lastColumn && !hiddenColumns.has(column.index));
  const hasDays = columns.some((column) => column.field === "days" && column.action !== "skip" && column.action !== "collision");
  const dayColumns = columns.filter(
    (column) => column.action === "unmapped" && !column.field && weekdayNumber(header[column.index] ?? "") != null,
  );
  const useMarks = !hasDays && dayColumns.length >= 1;
  const dayIndexes = new Set(useMarks ? dayColumns.map((column) => column.index) : []);
  const skipped = new Set(overrides?.skip ?? []);
  const using: string[] = [];
  const leftOut: string[] = [];
  const unused: ColumnPicture["unused"] = [];
  const conflictMap = new Map<string, ColumnChoice[]>();
  let hasName = false;
  let retailIndex: number | null = null;

  for (const column of columns) {
    const label = headerLabel(header, column.index);
    if (column.action === "collision" && column.collision) {
      const list = conflictMap.get(column.collision) ?? [];
      list.push({ index: column.index, label });
      conflictMap.set(column.collision, list);
      continue;
    }
    if (column.field === "retail" && column.action === "review") retailIndex = column.index;
    if (column.field === "vendorCandidate" || column.field === "item" || column.field === "name") hasName = true;
    if (dayIndexes.has(column.index)) {
      using.push(label);
      continue;
    }
    if (column.field && column.action !== "skip" && column.action !== "unmapped") {
      using.push(label);
      continue;
    }
    if (column.action === "skip") {
      const key = headerKey(header[column.index] ?? "");
      const privateHeader = Boolean(key && (HARD_HEADER.test(key) || SOFT_HEADER.test(key)));
      if (privateHeader) {
        if (!leftOut.includes(label)) leftOut.push(label);
        continue;
      }
      if (skipped.has(column.index) && columnFilled(grid, range, column.index, label, hiddenRows)) {
        unused.push({ index: column.index, label });
      }
      continue;
    }
    if (column.action === "unmapped" && columnFilled(grid, range, column.index, label, hiddenRows)) {
      unused.push({ index: column.index, label, hint: column.hint });
    }
  }

  return {
    using,
    leftOut,
    unused,
    conflicts: [...conflictMap.entries()].map(([field, choices]) => ({
      field,
      role: fieldRole(field),
      choices,
    })),
    retailIndex,
    hasName,
  };
}

/** A decision column is an application list. A plain weekly list is who is coming. Mixed sheets ask. */
export function inferMarketPurpose(grid: CellGrid, range: TableRange | null, inactive: Iterable<number> = []): "applications" | "confirmed-roster" | "ask" {
  if (!range) return "ask";
  const header = grid[range.headerRow] ?? [];
  const off = [...inactive];
  header.forEach((_, index) => {
    if (index < range.firstColumn || index > range.lastColumn) off.push(index);
  });
  const presence = statusPresence(header, off);
  if (presence === "resolved") return "applications";
  if (presence === "absent" && !applicationLike(header)) return "confirmed-roster";
  return "ask";
}

/**
 * Use one locale when every readable amount belongs to it.
 * Amounts that fit both, or neither, leave the choice open.
 * A blank cell is ignored. A value that fits neither does not override a clear amount.
 */
export function inferPriceLocale(
  grid: CellGrid,
  range: TableRange | null,
  column: number | null,
  visibility?: { hiddenRows?: number[]; hiddenColumns?: number[] },
): "en-CA" | "fr-CA" | null {
  if (!range || column == null) return null;
  if (visibility?.hiddenColumns?.includes(column)) return null;
  const hiddenRows = new Set(visibility?.hiddenRows ?? []);
  let enOnly = 0;
  let frOnly = 0;
  for (let row = range.firstRow; row <= range.lastRow; row += 1) {
    if (hiddenRows.has(row)) continue;
    const value = (grid[row]?.[column] ?? "").trim();
    if (!value) continue;
    const en = cad(value, "en-CA") != null;
    const fr = cad(value, "fr-CA") != null;
    if (en && !fr) enOnly += 1;
    else if (fr && !en) frOnly += 1;
  }
  if (enOnly > 0 && frOnly === 0) return "en-CA";
  if (frOnly > 0 && enOnly === 0) return "fr-CA";
  return null;
}

export function priceChangeAllowed(item: { forSale: boolean; containsAlcohol: boolean; productCategory: string | null }) {
  return !menuProtected(item);
}
