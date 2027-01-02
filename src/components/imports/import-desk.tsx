"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { importPrimary, importQuiet, importSecondary } from "@/components/imports/chrome";
import { SheetAdjustments } from "@/components/imports/mapping-step";
import { ImportReceipt } from "@/components/imports/receipt";
import { ReviewStep } from "@/components/imports/review-step";
import { SheetPreview, SourceStep } from "@/components/imports/source-step";
import type { ColumnOverrides } from "@/lib/imports/classify";
import { formatPrice } from "@/lib/format";
import { menuOverlaysForSnapshot } from "@/lib/imports/desk-channel";
import { publicAppliedItems, type PriceRequest } from "@/lib/imports/privacy";
import {
  columnPicture,
  inferMarketPurpose,
  inferPriceLocale,
} from "@/lib/imports/present";
import type { CellGrid, TableRange } from "@/lib/imports/regions";
import { presentGrid } from "@/lib/imports/regions";
import type { ImportSnapshot } from "@/lib/imports/snapshot";
import { TEXT_EXPORT_NOTE } from "@/lib/imports/sources/limits";
import { decodeImportText } from "@/lib/imports/sources/delimited";
import { type CellMeta, type SheetInfo, type SheetVisibility } from "@/lib/imports/sources/cells";
import { looksLikeXls, looksLikeXlsx } from "@/lib/imports/sources/xlsx";
import { readDelimited, readXlsx } from "@/lib/imports/sources/worker-client";
import type { MoneyUnit } from "@/lib/imports/diff";
import { claimApply, type ImportedMenuPrice } from "@/lib/imports/forms";
import { priceCheckAttempt, priceSelectionSignature, saveCheckedPrices, type SaveReceipt } from "@/lib/imports/save-client";
import { canCommitPrices, emptyDesk, reviewDesk, selectedPriceItems, type ImportPurpose } from "@/lib/imports/state";

function subscribe() {
  return () => undefined;
}

function readFramed() {
  return window.parent !== window;
}

function parentAllowsApply(formsDirty?: () => boolean): Promise<"ok" | "dirty" | "silent"> {
  if (formsDirty) return Promise.resolve(formsDirty() ? "dirty" : "ok");
  if (typeof window === "undefined" || window.parent === window) return Promise.resolve("ok");
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    const timeout = window.setTimeout(() => finish("silent"), 1000);
    function finish(value: "ok" | "dirty" | "silent") {
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      resolve(value);
    }
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type !== "mr-import-dirty-result" || event.data.requestId !== requestId) return;
      finish(event.data.dirty === true ? "dirty" : "ok");
    }
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "mr-import-dirty", requestId }, window.location.origin);
  });
}

function usefulWarning(warning: string) {
  if (warning === TEXT_EXPORT_NOTE) return false;
  if (warning.startsWith("Column ")) return false;
  if (warning.includes("both look like the same field")) return false;
  return true;
}

type ServerPrice = { id: string; currentCents: number | null; priceCents: number };
type ServerCheck = ReturnType<typeof priceCheckAttempt> & {
  checked?: { proof: unknown; items: ServerPrice[] };
  uncertain?: boolean;
};

function serverPrices(value: unknown): ServerPrice[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const items: ServerPrice[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as { id?: unknown; currentCents?: unknown; priceCents?: unknown };
    if (typeof row.id !== "string" || typeof row.priceCents !== "number") return null;
    if (!(row.currentCents == null || typeof row.currentCents === "number")) return null;
    items.push({ id: row.id, currentCents: row.currentCents ?? null, priceCents: row.priceCents });
  }
  return items;
}

