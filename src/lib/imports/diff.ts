import {
  applicationHeader,
  applicationLike,
  attendanceMark,
  amountOmitsCents,
  cad,
  classifyColumns,
  plainCents,
  collisionMessages,
  columnHintMessage,
  parseRecurringDays,
  rosterEligibility,
  statusPresence,
  weekdayNumber,
  type ClassifiedColumn,
  type ColumnOverrides,
  type RosterOrigin,
} from "@/lib/imports/classify";
import { cellRef, displayCell, foldLabel, headerKey, looksLikeSize, matchKey, menuMatchKey, sizeKey, stallMatchKey } from "@/lib/imports/normalize";
import { extremePriceChange, heldMenuIds, menuProtected, savedFold } from "@/lib/imports/prices";
import { sensitiveCell } from "@/lib/imports/privacy";
import { isTotalLabel, sameHeaderRow, type CellGrid, type TableRange } from "@/lib/imports/regions";
import { DESTINATIONS, type ImportKind } from "@/lib/imports/registry";
import { collectOptionSize, interpretCrossColumns } from "@/lib/imports/cross-column";
import { unsafePriceKind, unsafePriceReason, visibilityFromCells, type CellMeta, type SheetVisibility } from "@/lib/imports/sources/cells";

const RETAIL_HEADERS = new Set<string>([
  ...DESTINATIONS.menu.retail,
  "price",
  "prix",
  "cad",
  "unit price",
  "prix unitaire",
]);

function packSize(value: string) {
  const trimmed = value.trim();
  return looksLikeSize(trimmed) || /^(?:xxs|xs|s|m|l|xl|xxl)$/i.test(trimmed) || /^\d+(?:[.,]\d+)?$/.test(trimmed);
}

function bareSizeAmount(value: string) {
  const trimmed = value.trim().replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(trimmed) ? trimmed : "";
}

function retailHeader(header: string) {
  return RETAIL_HEADERS.has(headerKey(header));
}

export type MenuSnapshotItem = {
  id: string;
  name: string;
  priceCents: number | null;
  forSale: boolean;
  containsAlcohol: boolean;
  productCategory: string | null;
  revision: string;
};

export type RosterSnapshotItem = {
  id: string;
  name: string;
  stall: string | null;
  days: number[];
};

export type ReviewState = "ready" | "review" | "unchanged" | "excluded" | "held";

export type ReviewField = {
  field: string;
  column: number;
  coordinate: string;
  display: string;
};

export type ReviewRow = {
  sourceRow: number;
  coordinate: string;
  state: ReviewState;
  reason: string;
  fields: ReviewField[];
  priceCents: number | null;
  currentCents: number | null;
  weekdays: number[] | null;
  stall: string | null;
  itemName: string | null;
  size: string | null;
  sourceKey: string | null;
  suggestedRecordId: string | null;
  selectedRecordId: string | null;
  publicEffect: string;
  /** Unique ordinary matches may be accepted together. Loose names and large swings stay on their own row. */
  includeInBatch: boolean;
  /** The owner must confirm this row before it can be saved. */
  needsPriceConfirm: boolean;
  /** The sheet name only lines up after matchKey drops words such as "the" or "co". */
  looseMatch: boolean;
  matchReason: string;
  priceSource: string;
  /** The owner must confirm a formula result before it can be saved. */
  needsFormulaConfirm: boolean;
};

export type ReviewResult = {
  abstain: string | null;
  warnings: string[];
  rows: ReviewRow[];
  counts: Record<ReviewState, number>;
  /** Whole-number or cent-labelled prices stay unread until the owner chooses dollars or cents. */
  amountUnitRequired: boolean;
};

export type MoneyUnit = "dollars" | "cents";

const EMPTY_COUNTS: Record<ReviewState, number> = {
  ready: 0,
  review: 0,
  unchanged: 0,
  excluded: 0,
  held: 0,
};

function kindFor(purpose: RosterOrigin | "menu"): ImportKind {
  return purpose === "menu" ? "menu" : "roster";
}

function cell(grid: CellGrid, row: number, column: number) {
  return displayCell(grid[row]?.[column] ?? "");
}

function pushCount(counts: Record<ReviewState, number>, state: ReviewState) {
  counts[state] += 1;
}

function looseMenuMatch(sheetName: string, menuName: string, size?: string | null) {
  const sheet = size ? `${sheetName} ${size}` : sheetName;
  if (!sheet.trim() || foldLabel(sheetName) === foldLabel(menuName) || foldLabel(sheet) === foldLabel(menuName)) return false;
  if (sizeKey(sheet) === sizeKey(menuName) || sizeKey(sheetName) === sizeKey(menuName)) return false;
  const sheetKey = menuMatchKey(sheet);
  return Boolean(sheetKey) && sheetKey === menuMatchKey(menuName);
}

