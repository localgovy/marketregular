"use client";

import { useState } from "react";
import { importChip, importChipOff, importChipOn, importQuiet, importSecondary, importStatus } from "@/components/imports/chrome";
import type { ReviewResult, ReviewRow, ReviewState } from "@/lib/imports/diff";
import { formatPrice } from "@/lib/format";
import { foldLabel } from "@/lib/imports/normalize";
import { priceChangeAllowed } from "@/lib/imports/present";
import { suggestedPriceBatch } from "@/lib/imports/state";
import type { ImportSnapshot } from "@/lib/imports/snapshot";
import { WEEKDAYS } from "@/lib/constants";
import { cn } from "@/lib/utils";

const PAGE = 20;

type Band = "needs" | "ready" | "same" | "out";

const BAND_LABEL: Record<Band, string> = {
  needs: "Needs a look",
  ready: "Ready",
  same: "Already matches",
  out: "Left out",
};

const STATE_LABEL: Record<ReviewState, string> = {
  ready: "Ready",
  review: "Needs a look",
  unchanged: "Already matches",
  excluded: "Left out",
  held: "Needs a look",
};

function bandFor(state: ReviewState): Band {
  if (state === "ready") return "ready";
  if (state === "unchanged") return "same";
  if (state === "excluded") return "out";
  return "needs";
}

function rowTitle(row: ReviewRow, snapshot: ImportSnapshot) {
  if (snapshot.kind === "vendor" && row.itemName?.trim()) return row.itemName.trim();
  const vendor = row.fields.find((field) => field.field === "vendorCandidate")?.display.trim();
  if (vendor) return vendor;
  if (/heading/i.test(row.reason)) return "Heading";
  return "This row";
}

function dayList(days: readonly number[]) {
  return days.map((day) => WEEKDAYS[day]).filter(Boolean).join(", ");
}

function marketMeta(row: ReviewRow) {
  const parts: string[] = [];
  if (row.stall?.trim()) parts.push(`Stall ${row.stall.trim()}`);
  if (row.weekdays?.length) parts.push(dayList(row.weekdays));
  return parts.join(". ");
}

