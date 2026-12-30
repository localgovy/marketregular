"use client";

import { useState } from "react";
import { importQuiet } from "@/components/imports/chrome";
import type { ColumnOverrides } from "@/lib/imports/classify";
import {
  FIELD_LABEL,
  conflictQuestion,
  fieldRole,
  leftOutSentence,
  rangeSentence,
  sheetSummary,
  unusedSentence,
  type ColumnPicture,
} from "@/lib/imports/present";
import { fieldsFor, type ImportKind } from "@/lib/imports/registry";
import type { CellGrid, TableRange } from "@/lib/imports/regions";

export function SheetAdjustments({
  kind,
  noun,
  grid,
  range,
  overrides,
  picture,
  notice,
  onRange,
  onOverrides,
}: {
  kind: ImportKind;
  noun: "vendors" | "items";
  grid: CellGrid;
  range: TableRange | null;
  overrides: ColumnOverrides;
  picture: ColumnPicture;
  notice?: string | null;
  onRange: (range: TableRange) => void;
  onOverrides: (overrides: ColumnOverrides) => void;
}) {
  const [adjusting, setAdjusting] = useState(false);
  const force = !range || picture.conflicts.length > 0 || (kind === "menu" && picture.retailIndex == null) || (kind === "roster" && !picture.hasName);
  const shown = adjusting || force;
  const choices = fieldsFor(kind);

  function chooseUnused(index: number, value: string) {
    const skip = new Set(overrides.skip ?? []);
    const fields = [...(overrides.fields ?? [])].filter((field) => field.index !== index);
    if (value) {
      skip.delete(index);
      fields.push({ index, field: value });
    } else skip.add(index);
    onOverrides({ skip: [...skip], fields });
  }

  function chooseConflict(field: string, indexes: number[], chosen: number | "none") {
    const skip = new Set(overrides.skip ?? []);
    const fields = [...(overrides.fields ?? [])].filter((entry) => entry.field !== field && !indexes.includes(entry.index));
    for (const index of indexes) {
      if (chosen === "none" || index !== chosen) skip.add(index);
      else skip.delete(index);
    }
    if (chosen !== "none") fields.push({ index: chosen, field });
    onOverrides({ skip: [...skip], fields });
  }

  return (
    <div className="grid gap-3">
      {range ? <p className="text-base">{sheetSummary(picture.using, range)}</p> : null}
      {range ? <p className="text-sm text-muted-foreground">Changing the columns clears the prices you chose.</p> : null}
      {picture.leftOut.length ? <p className="text-sm text-muted-foreground">{leftOutSentence(picture.leftOut)}</p> : null}
      {picture.unused.length ? <p className="text-sm text-muted-foreground">{unusedSentence(picture.unused.map((column) => column.label))}</p> : null}
      {notice ? <p className="text-base">{notice}</p> : null}
      {!force ? (
        <button
          type="button"
          className={importQuiet}
          aria-expanded={shown}
          onClick={() => setAdjusting((current) => !current)}
        >
          {shown ? "Hide column changes" : "Change columns or rows"}
        </button>
      ) : null}
      {shown ? (
        <div className="grid gap-4 border border-border bg-card p-4">
          {range ? <p className="text-base">{rangeSentence(range, noun)}</p> : null}
          <RangeFields
            key={range ? `${grid.length}-${range.headerRow}-${range.firstRow}-${range.lastRow}-${range.firstColumn}-${range.lastColumn}` : "range"}
            gridLength={grid.length}
            width={Math.max(1, ...grid.map((row) => row.length))}
            range={range}
            onRange={onRange}
          />
          {picture.conflicts.map((conflict) => {
            const fields = [...(overrides.fields ?? [])];
            const skipped = [...(overrides.skip ?? [])];
            const selected = fields.find((field) => field.field === conflict.field && conflict.choices.some((choice) => choice.index === field.index));
            return (
              <fieldset key={conflict.field} className="grid gap-2">
                <legend className="text-base font-medium">{conflictQuestion(conflict.choices.map((choice) => choice.label), conflict.role)}</legend>
                {conflict.choices.map((choice) => (
                  <label key={choice.index} className="flex items-center gap-2 text-base">
                    <input
                      type="radio"
                      name={`import-conflict-${conflict.field}`}
                      checked={selected?.index === choice.index}
                      onChange={() => chooseConflict(conflict.field, conflict.choices.map((item) => item.index), choice.index)}
                    />
                    {choice.label}
                  </label>
                ))}
                <label className="flex items-center gap-2 text-base">
                  <input
                    type="radio"
                    name={`import-conflict-${conflict.field}`}
                    checked={conflict.choices.every((choice) => skipped.includes(choice.index))}
                    onChange={() => chooseConflict(conflict.field, conflict.choices.map((item) => item.index), "none")}
                  />
                  Leave them out
                </label>
              </fieldset>
            );
          })}
          {picture.unused.length ? (
            <ul className="grid gap-3">
              {picture.unused.map((column) => {
                const chosen = [...(overrides.fields ?? [])].find((field) => field.index === column.index)?.field ?? "";
                return (
                  <li key={column.index} className="grid gap-1">
                    <label htmlFor={`import-column-${column.index}`} className="text-base">
                      {column.label}
                    </label>
                    {column.hint ? (
                      <p className="text-sm text-muted-foreground">Use this if it is {fieldRole(column.hint)}.</p>
                    ) : (
                      <p className="text-sm text-muted-foreground">Leave this out, or choose what it is.</p>
                    )}
                    <select
                      id={`import-column-${column.index}`}
                      className="h-11 border border-border bg-background px-2 text-base"
                      value={chosen}
                      onChange={(event) => chooseUnused(column.index, event.currentTarget.value)}
                    >
                      <option value="">Leave out</option>
                      {choices.map((field) => (
                        <option key={field} value={field}>
                          {FIELD_LABEL[field] ?? field}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function RangeFields({
  gridLength,
  width,
  range,
  onRange,
}: {
  gridLength: number;
  width: number;
  range: TableRange | null;
  onRange: (range: TableRange) => void;
}) {
  const committed = range
    ? {
        header: String(range.headerRow + 1),
        first: String(range.firstRow + 1),
        last: String(range.lastRow + 1),
        firstCol: String(range.firstColumn + 1),
        lastCol: String(range.lastColumn + 1),
      }
    : { header: "", first: "", last: "", firstCol: "", lastCol: "" };
  const [draft, setDraft] = useState(committed);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const values = draft;

  function commit(next: typeof values) {
    const headerRow = Number(next.header) - 1;
    if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow >= gridLength - 1) {
      setRangeError("Enter a row number from this sheet.");
      return;
    }
    const firstRow = next.first ? Number(next.first) - 1 : headerRow + 1;
    const lastRow = next.last ? Number(next.last) - 1 : gridLength - 1;
    const firstColumn = next.firstCol ? Number(next.firstCol) - 1 : 0;
    const lastColumn = next.lastCol ? Number(next.lastCol) - 1 : width - 1;
    if (!Number.isInteger(firstRow) || firstRow <= headerRow || firstRow > lastRow || lastRow >= gridLength) {
      setRangeError("Enter a row number from this sheet.");
      return;
    }
    if (!Number.isInteger(lastRow) || !Number.isInteger(firstColumn) || !Number.isInteger(lastColumn)) {
      setRangeError("Enter a row number from this sheet.");
      return;
    }
    if (firstColumn < 0 || lastColumn < firstColumn || lastColumn >= width) {
      setRangeError("Enter a row number from this sheet.");
      return;
    }
    setRangeError(null);
    onRange({ headerRow, firstRow, lastRow, firstColumn, lastColumn });
  }

  function change(key: keyof typeof values, value: string) {
    const next = { ...values, [key]: value };
    if (key === "header") {
      const headerRow = Number(value) - 1;
      if (Number.isInteger(headerRow) && headerRow >= 0) {
        next.first = String(headerRow + 2);
        if (Number(next.last) - 1 < headerRow + 1) next.last = String(gridLength);
      }
    }
    setDraft(next);
    commit(next);
  }

  return (
    <div className="grid gap-3">
      {rangeError ? <p role="alert" className="text-base">{rangeError}</p> : null}
    <div className="grid gap-3 sm:grid-cols-3">
      {(
        [
          ["header", "Header row"],
          ["first", "First row"],
          ["last", "Last row"],
          ["firstCol", "First column"],
          ["lastCol", "Last column"],
        ] as const
      ).map(([key, label]) => (
        <label key={key} className="grid gap-1 text-base">
          {label}
          <input
            className="h-11 border border-border bg-background px-3"
            inputMode="numeric"
            value={values[key]}
            onChange={(event) => change(key, event.currentTarget.value)}
          />
        </label>
      ))}
    </div>
    </div>
  );
}