function priceFlags(input: {
  sheetName: string;
  size?: string | null;
  matched: { name: string; priceCents: number | null } | null;
  priceCents: number | null;
  unitBlocked: boolean;
  confirmed: boolean;
  formula: boolean;
}) {
  const loose = input.matched ? looseMenuMatch(input.sheetName, input.matched.name, input.size) : false;
  const extreme = Boolean(
    input.matched && input.priceCents != null && extremePriceChange(input.matched.priceCents, input.priceCents),
  );
  const needsFormulaConfirm = Boolean(input.formula && input.matched && input.priceCents != null && !input.confirmed && !input.unitBlocked);
  return {
    looseMatch: loose,
    needsPriceConfirm: (extreme || input.formula) && !input.confirmed && !input.unitBlocked,
    needsFormulaConfirm,
    includeInBatch: Boolean(
      input.matched && input.priceCents != null && !loose && !extreme && !input.unitBlocked && !input.formula,
    ),
  };
}

function matchReasonFor(sheetName: string, size: string | null, menuName: string) {
  const sheet = size ? `${sheetName} ${size}` : sheetName;
  if (foldLabel(sheetName) === foldLabel(menuName) || foldLabel(sheet) === foldLabel(menuName)) {
    return "Same item and size.";
  }
  const sheetKey = menuMatchKey(sheet);
  const nameKey = menuMatchKey(sheetName);
  const menuKey = menuMatchKey(menuName);
  if (sheetKey === menuKey || nameKey === menuKey) {
    const sheetSize = sizeKey(size || sheetName);
    const menuSize = sizeKey(menuName);
    if (sheetSize && menuSize && sheetSize === menuSize && foldLabel(sheet) !== foldLabel(menuName)) {
      return `Size on the sheet matches ${menuName}.`;
    }
    return "Same item after matching the size.";
  }
  return "";
}

function confirmReason(current: number | null, next: number) {
  if (current == null || current < 1) return "This item has no price yet. Confirm it on this row.";
  if (next > current) return "This price is much higher than the menu. Confirm it on this row.";
  return "This price is much lower than the menu. Confirm it on this row.";
}

type IndexedMenuItem = MenuSnapshotItem & { key: string; fold: string; saved: string };

type MenuIndex = {
  items: IndexedMenuItem[];
  byId: Map<string, IndexedMenuItem>;
  byKey: Map<string, IndexedMenuItem[]>;
  held: Set<string>;
  protectedIds: Set<string>;
};

function buildMenuIndex(records: readonly MenuSnapshotItem[]): MenuIndex {
  const items = records.map((record) => ({
    ...record,
    key: menuMatchKey(record.name),
    fold: foldLabel(record.name),
    saved: savedFold(record.name),
  }));
  const byId = new Map(items.map((item) => [item.id, item]));
  const byKey = new Map<string, IndexedMenuItem[]>();
  for (const item of items) {
    if (!item.key) continue;
    const list = byKey.get(item.key) ?? [];
    list.push(item);
    byKey.set(item.key, list);
  }
  return {
    items,
    byId,
    byKey,
    held: heldMenuIds(records),
    protectedIds: new Set(records.filter((record) => menuProtected(record)).map((record) => record.id)),
  };
}

function namedRecords(index: MenuIndex, key: string) {
  return index.byKey.get(key) ?? [];
}

function ignoredSize(size: string | null) {
  return Boolean(size && ["each", "unit", "regular", "default title"].includes(menuMatchKey(size)));
}

function packedSizeOf(size: string | null) {
  return size && !ignoredSize(size) && packSize(size) ? sizeKey(size) : "";
}

const BARE_SIZE_UNIT = /^(?:kg|g|ml|l|oz|lb)$/;

function bareSizeFitsMenu(menuKey: string, nameKey: string, bare: string) {
  const prefix = `${nameKey} ${bare}`;
  if (menuKey === prefix) return true;
  if (!menuKey.startsWith(`${prefix} `)) return false;
  const next = menuKey.slice(prefix.length + 1).split(" ", 1)[0] ?? "";
  return BARE_SIZE_UNIT.test(next);
}

function menuSizeHits(index: MenuIndex, name: string, size: string | null) {
  const nameKey = menuMatchKey(name);
  if (!nameKey) return [];
  const packedSize = packedSizeOf(size);
  if (!packedSize) return namedRecords(index, nameKey);
  const sizeInName = ` ${nameKey} `.includes(` ${packedSize} `);
  const combinedKey = menuMatchKey(`${name} ${size ?? ""}`);
  const bare = size ? bareSizeAmount(size) : "";
  return index.items.filter((record) => {
    if (record.key === combinedKey || (sizeInName && record.key === nameKey)) return true;
    if (!bare) return false;
    return bareSizeFitsMenu(record.key, nameKey, bare);
  });
}