export function ReviewStep({
  snapshot,
  review,
  warnings,
  onSelect,
  onConfirm,
  onUseSuggested,
}: {
  snapshot: ImportSnapshot;
  review: ReviewResult;
  warnings: string[];
  onSelect: (sourceRow: number, recordId: string) => void;
  onConfirm: (sourceRow: number, recordId: string) => void;
  onUseSuggested: (next: Record<number, string>) => void;
}) {
  const counts: Record<Band, number> = { needs: 0, ready: 0, same: 0, out: 0 };
  for (const row of review.rows) counts[bandFor(row.state)] += 1;
  const [picked, setPicked] = useState<Band | null>(null);
  const fallback: Band = counts.needs ? "needs" : counts.ready ? "ready" : counts.same ? "same" : "out";
  const filter = picked && counts[picked] > 0 ? picked : fallback;
  const [page, setPage] = useState(0);
  const [openCells, setOpenCells] = useState<number | null>(null);
  const [picking, setPicking] = useState<Record<number, boolean>>({});
  const [confirmBatch, setConfirmBatch] = useState(false);
  const visibleRows = review.rows.filter((row) => bandFor(row.state) === filter);
  const pages = Math.max(1, Math.ceil(visibleRows.length / PAGE));
  const safePage = Math.min(page, pages - 1);
  const visible = visibleRows.slice(safePage * PAGE, safePage * PAGE + PAGE);
  const batch = suggestedPriceBatch(review.rows);
  const batchCount = Object.keys(batch).length;
  const readyCount = review.rows.filter((row) => row.includeInBatch || row.state === "ready").length;
  const taken = new Set(review.rows.flatMap((row) => (row.selectedRecordId ? [row.selectedRecordId] : [])));
  const suggestionCounts = new Map<string, number>();
  for (const row of review.rows) {
    if (!row.suggestedRecordId || row.selectedRecordId) continue;
    suggestionCounts.set(row.suggestedRecordId, (suggestionCounts.get(row.suggestedRecordId) ?? 0) + 1);
  }

  function chooseFilter(next: Band) {
    setPicked(next);
    setPage(0);
  }

  return (
    <div className="grid gap-4">
      {warnings.map((warning) => (
        <p key={warning} className="text-sm text-muted-foreground">
          {warning}
        </p>
      ))}
      {review.abstain ? <p className="text-base">{review.abstain}</p> : null}
      <p className="text-base" aria-live="polite">
        {snapshot.kind === "vendor"
          ? `${readyCount} ${readyCount === 1 ? "price" : "prices"} can be updated. ${counts.needs} ${counts.needs === 1 ? "row needs" : "rows need"} a look. ${counts.out} ${counts.out === 1 ? "row was" : "rows were"} left out.`
          : `${counts.needs} ${counts.needs === 1 ? "row needs" : "rows need"} a look. ${counts.out} ${counts.out === 1 ? "row was" : "rows were"} left out.`}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Row groups">
        {(Object.keys(BAND_LABEL) as Band[]).filter((band) => counts[band] > 0).map((band) => (
          <button
            key={band}
            type="button"
            aria-pressed={filter === band}
            className={cn(importChip, filter === band ? importChipOn : importChipOff)}
            onClick={() => chooseFilter(band)}
          >
            {BAND_LABEL[band]}
            <span className="type-nums">{counts[band]}</span>
          </button>
        ))}
      </div>
      {snapshot.kind === "vendor" && batchCount >= 2 ? (
        <div className="grid gap-2">
          <button
            type="button"
            className={importSecondary + " w-fit"}
            aria-expanded={confirmBatch}
            onClick={() => setConfirmBatch((open) => !open)}
          >
            Use {batchCount} suggested {batchCount === 1 ? "price" : "prices"}
          </button>
          {confirmBatch ? (
            <div className="grid gap-2">
              <p className="text-base">The displayed price can change. Buy and Reserve stay as they are.</p>
              <ul className="grid gap-1">
                {Object.entries(batch).map(([sourceRow, id]) => {
                  const row = review.rows.find((entry) => entry.sourceRow === Number(sourceRow));
                  const item = snapshot.menu.find((entry) => entry.id === id);
                  if (!row || !item) return null;
                  const now = formatPrice(item.priceCents);
                  const next = formatPrice(row.priceCents);
                  return (
                    <li key={sourceRow} className="text-base">
                      {item.name}.{" "}
                      {now ? (
                        <>
                          Now <span className="type-nums">{now}</span>.{" "}
                        </>
                      ) : (
                        "No price yet. "
                      )}
                      Sheet says <span className="type-nums">{next}</span>.
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className={importSecondary + " w-fit"}
                onClick={() => {
                  onUseSuggested(batch);
                  setConfirmBatch(false);
                }}
              >
                Use these prices
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {visible.length === 0 ? <p className="text-base text-muted-foreground">Nothing in this group.</p> : null}
      <ul className="grid gap-3">
        {visible.map((row) => (
          <li key={row.sourceRow} className="grid gap-2 border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 text-base font-medium break-words">{rowTitle(row, snapshot)}</p>
              <span className={cn(importStatus, row.state === "ready" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")}>
                {STATE_LABEL[row.state]}
              </span>
            </div>
            {snapshot.kind === "market" ? (
              <MarketRow row={row} snapshot={snapshot} />
            ) : (
              <VendorRow
                row={row}
                snapshot={snapshot}
                shared={row.suggestedRecordId != null && ((suggestionCounts.get(row.suggestedRecordId) ?? 0) > 1 || taken.has(row.suggestedRecordId))}
                picking={picking[row.sourceRow] === true}
                onPick={(open) => setPicking((current) => ({ ...current, [row.sourceRow]: open }))}
                onSelect={onSelect}
                onConfirm={onConfirm}
              />
            )}
            <button
              type="button"
              className={importQuiet + " w-fit"}
              aria-expanded={openCells === row.sourceRow}
              onClick={() => setOpenCells(openCells === row.sourceRow ? null : row.sourceRow)}
            >
              {openCells === row.sourceRow ? "Hide cells" : "Show cells"}
            </button>
            {openCells === row.sourceRow ? (
              <div className="overflow-x-auto">
                {row.fields.length === 0 ? <p className="text-base text-muted-foreground">{row.coordinate}</p> : null}
                {row.fields.map((field) => (
                  <p key={field.coordinate} className="text-base break-words">
                    <span className="text-muted-foreground">{field.coordinate} </span>
                    {field.display}
                  </p>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {pages > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={importQuiet} disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
            Previous
          </button>
          <p className="text-base">
            Page <span className="type-nums">{safePage + 1}</span> of <span className="type-nums">{pages}</span>
          </p>
          <button type="button" className={importQuiet} disabled={safePage + 1 >= pages} onClick={() => setPage(safePage + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MarketRow({
  row,
  snapshot,
}: {
  row: ReviewRow;
  snapshot: Extract<ImportSnapshot, { kind: "market" }>;
}) {
  const record = snapshot.roster.find((item) => item.id === row.suggestedRecordId);
  const sheet = marketMeta(row);
  return (
    <div className="grid gap-1">
      {record ? (
        <p className="text-base">
          On the market: {record.stall?.trim() ? `stall ${record.stall.trim()}` : "no stall label"}.
          {record.days.length ? ` ${dayList(record.days)}.` : " No weekly days."}
        </p>
      ) : null}
      {sheet ? <p className="text-base">On the sheet: {sheet}.</p> : null}
      <p className="text-base">{row.reason}</p>
    </div>
  );
}

function VendorRow({
  row,
  snapshot,
  shared,
  picking,
  onPick,
  onSelect,
  onConfirm,
}: {
  row: ReviewRow;
  snapshot: Extract<ImportSnapshot, { kind: "vendor" }>;
  shared: boolean;
  picking: boolean;
  onPick: (open: boolean) => void;
  onSelect: (sourceRow: number, recordId: string) => void;
  onConfirm: (sourceRow: number, recordId: string) => void;
}) {
  const menu = snapshot.menu;
  const selected = row.selectedRecordId ? menu.find((item) => item.id === row.selectedRecordId) ?? null : null;
  const suggested = row.suggestedRecordId ? menu.find((item) => item.id === row.suggestedRecordId) ?? null : null;
  const named = selected ?? suggested;
  const sheet = row.priceCents != null ? formatPrice(row.priceCents) : null;
  const now = named ? formatPrice(named.priceCents) : null;
  const unmatchedPrice = Boolean(!named && row.itemName && row.priceCents != null && row.state === "review");
  const canChoose = row.reason === "Pick one item for this price." || named != null || unmatchedPrice;
  const choices = menu.filter((item) => priceChangeAllowed(item) || item.id === row.selectedRecordId);
  const showPrice = Boolean(named && sheet && row.state !== "held" && row.state !== "excluded");
  const sheetName = row.itemName?.trim() ?? "";
  const differentName = Boolean(sheetName && named && foldLabel(sheetName) !== foldLabel(named.name));

  return (
    <div className="grid gap-2">
      {differentName && named ? (
        <p className="text-base">
          Sheet says {sheetName}. Menu item is {named.name}.
        </p>
      ) : null}
      {row.matchReason ? <p className="text-base">{row.matchReason}</p> : null}
      {row.publicEffect ? <p className="text-base">{row.publicEffect}</p> : null}
      {showPrice && named ? (
        <p className="text-base">
          {named.name}.{" "}
          {now && now === sheet ? (
            <>
              Already <span className="type-nums">{sheet}</span>.
            </>
          ) : (
            <>
              {now ? (
                <>
                  Now <span className="type-nums">{now}</span>.{" "}
                </>
              ) : (
                "No price yet. "
              )}
              Sheet says <span className="type-nums">{sheet}</span>.
            </>
          )}
        </p>
      ) : (
        <p className="text-base">{row.reason}</p>
      )}
      {showPrice && (row.needsPriceConfirm || row.needsFormulaConfirm) ? <p className="text-base">{row.reason}</p> : null}
      {shared && named && !selected ? <p className="text-base">Pick one item for this price.</p> : null}
      {named && !selected && !shared && row.state === "review" && !row.needsPriceConfirm && !row.needsFormulaConfirm ? (
        <button type="button" className={importSecondary + " w-fit"} onClick={() => onSelect(row.sourceRow, named.id)}>
          Use {named.name}
        </button>
      ) : null}
      {named && (row.needsPriceConfirm || row.needsFormulaConfirm) && row.state !== "held" && row.state !== "excluded" ? (
        <button type="button" className={importSecondary + " w-fit"} onClick={() => onConfirm(row.sourceRow, named.id)}>
          {row.needsFormulaConfirm ? "Confirm this formula result" : "Confirm this price"}
        </button>
      ) : null}
      {canChoose && choices.length > 0 && row.state !== "held" && row.state !== "excluded" ? (
        <button type="button" className={importQuiet + " w-fit"} aria-expanded={picking} onClick={() => onPick(!picking)}>
          {picking ? "Hide the menu" : named ? "A different item" : "Choose a menu item"}
        </button>
      ) : null}
      {picking && canChoose ? (
        <label className="grid gap-1 text-base">
          Menu item
          <select
            className="h-11 border border-border bg-background px-2 text-base"
            value={row.selectedRecordId ?? ""}
            onChange={(event) => onSelect(row.sourceRow, event.currentTarget.value)}
          >
            <option value="">Not this item</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}
