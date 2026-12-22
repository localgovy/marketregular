"use client";

import { useId } from "react";
import { importPrimary, importSecondary } from "@/components/imports/chrome";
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

export function SheetPreview({ grid, range }: { grid: CellGrid; range: TableRange | null }) {
  const start = range ? range.headerRow : 0;
  const end = range ? Math.min(grid.length, range.headerRow + 6) : Math.min(grid.length, 8);
  const rows = grid.slice(start, end);
  if (!rows.length) return null;
  const firstColumn = range?.firstColumn ?? 0;
  const lastColumn = range?.lastColumn ?? Math.max(0, ...rows.map((row) => row.length)) - 1;
  const hidden = range ? range.lastRow > end - 1 : grid.length > rows.length;

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto border border-border bg-card">
        {rows.map((row, offset) => {
          const cells: string[] = [];
          for (let column = firstColumn; column <= lastColumn; column += 1) cells.push(row[column] ?? "");
          return (
            <div
              key={start + offset}
              className="grid w-max min-w-full grid-flow-col auto-cols-[minmax(8rem,16rem)] gap-3 border-b border-border px-3 py-2 text-base last:border-b-0"
            >
              <span className="text-muted-foreground">{start + offset + 1}</span>
              {cells.map((value, columnIndex) => (
                <span key={columnIndex} className="whitespace-pre-wrap break-words">
                  {value || " "}
                </span>
              ))}
            </div>
          );
        })}
      </div>
      {hidden ? <p className="text-sm text-muted-foreground">Showing the first rows.</p> : null}
    </div>
  );
}