function menuFitsSize(menuName: string, name: string, size: string | null) {
  if (!packedSizeOf(size)) return true;
  const nameKey = menuMatchKey(name);
  const menuKey = menuMatchKey(menuName);
  const packedSize = packedSizeOf(size);
  const sizeInName = ` ${nameKey} `.includes(` ${packedSize} `);
  if (menuKey === menuMatchKey(`${name} ${size ?? ""}`) || (sizeInName && menuKey === nameKey)) return true;
  const bare = size ? bareSizeAmount(size) : "";
  if (!bare) return false;
  return bareSizeFitsMenu(menuKey, nameKey, bare);
}

function suggestionForMenu(index: MenuIndex, name: string, size: string | null) {
  const hits = menuSizeHits(index, name, size);
  return hits.length === 1 ? hits[0]! : null;
}

function suggestionForRoster(records: readonly RosterSnapshotItem[], name: string, stall: string | null) {
  const wanted = matchKey(name);
  if (!wanted) return null;
  const hits = records.filter((record) => matchKey(record.name) === wanted);
  if (hits.length === 1) return hits[0]!;
  if (hits.length < 2 || !stall?.trim()) return null;
  const stallKey = stallMatchKey(stall);
  const stalls = hits.filter((record) => stallKey && stallMatchKey(record.stall ?? "") === stallKey);
  return stalls.length === 1 ? stalls[0]! : null;
}

function filledValues(grid: CellGrid, row: number, range: TableRange, hiddenColumns?: ReadonlySet<number>) {
  const values: string[] = [];
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) {
    if (hiddenColumns?.has(column)) continue;
    const value = (grid[row]?.[column] ?? "").trim();
    if (value) values.push(value);
  }
  return values;
}

type HeadingCache = { key: string; headings: Set<number> };

const headingCache = new WeakMap<CellGrid, HeadingCache>();

/**
 * A one-cell section label with a real row under it.
 * One pass from the bottom. A later checkbox reuses the set for this grid.
 */
function sectionHeadings(
  grid: CellGrid,
  range: TableRange,
  header: readonly string[],
  names: readonly string[],
  hiddenRows?: ReadonlySet<number>,
  hiddenColumns?: ReadonlySet<number>,
) {
  const key = [
    range.headerRow,
    range.firstRow,
    range.lastRow,
    range.firstColumn,
    range.lastColumn,
    header.join("\0"),
    names.join("\0"),
    [...(hiddenRows ?? [])].join(","),
    [...(hiddenColumns ?? [])].join(","),
  ].join("\n");
  const cached = headingCache.get(grid);
  if (cached?.key === key) return cached.headings;
  const foldedNames = new Set(names.map((name) => foldLabel(name)));
  const matchNames = new Set(names.map((name) => menuMatchKey(name)));
  const headings = new Set<number>();
  let visibleWidth = 0;
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) {
    if (!hiddenColumns?.has(column)) visibleWidth += 1;
  }
  let contentBelow = false;
  for (let row = range.lastRow; row >= range.firstRow; row -= 1) {
    if (hiddenRows?.has(row)) continue;
    if (sameHeaderRow(header, grid[row] ?? [])) continue;
    const values: string[] = [];
    for (let column = range.firstColumn; column <= range.lastColumn; column += 1) {
      if (hiddenColumns?.has(column)) continue;
      const value = (grid[row]?.[column] ?? "").trim();
      if (value) values.push(value);
    }
    const label = values[0] ?? "";
    const tokens = foldLabel(label).split(" ").filter(Boolean);
    if (
      values.length === 1 &&
      contentBelow &&
      !isTotalLabel(label) &&
      !foldedNames.has(foldLabel(label)) &&
      !matchNames.has(menuMatchKey(label)) &&
      (tokens.length < 2 || visibleWidth >= 3) &&
      !looksLikeSize(label)
    ) {
      headings.add(row);
    }
    if (values.length >= 2) contentBelow = true;
  }
  headingCache.set(grid, { key, headings });
  return headings;
}

function contentEnd(row: readonly string[], hiddenColumns?: ReadonlySet<number>) {
  let end = -1;
  row.forEach((cell, index) => {
    if (hiddenColumns?.has(index)) return;
    if (cell.trim()) end = index;
  });
  return end;
}

const WEEKDAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function outsideDayClause(days: readonly number[]) {
  const names = days.flatMap((day) => {
    const name = WEEKDAY_NAME[day];
    return name ? [name] : [];
  });
  if (names.length === 0) return "";
  if (names.length === 1) return ` ${names[0]} is not on this market's hours.`;
  if (names.length === 2) return ` ${names[0]} and ${names[1]} are not on this market's hours.`;
  const last = names[names.length - 1];
  return ` ${names.slice(0, -1).join(", ")}, and ${last} are not on this market's hours.`;
}