export function ImportDesk({
  snapshot,
  writesEnabled,
  onApplied,
  onClose,
  formsDirty,
  onPendingChange,
}: {
  snapshot: ImportSnapshot;
  writesEnabled: boolean;
  onApplied?: (items: ImportedMenuPrice[]) => void;
  onClose?: () => void;
  formsDirty?: () => boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const framed = useSyncExternalStore(subscribe, readFramed, () => false);
  const readRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);
  const [phase, setPhase] = useState<"paste" | "result">("paste");
  const [paste, setPaste] = useState("");
  const [grid, setGrid] = useState<CellGrid>([]);
  const [cells, setCells] = useState<CellMeta[][] | undefined>(undefined);
  const [visibility, setVisibility] = useState<SheetVisibility | undefined>(undefined);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  const [xlsxBuffer, setXlsxBuffer] = useState<ArrayBuffer | null>(null);
  const [range, setRange] = useState<TableRange | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [purposeChoice, setPurposeChoice] = useState<ImportPurpose | "auto">("auto");
  const [localeChoice, setLocaleChoice] = useState<"en-CA" | "fr-CA" | "auto">("auto");
  const [overrides, setOverrides] = useState<ColumnOverrides>({});
  const [selections, setSelections] = useState<Record<number, string>>({});
  const [moneyUnit, setMoneyUnit] = useState<MoneyUnit | null>(null);
  const [confirmedRows, setConfirmedRows] = useState<number[]>([]);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ changed: number; replay: boolean } | null>(null);
  const [serverCheck, setServerCheck] = useState<ServerCheck | null>(null);
  const [replayWait, setReplayWait] = useState<string | null>(null);
  const snapshotKey = snapshot.kind === "vendor"
    ? snapshot.menu.map((item) => `${item.id}:${item.revision}`).join("|")
    : snapshot.listingId;
  const waitingForReplay = replayWait !== null && snapshotKey === replayWait;

  const picture = useMemo(
    () => columnPicture(snapshot.kind === "vendor" ? "menu" : "roster", grid, range, overrides, visibility),
    [snapshot.kind, grid, range, overrides, visibility],
  );
  const inferredPurpose = useMemo(
    () => (snapshot.kind === "market" ? inferMarketPurpose(grid, range, [...(overrides.skip ?? []), ...(visibility?.hiddenColumns ?? [])]) : null),
    [snapshot.kind, grid, range, overrides, visibility],
  );
  const inferredLocale = useMemo(
    () => (snapshot.kind === "vendor" ? inferPriceLocale(grid, range, picture.retailIndex, visibility) : null),
    [snapshot.kind, grid, range, picture.retailIndex, visibility],
  );
  const purpose: ImportPurpose | null =
    snapshot.kind === "vendor" ? "menu" : purposeChoice === "auto" ? (inferredPurpose === "ask" || !inferredPurpose ? null : inferredPurpose) : purposeChoice;
  const locale = snapshot.kind === "vendor" ? (localeChoice === "auto" ? inferredLocale : localeChoice) : null;
  const desk = useMemo(() => {
    const next = emptyDesk(snapshot);
    if (purpose) next.purpose = purpose;
    next.locale = locale;
    next.grid = grid;
    next.range = range;
    next.skip = [...(overrides.skip ?? [])];
    next.fields = [...(overrides.fields ?? [])];
    next.selections = selections;
    next.moneyUnit = moneyUnit;
    next.confirmedRows = confirmedRows;
    next.sourceWarning = note;
    next.cells = cells;
    next.visibility = visibility;
    return next;
  }, [snapshot, purpose, locale, grid, range, overrides, selections, moneyUnit, confirmedRows, note, cells, visibility]);
  const review = useMemo(() => (purpose && range ? reviewDesk(desk) : null), [desk, purpose, range]);
  const ready = review?.counts.ready ?? 0;
  const duplicateSelection = useMemo(() => {
    if (!review) return false;
    const counts = new Map<string, number>();
    for (const row of review.rows) {
      if (!row.selectedRecordId) continue;
      counts.set(row.selectedRecordId, (counts.get(row.selectedRecordId) ?? 0) + 1);
    }
    return [...counts.values()].some((count) => count > 1);
  }, [review]);
  const privacy =
    snapshot.kind === "vendor" && writesEnabled
      ? "The sheet stays in this browser. Only the prices you update are saved."
      : "The sheet stays in this browser. This check does not change your listing.";
  const priced = useMemo(() => selectedPriceItems(desk, review ?? undefined), [desk, review]);
  const signature = useMemo(
    () => (snapshot.kind === "vendor" && priced.length > 0 ? priceSelectionSignature(snapshot.listingId, priced) : null),
    [priced, snapshot.kind, snapshot.listingId],
  );
  if (serverCheck && !serverCheck.uncertain && serverCheck.signature !== signature) setServerCheck(null);
  const attempt = serverCheck && (serverCheck.uncertain || serverCheck.signature === signature) ? serverCheck : null;
  const checked = attempt?.checked;
  const canApply = canCommitPrices(snapshot.kind, writesEnabled);
  const hosted = framed || Boolean(onClose);

  useEffect(() => {
    function stop() {
      readRef.current?.abort();
    }
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [snapshot.listingId]);

  useEffect(() => {
    onPendingChange?.(pending || Boolean(attempt?.uncertain));
  }, [pending, attempt?.uncertain, onPendingChange]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || !(pending || attempt?.uncertain)) return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [pending, attempt?.uncertain]);

  function closeFrame() {
    if (onClose) {
      onClose();
      return;
    }
    if (window.parent === window) return;
    window.parent.postMessage({ type: "mr-import-cancel" }, window.location.origin);
  }

  async function accept(source: string | File) {
    readRef.current?.abort();
    const controller = new AbortController();
    readRef.current = controller;
    setReceipt(null);
    setServerCheck(null);
    setReading(true);
    setSourceError(null);
    let result: Awaited<ReturnType<typeof readDelimited>>;
    try {
      if (typeof source === "string") {
        setPaste(source);
        result = await readDelimited(source, controller.signal);
      } else {
        const bytes = new Uint8Array(await source.arrayBuffer());
        if (looksLikeXls(bytes) || source.name.toLowerCase().endsWith(".xls")) {
          setReading(false);
          setSourceError("This is an older Excel file. Export a CSV, or copy the cells.");
          return;
        }
        if (looksLikeXlsx(bytes)) {
          setPaste("");
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          setXlsxBuffer(buffer);
          result = await readXlsx(buffer.slice(0), controller.signal);
        } else {
          const decoded = decodeImportText(bytes);
          setPaste(decoded.text);
          result = await readDelimited(decoded.text, controller.signal);
          if (result.ok && decoded.windows) {
            result = { ...result, note: `${result.note} This file was read as a Windows spreadsheet export.` };
          }
        }
      }
    } catch {
      if (controller.signal.aborted) {
        setReading(false);
        return;
      }
      setReading(false);
      setSourceError("That file couldn’t be read. Try choosing it again.");
      return;
    }
    if (controller.signal.aborted) {
      setReading(false);
      return;
    }
    setReading(false);
    if (!result.ok) {
      setSourceError(result.error);
      setPhase("paste");
      return;
    }
    const presented = presentGrid(result.grid, result.visibility, result.cells);
    setGrid(presented.grid);
    setCells(presented.cells);
    setVisibility(presented.visibility);
    setSheets(result.sheets ?? []);
    setSheetIndex(result.sheets?.find((sheet) => !sheet.hidden)?.index ?? null);
    setNote(result.note);
    setRange(result.needsSheetChoice ? null : presented.suggestion.ok ? presented.suggestion.range : null);
    setOverrides({});
    setSelections({});
    setMoneyUnit(null);
    setConfirmedRows([]);
    setPurposeChoice("auto");
    setLocaleChoice("auto");
    setMessage(result.needsSheetChoice ? "This file has more than one sheet. Choose the sheet to check." : presented.suggestion.ok ? null : presented.suggestion.abstain);
    setPhase("result");
  }

  async function chooseSheet(index: number) {
    if (!xlsxBuffer) return;
    readRef.current?.abort();
    const controller = new AbortController();
    readRef.current = controller;
    setReading(true);
    const result = await readXlsx(xlsxBuffer.slice(0), controller.signal, index);
    if (controller.signal.aborted) {
      setReading(false);
      return;
    }
    setReading(false);
    if (!result.ok) {
      setSourceError(result.error);
      setMessage(result.error);
      return;
    }
    const presented = presentGrid(result.grid, result.visibility, result.cells);
    setSheetIndex(index);
    setGrid(presented.grid);
    setCells(presented.cells);
    setVisibility(presented.visibility);
    setNote(result.note);
    setRange(presented.suggestion.ok ? presented.suggestion.range : null);
    setOverrides({});
    setSelections({});
    setMoneyUnit(null);
    setConfirmedRows([]);
    setPurposeChoice("auto");
    setLocaleChoice("auto");
    setServerCheck(null);
    setSourceError(null);
    setMessage(presented.suggestion.ok ? null : presented.suggestion.abstain);
  }

  function updateOverrides(next: ColumnOverrides) {
    setOverrides(next);
    setSelections({});
    setConfirmedRows([]);
    setServerCheck(null);
  }

  function updateRange(next: TableRange) {
    setRange(next);
    setMessage(null);
    setSelections({});
    setMoneyUnit(null);
    setConfirmedRows([]);
    setServerCheck(null);
  }

  function chooseMoneyUnit(next: MoneyUnit) {
    setMoneyUnit(next);
    setSelections({});
    setConfirmedRows([]);
    setServerCheck(null);
  }

  function chooseLocale(next: "en-CA" | "fr-CA") {
    setLocaleChoice(next);
    setSelections({});
    setConfirmedRows([]);
    setServerCheck(null);
  }

  function finishSaved({ items, changed, replay }: SaveReceipt, body: PriceRequest) {
    const checkedRevisions = new Map(body.items.map((item) => [item.id, item.revision]));
    // A receipt projects the current rows, which may have changed since this import.
    // Refresh the parent instead of attaching a newer revision to old editor fields.
    const overlays = replay ? [] : menuOverlaysForSnapshot(snapshot, publicAppliedItems(items).map((item) => ({
      ...item, baseRevision: checkedRevisions.get(item.id),
    })));
    setReceipt({ changed, replay });
    setServerCheck(null);
    if (replay) setReplayWait(snapshotKey);
    onApplied?.(overlays);
    if (!onClose && window.parent !== window) {
      window.parent.postMessage(
        { type: "mr-import-applied", items: overlays },
        window.location.origin,
      );
    }
    setMessage(null);
  }

  async function apply() {
    if (!claimApply(pendingRef)) return;
    setPending(true);
    setMessage(null);
    try {
      if (!signature && !attempt?.uncertain) {
        setMessage("Those prices could not be checked.");
        return;
      }
      if (duplicateSelection && !attempt?.uncertain) {
        setMessage("Those rows share one item.");
        return;
      }
      const gate = await parentAllowsApply(formsDirty);
      if (gate === "dirty") {
        setMessage(attempt?.uncertain
          ? "We couldn’t confirm the save. Finish the open item before retrying."
          : "Save or finish the open item before applying prices.");
        return;
      }
      if (gate === "silent") {
        setMessage(attempt?.uncertain
          ? "We couldn’t confirm the save. Check the prices in Menu."
          : "We couldn’t reach Menu. Close this and try again.");
        return;
      }
      let next: ServerCheck;
      try {
        next = attempt?.uncertain ? attempt : priceCheckAttempt(snapshot.listingId, priced, attempt);
      } catch (error) {
        const text = error instanceof Error ? error.message : "";
        setMessage(text.includes("Choose each item once") ? "Those rows share one item." : "Those prices could not be checked.");
        return;
      }
      setServerCheck(next);
      if (!next.checked) {
        const preview = await fetch("/api/owner-import/preview", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(next.body),
          signal: AbortSignal.timeout(10_000),
        });
        const result = (await preview.json()) as { error?: string; proof?: unknown; items?: unknown };
        const items = serverPrices(result.items);
        if (!preview.ok || !result.proof || !items) {
          setMessage(result.error ?? "Those prices could not be checked.");
          return;
        }
        setServerCheck({ ...next, checked: { proof: result.proof, items } });
        return;
      }
      const saved = await saveCheckedPrices(next.body, next.checked.proof, next.uncertain === true);
      if (saved.kind === "saved") {
        finishSaved(saved.receipt, next.body);
      } else if (saved.kind === "rejected") {
        setServerCheck(null);
        setMessage(saved.message === "Choose each item once." ? "Those rows share one item." : saved.message);
      } else {
        setServerCheck({ ...next, uncertain: true });
        setMessage("We couldn’t confirm the save. Retry or check the prices in Menu.");
      }
    } catch {
      if (checked && attempt) {
        setServerCheck({ ...attempt, uncertain: true });
        setMessage("We couldn’t confirm the save. Retry or check the prices in Menu.");
      } else {
        setMessage("Those prices could not be checked. Try again.");
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p role="status" className={reading ? "text-base" : "sr-only"}>
        {reading ? "Reading the cells." : ""}
      </p>
      {phase === "paste" ? (
        <>
          <SourceStep
            paste={paste}
            reading={reading}
            error={sourceError}
            privacy={privacy}
            onChange={setPaste}
            onRead={(text) => void accept(text)}
            onError={setSourceError}
          />
          {grid.length > 0 ? (
            <button type="button" className={importQuiet + " w-fit"} onClick={() => setPhase("result")}>
              Back to the check
            </button>
          ) : null}
        </>
      ) : (
        <>
          <fieldset disabled={pending || attempt?.uncertain} className="contents">
          <button type="button" className={importQuiet + " w-fit"} disabled={waitingForReplay} onClick={() => {
            readRef.current?.abort();
            setReading(false);
            setServerCheck(null);
            setPaste("");
            setGrid([]);
            setCells(undefined);
            setVisibility(undefined);
            setSheets([]);
            setSheetIndex(null);
            setXlsxBuffer(null);
            setRange(null);
            setOverrides({});
            setSelections({});
            setMoneyUnit(null);
            setConfirmedRows([]);
            setNote(null);
            setMessage(null);
            setReceipt(null);
            setReplayWait(null);
            setPhase("paste");
          }}>
            Paste again
          </button>
          {waitingForReplay ? (
            <p className="text-base">If you close this window before the save is confirmed, check the prices in Menu.</p>
          ) : null}
          {sheets.filter((sheet) => !sheet.hidden).length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="text-base font-medium">Which sheet should we check?</legend>
              {sheets.filter((sheet) => !sheet.hidden).map((sheet) => (
                <label key={sheet.index} className="flex items-center gap-2 text-base">
                  <input
                    type="radio"
                    name="import-sheet"
                    checked={sheetIndex === sheet.index}
                    onChange={() => void chooseSheet(sheet.index)}
                  />
                  {sheet.name}
                </label>
              ))}
            </fieldset>
          ) : null}
          {range ? <SheetPreview grid={grid} range={range} visibility={visibility} /> : null}
          {range || sheets.filter((sheet) => !sheet.hidden).length <= 1 ? (
          <SheetAdjustments
            kind={snapshot.kind === "vendor" ? "menu" : "roster"}
            noun={snapshot.kind === "market" ? "vendors" : "items"}
            grid={grid}
            range={range}
            overrides={overrides}
            picture={picture}
            notice={message && !range ? message : null}
            onRange={updateRange}
            onOverrides={updateOverrides}
          />
          ) : message ? <p className="text-base">{message}</p> : null}
          {range && snapshot.kind === "market" ? (
            <fieldset className="grid gap-2">
              <legend className="text-base font-medium">Is this everyone who applied, or the people who are coming?</legend>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-purpose" checked={purpose === "applications"} onChange={() => { setPurposeChoice("applications"); setSelections({}); setConfirmedRows([]); setServerCheck(null); }} />
                Everyone who applied
              </label>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-purpose" checked={purpose === "confirmed-roster"} onChange={() => { setPurposeChoice("confirmed-roster"); setSelections({}); setConfirmedRows([]); setServerCheck(null); }} />
                The people who are coming
              </label>
            </fieldset>
          ) : null}
          {snapshot.kind === "vendor" && picture.retailIndex != null && locale ? (
            <p className="text-base">
              Read as {locale === "en-CA" ? "Canadian dollars" : "French amounts"}.{" "}
              <button
                type="button"
                className={importQuiet}
                onClick={() => chooseLocale(locale === "en-CA" ? "fr-CA" : "en-CA")}
              >
                {locale === "en-CA" ? "Use French amounts" : "Use English amounts"}
              </button>
            </p>
          ) : null}
          {snapshot.kind === "vendor" && picture.retailIndex != null && !locale ? (
            <fieldset className="grid gap-2">
              <legend className="text-base font-medium">How are the prices written?</legend>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-locale" checked={localeChoice === "en-CA"} onChange={() => chooseLocale("en-CA")} />
                English amounts, such as $7.50
              </label>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-locale" checked={localeChoice === "fr-CA"} onChange={() => chooseLocale("fr-CA")} />
                French amounts, such as 7,50 $
              </label>
            </fieldset>
          ) : null}
          {snapshot.kind === "market" ? (
            <p className="text-base">This check does not change who is on the market. Add or edit vendors on this page.</p>
          ) : null}
          {review?.amountUnitRequired ? (
            <fieldset className="grid gap-2">
              <legend className="text-base font-medium">These amounts have no cents written.</legend>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-money-unit" checked={moneyUnit === "dollars"} onChange={() => chooseMoneyUnit("dollars")} />
                Read as dollars
              </label>
              <label className="flex items-center gap-2 text-base">
                <input type="radio" name="import-money-unit" checked={moneyUnit === "cents"} onChange={() => chooseMoneyUnit("cents")} />
                Read as cents
              </label>
            </fieldset>
          ) : moneyUnit ? (
            <p className="text-base">
              Read as {moneyUnit === "cents" ? "cents" : "dollars"}.{" "}
              <button type="button" className={importQuiet} onClick={() => chooseMoneyUnit(moneyUnit === "cents" ? "dollars" : "cents")}>
                {moneyUnit === "cents" ? "Read as dollars" : "Read as cents"}
              </button>
            </p>
          ) : null}
          {sourceError ? <p role="alert" className="text-base">{sourceError}</p> : null}
          {range && review ? (
            <ReviewStep
              key={`${sheetIndex ?? "sheet"}-${range.headerRow}-${range.firstRow}-${range.lastRow}`}
              snapshot={snapshot}
              review={review}
              warnings={review.warnings.filter((warning) => usefulWarning(warning) && !warning.includes("Choose dollars or cents"))}
              onSelect={(sourceRow, recordId) => {
                setConfirmedRows((current) => current.filter((row) => row !== sourceRow));
                setSelections((current) => {
                  const next = { ...current };
                  if (!recordId) delete next[sourceRow];
                  else next[sourceRow] = recordId;
                  return next;
                });
              }}
              onConfirm={(sourceRow, recordId) => {
                setSelections((current) => ({ ...current, [sourceRow]: recordId }));
                setConfirmedRows((current) => (current.includes(sourceRow) ? current : [...current, sourceRow]));
              }}
              onUseSuggested={(next) => setSelections((current) => ({ ...current, ...next }))}
            />
          ) : null}
          {checked && snapshot.kind === "vendor" ? (
            <div className="grid gap-2">
              <p className="text-base">The displayed price can change. Buy and Reserve stay as they are.</p>
              <ul className="grid gap-2">
                {checked.items.map((item) => {
                  const name = snapshot.menu.find((entry) => entry.id === item.id)?.name ?? "Menu item";
                  const now = formatPrice(item.currentCents);
                  const next = formatPrice(item.priceCents);
                  return (
                    <li key={item.id} className="text-base">
                      {name}.{" "}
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
            </div>
          ) : null}
          </fieldset>
          {receipt ? <ImportReceipt changed={receipt.changed} replay={receipt.replay} /> : null}
          {duplicateSelection ? (
            <p role="alert" className="text-base">
              Those rows share one item.
            </p>
          ) : null}
          {ready > 80 ? (
            <p role="alert" className="text-base">
              Choose 80 prices or fewer.
            </p>
          ) : null}
          {attempt?.uncertain ? (
            <p className="text-base">If you close this window before the save is confirmed, check the prices in Menu.</p>
          ) : null}
          {message && range && message !== "Those rows share one item." ? (
            <p role="alert" className="text-base">
              {message}
            </p>
          ) : null}
          {receipt && hosted ? (
            <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background px-4 py-3">
              <button type="button" className={importPrimary} onClick={closeFrame}>
                Done
              </button>
            </div>
          ) : canApply && !receipt ? (
            <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background px-4 py-3">
              <button
                type="button"
                className={importPrimary}
                disabled={pending || (!attempt?.uncertain && (ready === 0 || ready > 80 || duplicateSelection))}
                onClick={() => void apply()}
              >
                {pending
                  ? (checked ? "Saving prices…" : "Checking prices…")
                  : attempt?.uncertain
                    ? "Retry save"
                    : checked
                      ? `Update ${checked.items.length} ${checked.items.length === 1 ? "price" : "prices"}`
                      : `Check ${ready} ${ready === 1 ? "price" : "prices"}`}
              </button>
            </div>
          ) : hosted ? (
            <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background px-4 py-3">
              <button type="button" className={importSecondary} onClick={closeFrame}>
                {snapshot.kind === "market" ? "Back to vendors" : "Back to menu"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
