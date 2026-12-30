import { reviewGrid, type MoneyUnit, type ReviewResult, type ReviewRow } from "@/lib/imports/diff";
import type { CellMeta } from "@/lib/imports/sources/cells";
import { extremePriceChange } from "@/lib/imports/prices";
import type { RosterOrigin } from "@/lib/imports/classify";
import type { CellGrid, TableRange } from "@/lib/imports/regions";
import { presentGrid, suggestRange } from "@/lib/imports/regions";
import type { ImportSnapshot } from "@/lib/imports/snapshot";

export type ImportPurpose = RosterOrigin | "menu";

export type ImportDesk = {
  snapshot: ImportSnapshot;
  purpose: ImportPurpose;
  locale: "en-CA" | "fr-CA" | null;
  grid: CellGrid;
  range: TableRange | null;
  skip: number[];
  fields: { index: number; field: string }[];
  selections: Record<number, string>;
  moneyUnit: MoneyUnit | null;
  confirmedRows: number[];
  sourceWarning: string | null;
  cells?: CellMeta[][];
  visibility?: import("@/lib/imports/sources/cells").SheetVisibility;
};

export function emptyDesk(snapshot: ImportSnapshot): ImportDesk {
  return {
    snapshot,
    purpose: snapshot.kind === "market" ? "applications" : "menu",
    locale: null,
    grid: [],
    range: null,
    skip: [],
    fields: [],
    selections: {},
    moneyUnit: null,
    confirmedRows: [],
    sourceWarning: null,
  };
}

export function clearDeskChoices(desk: ImportDesk): ImportDesk {
  return { ...desk, selections: {}, confirmedRows: [] };
}

export function withLocale(desk: ImportDesk, locale: "en-CA" | "fr-CA" | null): ImportDesk {
  return { ...clearDeskChoices(desk), locale };
}

export function withMoneyUnit(desk: ImportDesk, moneyUnit: MoneyUnit | null): ImportDesk {
  return { ...clearDeskChoices(desk), moneyUnit };
}

export function withGrid(
  desk: ImportDesk,
  grid: CellGrid,
  sourceWarning: string | null = null,
  cells?: CellMeta[][],
  visibility?: import("@/lib/imports/sources/cells").SheetVisibility,
): ImportDesk {
  const presented = presentGrid(grid, visibility, cells);
  return {
    ...desk,
    grid: presented.grid,
    sourceWarning,
    range: presented.suggestion.ok ? presented.suggestion.range : null,
    skip: [],
    fields: [],
    selections: {},
    moneyUnit: null,
    confirmedRows: [],
    cells: presented.cells,
    visibility: presented.visibility,
  };
}

export function reviewDesk(desk: ImportDesk): ReviewResult {
  if (!desk.range) {
    return {
      abstain: "Choose the header row and the rows to read.",
      warnings: desk.sourceWarning ? [desk.sourceWarning] : [],
      rows: [],
      counts: { ready: 0, review: 0, unchanged: 0, excluded: 0, held: 0 },
      amountUnitRequired: false,
    };
  }
  const suggested = suggestRange(desk.grid, desk.visibility);
  const warnings = [
    ...(desk.sourceWarning ? [desk.sourceWarning] : []),
    ...(suggested.ok
      ? suggested.warnings.filter(
          (warning) => !warning.startsWith("Rows below") || !desk.range || desk.range.lastRow <= suggested.range.lastRow,
        )
      : []),
  ];
  return reviewGrid({
    purpose: desk.purpose,
    grid: desk.grid,
    range: desk.range,
    locale: desk.locale,
    overrides: { skip: desk.skip, fields: desk.fields },
    selections: new Map(Object.entries(desk.selections).map(([row, id]) => [Number(row), id])),
    moneyUnit: desk.moneyUnit,
    confirmedRows: new Set(desk.confirmedRows),
    openDays: desk.snapshot.kind === "market" ? desk.snapshot.openDays : [],
    roster: desk.snapshot.kind === "market" ? desk.snapshot.roster : [],
    menu: desk.snapshot.kind === "vendor" ? desk.snapshot.menu : [],
    warnings,
    cells: desk.cells,
    visibility: desk.visibility,
  });
}

export function selectedPriceItems(desk: ImportDesk, review = reviewDesk(desk)) {
  if (desk.snapshot.kind !== "vendor") return [];
  return review.rows.flatMap((row) => {
    if (row.state !== "ready" || !row.selectedRecordId || row.priceCents == null) return [];
    const item = desk.snapshot.kind === "vendor"
      ? desk.snapshot.menu.find((entry) => entry.id === row.selectedRecordId)
      : null;
    if (!item) return [];
    return [{
      id: item.id,
      revision: item.revision,
      priceCents: row.priceCents,
      confirmExtreme: extremePriceChange(item.priceCents, row.priceCents),
    }];
  });
}

/** Ordinary one-to-one suggestions. Loose names and large swings stay out. */
export function suggestedPriceBatch(rows: readonly ReviewRow[]) {
  const taken = new Set(rows.flatMap((row) => (row.selectedRecordId ? [row.selectedRecordId] : [])));
  const suggestionCounts = new Map<string, number>();
  for (const row of rows) {
    if (!row.suggestedRecordId || row.selectedRecordId) continue;
    suggestionCounts.set(row.suggestedRecordId, (suggestionCounts.get(row.suggestedRecordId) ?? 0) + 1);
  }
  const batch: Record<number, string> = {};
  for (const row of rows) {
    const id = row.suggestedRecordId;
    if (row.state !== "review" || !id || row.selectedRecordId || !row.includeInBatch) continue;
    if ((suggestionCounts.get(id) ?? 0) !== 1 || taken.has(id)) continue;
    batch[row.sourceRow] = id;
  }
  return batch;
}

export function canCommitPrices(kind: "market" | "vendor", writesEnabled: boolean) {
  return kind === "vendor" && writesEnabled;
}