function blankRow(sourceRow: number, range: TableRange, state: ReviewRow["state"], reason: string): ReviewRow {
  return {
    sourceRow,
    coordinate: cellRef(sourceRow, range.firstColumn),
    state,
    reason,
    fields: [],
    priceCents: null,
    currentCents: null,
    weekdays: null,
    stall: null,
    itemName: null,
    size: null,
    sourceKey: null,
    suggestedRecordId: null,
    selectedRecordId: null,
    publicEffect: "",
    includeInBatch: false,
    needsPriceConfirm: false,
    looseMatch: false,
    matchReason: "",
    priceSource: "",
    needsFormulaConfirm: false,
  };
}

function cellMeta(cells: readonly (readonly CellMeta[])[] | undefined, row: number, column: number) {
  return cells?.[row]?.[column];
}

function sheetVisibility(
  cells: readonly (readonly CellMeta[])[] | undefined,
  visibility?: SheetVisibility,
) {
  const source = visibility ?? visibilityFromCells(cells);
  return {
    hiddenRows: new Set(source.hiddenRows),
    hiddenColumns: new Set(source.hiddenColumns),
  };
}

function dollarWarning(headerText: string, values: readonly string[]) {
  if (/\bcent(?:s|ime|imes)?\b/i.test(headerText)) return "These amounts look like cents. They were read as dollars.";
  if (values.some((value) => value.trim() && amountOmitsCents(value))) {
    return "These amounts have no cents written. They were read as dollars.";
  }
  return null;
}

function markedDays(grid: CellGrid, row: number, columns: readonly ClassifiedColumn[], header: readonly string[]) {
  const days: number[] = [];
  for (const column of columns) {
    const mark = attendanceMark(grid[row]?.[column.index] ?? "");
    if (mark === "other") return "unresolved" as const;
    if (mark !== "yes") continue;
    const day = weekdayNumber(header[column.index] ?? "");
    if (day != null && !days.includes(day)) days.push(day);
  }
  return days.length ? days.sort((a, b) => a - b) : ("unresolved" as const);
}

