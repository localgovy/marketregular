"use client";

import { useId } from "react";
import { importPrimary, importSecondary } from "@/components/imports/chrome";
import { columnLabel, headerKey } from "@/lib/imports/normalize";
import { previewCellDisplay } from "@/lib/imports/privacy";
import type { CellGrid, TableRange } from "@/lib/imports/regions";

export function SourceStep({
  paste,
  reading,
  error,
  privacy,
  onChange,
  onRead,
  onError,
}: {
  paste: string;
  reading: boolean;
  error: string | null;
  privacy: string;
  onChange: (value: string) => void;
  onRead: (value: string | File) => void;
  onError: (message: string) => void;
}) {
  const pasteId = useId();

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={pasteId} className="text-base font-medium">
          Paste the cells
        </label>
        <textarea
          id={pasteId}
          rows={8}
          value={paste}
          className="min-h-32 w-full border border-border bg-background px-3 py-2 text-base"
          onChange={(event) => onChange(event.currentTarget.value)}
          onPaste={(event) => {
            const incoming = event.clipboardData.getData("text");
            if (!incoming.trim()) return;
            event.preventDefault();
            const el = event.currentTarget;
            const start = el.selectionStart ?? paste.length;
            const end = el.selectionEnd ?? paste.length;
            onRead(paste.slice(0, start) + incoming + paste.slice(end));
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={importPrimary}
            disabled={reading || !paste.trim()}
            onClick={() => onRead(paste)}
          >
            Read the cells
          </button>
          <label className={importSecondary + " cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"}>
            Choose a CSV or Excel file
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                  onError("This file is larger than 5 MB.");
                  return;
                }
                onRead(file);
              }}
            />
          </label>
        </div>
        <p className="text-base text-muted-foreground">{privacy}</p>
        <p className="text-sm text-muted-foreground">Include only the rows you want to check. Formulas aren’t calculated here.</p>
      </div>
      {error ? (
        <p role="alert" className="text-base text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SheetPreview({
  grid,
  range,
  visibility,
}: {
  grid: CellGrid;
  range: TableRange | null;
  visibility?: { hiddenRows: number[]; hiddenColumns: number[] };
}) {
  const start = range ? range.headerRow : 0;
  const end = range ? Math.min(grid.length, range.headerRow + 6) : Math.min(grid.length, 8);
  const hiddenRows = new Set(visibility?.hiddenRows ?? []);
  const hiddenColumns = new Set(visibility?.hiddenColumns ?? []);
  const rows = grid.slice(start, end).flatMap((row, offset) => (hiddenRows.has(start + offset) ? [] : [{ row, index: start + offset }]));
  if (!rows.length) return null;
  const firstColumn = range?.firstColumn ?? 0;
  const lastColumn = range?.lastColumn ?? Math.max(0, ...grid.map((row) => row.length)) - 1;
  const columns = Array.from({ length: lastColumn - firstColumn + 1 }, (_, offset) => firstColumn + offset).filter(
    (column) => !hiddenColumns.has(column),
  );
  const hidden = range ? range.lastRow > end - 1 : grid.length > end;
  const headers = grid[range ? range.headerRow : 0] ?? [];
  const fieldFor = (column: number) => {
    const key = headerKey(headers[column] ?? "");
    if (key === "sku" || key === "item code") return "sourceKey";
    if (key === "notes" || key === "note" || key === "description" || key === "item description") return "description";
    if (key === "item" || key === "product name" || key === "item name" || key === "name" || key === "product") return "item";
    return undefined;
  };

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto border border-border bg-card">
        <table className="w-max min-w-full text-left text-base">
          <thead>
            <tr>
              <th scope="col" className="px-3 py-2 font-medium text-muted-foreground">Row</th>
              {columns.map((column) => (
                <th key={column} scope="col" className="px-3 py-2 font-medium">
                  {columnLabel(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, index }) => (
              <tr key={index} className="border-t border-border">
                <th scope="row" className="px-3 py-2 font-medium text-muted-foreground">{index + 1}</th>
                {columns.map((column) => (
                  <td key={column} className="max-w-64 px-3 py-2 whitespace-pre-wrap break-words">
                    {previewCellDisplay(row[column] ?? "", fieldFor(column), headers[column] ?? "") || " "}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden ? <p className="text-sm text-muted-foreground">Showing the first rows.</p> : null}
    </div>
  );
}