export function reviewGrid(input: {
  purpose: RosterOrigin | "menu";
  grid: CellGrid;
  range: TableRange;
  locale: "en-CA" | "fr-CA" | null;
  overrides?: ColumnOverrides;
  selections?: ReadonlyMap<number, string>;
  moneyUnit?: MoneyUnit | null;
  confirmedRows?: ReadonlySet<number>;
  openDays?: readonly number[];
  roster?: readonly RosterSnapshotItem[];
  menu?: readonly MenuSnapshotItem[];
  warnings?: string[];
  cells?: readonly (readonly CellMeta[])[];
  visibility?: SheetVisibility;
}): ReviewResult {
  const counts = { ...EMPTY_COUNTS };
  const sourceHeader = input.grid[input.range.headerRow] ?? [];
  const parsedWidth = sourceHeader.length;
  const header = sourceHeader.slice();
  while (header.length <= input.range.lastColumn) header.push("");
  const visibility = sheetVisibility(input.cells, input.visibility);
  const inactive: number[] = [...(input.overrides?.skip ?? [])];
  header.forEach((_, index) => {
    if (index < input.range.firstColumn || index > input.range.lastColumn) inactive.push(index);
    if (visibility.hiddenColumns.has(index)) inactive.push(index);
  });
  const presence = statusPresence(header, inactive);
  const applications = applicationLike(header);
  const namedApplication = applicationHeader(header);
  const columns = classifyColumns(kindFor(input.purpose), header, {
    skip: [...(input.overrides?.skip ?? []), ...visibility.hiddenColumns],
    fields: input.overrides?.fields,
  }, {
    grid: input.grid,
    firstRow: input.range.firstRow,
    lastRow: input.range.lastRow,
    hiddenRows: visibility.hiddenRows,
    hiddenColumns: visibility.hiddenColumns,
  });
  const visible = columns.filter(
    (column) =>
      column.index >= input.range.firstColumn &&
      column.index <= input.range.lastColumn &&
      !visibility.hiddenColumns.has(column.index),
  );
  const warnings = [...(input.warnings ?? []), ...collisionMessages(header, visible)];
  for (const column of visible) {
    if (!column.hint || (column.action !== "unmapped" && column.action !== "skip")) continue;
    warnings.push(columnHintMessage(column.index, header[column.index] ?? "", column.hint));
  }
  const hiddenRetailIndex = [...visibility.hiddenColumns].find((index) => {
    if (index < input.range.firstColumn || index > input.range.lastColumn) return false;
    return retailHeader(header[index] ?? "");
  });
  const retailColumn = visible.find((column) => column.field === "retail" && column.action === "review");
  let unitCaution: string | null = null;
  if (retailColumn) {
    const samples: string[] = [];
    for (let row = input.range.firstRow; row <= input.range.lastRow; row += 1) {
      if (visibility.hiddenRows.has(row)) continue;
      samples.push(cell(input.grid, row, retailColumn.index));
    }
    unitCaution = dollarWarning(header[retailColumn.index] ?? "", samples);
    if (unitCaution && input.moneyUnit !== "cents") {
      warnings.push(
        input.moneyUnit == null
          ? "These amounts have no cents written. Choose dollars or cents before updating a price."
          : unitCaution,
      );
    }
  }
  const unitBlocked = unitCaution != null && input.moneyUnit == null;
  const readCents = unitCaution != null && input.moneyUnit === "cents";
  const hasDaysField = visible.some((column) => column.field === "days");
  const dayColumns = visible.filter(
    (column) => column.action === "unmapped" && !column.field && weekdayNumber(header[column.index] ?? "") != null,
  );
  const useMarks = !hasDaysField && dayColumns.length >= 1;
  const existingNames = (input.purpose === "menu" ? input.menu ?? [] : input.roster ?? []).map((record) => record.name);
  const headings = sectionHeadings(input.grid, input.range, header, existingNames, visibility.hiddenRows, visibility.hiddenColumns);
  const menuIndex = buildMenuIndex(input.menu ?? []);
  const held = menuIndex.held;
  const rows: ReviewRow[] = [];
  const handleColumn = header.findIndex((label) => headerKey(label) === "handle");
  const option2Column = header.findIndex((label) => {
    const key = headerKey(label);
    return key === "option2 value" || key === "option 2 value";
  });
  let lastHandle = "";
  let lastTitle = "";

  for (let sourceRow = input.range.firstRow; sourceRow <= input.range.lastRow; sourceRow += 1) {
    const source = input.grid[sourceRow] ?? [];
    const inRange = source.slice(input.range.firstColumn, input.range.lastColumn + 1);
    if (visibility.hiddenRows.has(sourceRow)) {
      const row = blankRow(sourceRow, input.range, "excluded", "This row is hidden in the file.");
      pushCount(counts, row.state);
      rows.push(row);
      continue;
    }
    if (!inRange.some((value, offset) => !visibility.hiddenColumns.has(input.range.firstColumn + offset) && value.trim())) continue;
    if (sameHeaderRow(header, source)) continue;
    const occupied = filledValues(input.grid, sourceRow, input.range, visibility.hiddenColumns);
    if (occupied.length > 0 && isTotalLabel(occupied[0]!)) continue;
    if (parsedWidth > 0 && contentEnd(source, visibility.hiddenColumns) >= parsedWidth) {
      const row = blankRow(sourceRow, input.range, "held", "This row does not line up with the header.");
      pushCount(counts, row.state);
      rows.push(row);
      continue;
    }
    if (headings.has(sourceRow)) {
      const row = blankRow(sourceRow, input.range, "held", "This row is a heading.");
      pushCount(counts, row.state);
      rows.push(row);
      continue;
    }

    const fields: ReviewField[] = [];
    let sensitive = false;
    const values = new Map<string, string>();
    for (const column of visible) {
      if (!column.field || column.action === "collision" || column.action === "skip" || column.action === "unmapped") {
        continue;
      }
      if (visibility.hiddenColumns.has(column.index)) continue;
      const display = cell(input.grid, sourceRow, column.index);
      if (!display.trim()) continue;
      if (sensitiveCell(display, column.field, header[column.index] ?? "")) {
        sensitive = true;
        break;
      }
      fields.push({
        field: column.field,
        column: column.index,
        coordinate: cellRef(sourceRow, column.index),
        display,
      });
      values.set(column.field, display);
    }
    if (sensitive || (useMarks && dayColumns.some((column) => sensitiveCell(cell(input.grid, sourceRow, column.index))))) {
      const row = blankRow(sourceRow, input.range, "excluded", "A private cell was left out.");
      pushCount(counts, row.state);
      rows.push(row);
      continue;
    }

    const priceMeta = retailColumn ? cellMeta(input.cells, sourceRow, retailColumn.index) : undefined;
    const priceHidden = !retailColumn && hiddenRetailIndex != null;
    const priceDisplay = retailColumn && !priceHidden ? cell(input.grid, sourceRow, retailColumn.index) : "";
    const unsafePrice = unsafePriceKind(priceMeta?.kind) ? priceMeta?.kind : undefined;
    const formulaPrice = priceMeta?.formula === true;
    const priceCents = unitBlocked || unsafePrice || priceHidden
      ? null
      : readCents
        ? (priceDisplay ? plainCents(priceDisplay) : null)
        : input.locale && priceDisplay
          ? cad(priceDisplay, input.locale)
          : null;
    const daysRaw = values.get("days") ?? "";
    const parsedDays = useMarks ? markedDays(input.grid, sourceRow, dayColumns, header) : daysRaw ? parseRecurringDays(daysRaw) : "unresolved";
    const weekdays = Array.isArray(parsedDays) ? parsedDays : null;
    const selected = input.selections?.get(sourceRow) ?? null;
    const handle = handleColumn >= 0 && !visibility.hiddenColumns.has(handleColumn) ? cell(input.grid, sourceRow, handleColumn).trim() : "";
    let itemName = values.get("item") ?? null;
    if (!itemName && handle && handle === lastHandle && lastTitle) itemName = lastTitle;
    if (itemName && handle) {
      lastHandle = handle;
      lastTitle = itemName;
    } else if (handle && handle !== lastHandle) {
      lastHandle = handle;
      lastTitle = itemName ?? "";
    }
    let size = values.get("variantHint") ?? null;
    const option2 = option2Column >= 0 && !visibility.hiddenColumns.has(option2Column) ? cell(input.grid, sourceRow, option2Column).trim() : "";
    if (option2 && looksLikeSize(option2) && (!size || !looksLikeSize(size))) size = option2;
    const optionSize = collectOptionSize(header, source, visibility.hiddenColumns);
    if (optionSize && (!size || !looksLikeSize(size))) size = optionSize;
    const rowValues = header.map((_, index) => (visibility.hiddenColumns.has(index) ? "" : cell(input.grid, sourceRow, index)));
    const row = buildRow({
      input,
      sourceRow,
      fields,
      presence,
      applications,
      applicationHeader: namedApplication,
      priceDisplay,
      priceCents,
      retailCollision: visible.some((column) => column.action === "collision" && !column.field) && Boolean(priceDisplay),
      hasRetail: Boolean(retailColumn) || priceHidden,
      weekdays,
      dayOutcome: parsedDays,
      stall: values.get("stall") ?? null,
      itemName,
      size,
      sourceKey: values.get("sourceKey") ?? null,
      status: values.get("statusFilter") ?? "",
      selected,
      held,
      unitBlocked,
      confirmed: input.confirmedRows?.has(sourceRow) === true,
      formulaPrice,
      unsafePrice,
      priceHidden,
      rowValues,
      header,
      hiddenColumns: visibility.hiddenColumns,
      menuIndex,
    });
    pushCount(counts, row.state);
    rows.push(row);
  }

  const suggestionCounts = new Map<string, number>();
  for (const row of rows) {
    if (!row.suggestedRecordId || row.selectedRecordId) continue;
    suggestionCounts.set(row.suggestedRecordId, (suggestionCounts.get(row.suggestedRecordId) ?? 0) + 1);
  }
  for (const row of rows) {
    if (!row.suggestedRecordId || row.selectedRecordId) continue;
    if ((suggestionCounts.get(row.suggestedRecordId) ?? 0) < 2) continue;
    if (row.state === "held" || row.state === "excluded" || row.needsFormulaConfirm || /dollars or cents|formula/i.test(row.reason)) {
      row.includeInBatch = false;
      continue;
    }
    row.reason = input.purpose === "menu" ? "Pick one item for this price." : row.reason;
    row.includeInBatch = false;
    if (input.purpose === "menu") row.state = "review";
  }
  const taken = new Set(rows.flatMap((row) => (row.selectedRecordId ? [row.selectedRecordId] : [])));
  for (const row of rows) {
    if (row.suggestedRecordId && taken.has(row.suggestedRecordId) && !row.selectedRecordId) {
      row.includeInBatch = false;
    }
  }
  counts.ready = 0;
  counts.review = 0;
  counts.unchanged = 0;
  counts.excluded = 0;
  counts.held = 0;
  for (const row of rows) pushCount(counts, row.state);

  return { abstain: null, warnings, rows, counts, amountUnitRequired: unitBlocked };
}

function buildRow(args: {
  input: Parameters<typeof reviewGrid>[0];
  sourceRow: number;
  fields: ReviewField[];
  presence: ReturnType<typeof statusPresence>;
  applications: boolean;
  applicationHeader: string | null;
  priceDisplay: string;
  priceCents: number | null;
  retailCollision: boolean;
  hasRetail: boolean;
  weekdays: number[] | null;
  dayOutcome: number[] | "one-off" | "unresolved";
  stall: string | null;
  itemName: string | null;
  size: string | null;
  sourceKey: string | null;
  status: string;
  selected: string | null;
  held: Set<string>;
  unitBlocked: boolean;
  confirmed: boolean;
  formulaPrice?: boolean;
  unsafePrice?: CellMeta["kind"];
  priceHidden?: boolean;
  rowValues?: string[];
  header?: string[];
  hiddenColumns?: Set<number>;
  menuIndex?: MenuIndex;
}): ReviewRow {
  const coordinate = cellRef(args.sourceRow, args.input.range.firstColumn);
  const base = {
    sourceRow: args.sourceRow,
    coordinate,
    fields: args.fields,
    priceCents: args.priceCents,
    currentCents: null as number | null,
    weekdays: args.weekdays,
    stall: args.stall,
    itemName: args.itemName,
    size: args.size,
    sourceKey: args.sourceKey,
    suggestedRecordId: null as string | null,
    selectedRecordId: null as string | null,
    publicEffect: "",
    includeInBatch: false,
    needsPriceConfirm: false,
    looseMatch: false,
    matchReason: "",
    priceSource: args.formulaPrice ? "formula" : args.unsafePrice ?? "",
    needsFormulaConfirm: false,
  };

  if (args.input.purpose === "menu") return menuRow(args, base);
  return rosterRow(args, base);
}

function rosterRow(
  args: Parameters<typeof buildRow>[0],
  base: Omit<ReviewRow, "state" | "reason">,
): ReviewRow {
  if (args.input.purpose === "confirmed-roster" && (args.applications || args.presence !== "absent")) {
    return {
      ...base,
      state: "held",
      reason: args.applicationHeader
        ? `This list has ${args.applicationHeader}, so it is everyone who applied, not the people who are coming.`
        : "This list still has an application or status column, so it is not the people who are coming.",
    };
  }
  if (args.presence === "unresolved") {
    return { ...base, state: "held", reason: "The status column needs a clear decision." };
  }
  if (args.dayOutcome === "one-off") {
    return { ...base, state: "held", reason: "This is a single date, so it is not a weekly day." };
  }
  if (args.input.purpose === "applications" && args.presence === "absent") {
    return { ...base, state: "held", reason: "A decision column is missing." };
  }
  const eligibility = rosterEligibility({
    origin: args.input.purpose === "confirmed-roster" ? "confirmed-roster" : "applications",
    status: args.presence === "resolved" ? args.status : "",
    confirmedWeekly: Array.isArray(args.dayOutcome) && args.dayOutcome.length > 0,
  });
  if (eligibility === "exclude" || eligibility === "blocked") {
    return { ...base, state: "excluded", reason: "This row is not on the roster." };
  }
  if (eligibility === "resolve-status") {
    return { ...base, state: "held", reason: "This status needs a clearer decision." };
  }
  const name = args.fields.find((field) => field.field === "vendorCandidate")?.display ?? "";
  const suggestion = name ? suggestionForRoster(args.input.roster ?? [], name, args.stall) : null;
  const outside = (args.weekdays ?? []).filter((day) => !(args.input.openDays ?? []).includes(day));
  const dayReason = outsideDayClause(outside);
  if (!suggestion) {
    return {
      ...base,
      state: "review",
      reason: `Not on this market.${dayReason}`,
    };
  }
  const daysNote = eligibility === "resolve-days" || !args.weekdays?.length ? " The weekly days need a look." : dayReason;
  return {
    ...base,
    suggestedRecordId: suggestion.id,
    state: "review",
    reason: `Already on this market as ${suggestion.name}.${daysNote}`,
  };
}

function menuRow(
  args: Parameters<typeof buildRow>[0],
  base: Omit<ReviewRow, "state" | "reason">,
): ReviewRow {
  const menu = args.input.menu ?? [];
  const index = args.menuIndex ?? buildMenuIndex(menu);
  if (!args.itemName) {
    return { ...base, state: "held", reason: "This row has no item name." };
  }
  const cross = interpretCrossColumns({
    headers: args.header ?? [],
    values: args.rowValues ?? [],
    hiddenColumns: args.hiddenColumns,
  });
  if (cross?.blockManual) {
    return { ...base, priceCents: args.priceCents, state: "held", reason: cross.reason };
  }
  if (args.priceHidden) {
    return { ...base, priceCents: null, state: "held", reason: "The price column is hidden, so it was left out." };
  }
  if (args.retailCollision || !args.hasRetail) {
    return { ...base, priceCents: null, state: "held", reason: "Choose the price column before reading a price." };
  }
  const unsafeReason = unsafePriceReason(args.unsafePrice);
  if (unsafeReason) {
    return { ...base, priceCents: null, state: "held", reason: unsafeReason };
  }
  if (args.unitBlocked) {
    const suggestion = suggestionForMenu(index, args.itemName ?? "", args.size);
    return {
      ...base,
      priceCents: null,
      suggestedRecordId: suggestion?.id ?? null,
      includeInBatch: false,
      state: "review",
      reason: "Choose dollars or cents before updating this price.",
    };
  }
  if (!args.input.locale) {
    return { ...base, priceCents: null, state: "review", reason: "Confirm whether these prices are in Canadian dollars." };
  }
  if (args.priceDisplay && args.priceCents == null) {
    return {
      ...base,
      priceCents: null,
      state: "held",
      reason: "This price is blank, zero, bundled, per weight, or not a single Canadian amount.",
    };
  }
  const suggestion = suggestionForMenu(index, args.itemName, args.size);
  const selected = args.selected ? index.byId.get(args.selected) ?? null : null;
  const target = selected;
  const flavour = interpretCrossColumns({
    headers: args.header ?? [],
    values: args.rowValues ?? [],
    hiddenColumns: args.hiddenColumns,
    matchedName: (target ?? suggestion)?.name ?? null,
  });
  if (!target) {
    if (flavour) {
      return { ...base, suggestedRecordId: null, includeInBatch: false, state: "review", reason: flavour.reason };
    }
    if (suggestion && index.protectedIds.has(suggestion.id)) {
      return { ...base, state: "held", reason: "Change this price on the item. Items for sale, and alcohol, stay on the item." };
    }
    const nameKey = menuMatchKey(args.itemName);
    const hits = nameKey ? namedRecords(index, nameKey) : [];
    const sizeHits = menuSizeHits(index, args.itemName, args.size);
    if ((suggestion && args.held.has(suggestion.id)) || (!suggestion && hits.length > 1)) {
      return { ...base, state: "held", reason: "Another item shares this name." };
    }
    if (!suggestion && sizeHits.length > 1) {
      return { ...base, state: "review", reason: "Pick one item for this price." };
    }
    if (!suggestion && hits.length > 0 && packedSizeOf(args.size) && !hits.some((item) => menuFitsSize(item.name, args.itemName ?? "", args.size))) {
      return { ...base, state: "review", reason: "The size on the sheet does not match this menu item." };
    }
    if (!suggestion && hits.length > 0) {
      return { ...base, state: "review", reason: "Pick one item for this price." };
    }
    const flags = priceFlags({
      sheetName: args.itemName,
      size: args.size,
      matched: suggestion,
      priceCents: args.priceCents,
      unitBlocked: args.unitBlocked,
      confirmed: args.confirmed,
      formula: args.formulaPrice === true,
    });
    const matchReason = suggestion ? matchReasonFor(args.itemName ?? "", args.size, suggestion.name) : "";
    return {
      ...base,
      ...flags,
      includeInBatch: Boolean(suggestion) && flags.includeInBatch,
      suggestedRecordId: suggestion?.id ?? null,
      matchReason,
      state: "review",
      reason: flags.needsFormulaConfirm
        ? "This price is a formula result. Check it on this row, or export plain values."
        : suggestion
          ? `${suggestion.name} is on the menu. Use it to update the price.`
          : "This item is not on the menu yet. Add it on Menu.",
    };
  }
  if (args.held.has(target.id)) {
    return {
      ...base,
      state: "held",
      reason: "Another item shares this name, or the saved name would match at 120 characters.",
    };
  }
  if (index.protectedIds.has(target.id) || menuProtected(target)) {
    return { ...base, state: "held", reason: "Change this price on the item. Items for sale, and alcohol, stay on the item." };
  }
  if (!menuFitsSize(target.name, args.itemName ?? "", args.size)) {
    return { ...base, selectedRecordId: null, includeInBatch: false, state: "review", reason: "The size on the sheet does not match this menu item." };
  }
  const sameName = index.items.filter((item) => item.fold === foldLabel(target.name) || item.saved === savedFold(target.name));
  if (sameName.length > 1) {
    return { ...base, state: "held", reason: "Another item shares this name." };
  }
  const selectedCross = interpretCrossColumns({
    headers: args.header ?? [],
    values: args.rowValues ?? [],
    hiddenColumns: args.hiddenColumns,
    matchedName: target.name,
  });
  if (selectedCross) {
    return { ...base, priceCents: selectedCross.blockManual ? null : args.priceCents, state: selectedCross.blockManual ? "held" : "review", reason: selectedCross.reason };
  }
  if (args.priceCents == null) {
    return { ...base, state: "review", reason: "This row has no price." };
  }
  const flags = priceFlags({
    sheetName: args.itemName,
    size: args.size,
    matched: target,
    priceCents: args.priceCents,
    unitBlocked: args.unitBlocked,
    confirmed: args.confirmed,
    formula: args.formulaPrice === true,
  });
  const matchReason = matchReasonFor(args.itemName ?? "", args.size, target.name);
  if (flags.needsFormulaConfirm) {
    return {
      ...base,
      ...flags,
      includeInBatch: false,
      currentCents: target.priceCents,
      selectedRecordId: target.id,
      matchReason,
      state: "review",
      reason: "This price is a formula result. Check it on this row, or export plain values.",
    };
  }
  if (flags.needsPriceConfirm) {
    return {
      ...base,
      ...flags,
      includeInBatch: false,
      currentCents: target.priceCents,
      selectedRecordId: target.id,
      matchReason,
      state: "review",
      reason: confirmReason(target.priceCents, args.priceCents),
    };
  }
  if (target.priceCents === args.priceCents) {
    return {
      ...base,
      ...flags,
      includeInBatch: false,
      currentCents: target.priceCents,
      selectedRecordId: target.id,
      matchReason,
      state: "unchanged",
      publicEffect: "The displayed price stays the same.",
      reason: "This price already matches.",
    };
  }
  return {
    ...base,
    ...flags,
    includeInBatch: false,
    currentCents: target.priceCents,
    selectedRecordId: target.id,
    matchReason,
    state: "ready",
    publicEffect: "The displayed price can change. Buy and Reserve stay as they are.",
    reason: "This price can be updated.",
  };
}
