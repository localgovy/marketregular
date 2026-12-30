"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ImportDesk } from "@/components/imports/import-desk";
import { parseDeskMessage, sameFrame, snapshotWithImportedPrices, type DeskEnvelope } from "@/lib/imports/desk-channel";
import type { MarketImportSnapshot, VendorImportSnapshot } from "@/lib/imports/snapshot";

function subscribe(onStoreChange: () => void) {
  window.addEventListener("hashchange", onStoreChange);
  return () => window.removeEventListener("hashchange", onStoreChange);
}

function readFrameMode(): "framed" | "direct" {
  return window.parent !== window ? "framed" : "direct";
}

function readHash() {
  return window.location.hash;
}

export function ImportFrame({ fixture }: {
  fixture?: { market: MarketImportSnapshot; vendor: VendorImportSnapshot };
}) {
  const mode = useSyncExternalStore<"framed" | "direct" | null>(subscribe, readFrameMode, () => null);
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const [envelope, setEnvelope] = useState<DeskEnvelope | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [savePending, setSavePending] = useState(false);

  useEffect(() => {
    if (mode !== "framed" || fixture) return;
    function onMessage(event: MessageEvent) {
      if (!sameFrame(event, { origin: window.location.origin, source: window.parent })) return;
      const parsed = parseDeskMessage(event.data, window.location.hash);
      if (parsed) setEnvelope(parsed);
      if (event.data?.type === "mr-import-pending") setSavePending(event.data.pending === true);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || savePending) return;
      event.preventDefault();
      window.parent.postMessage({ type: "mr-import-cancel" }, window.location.origin);
    }
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown);
    window.parent.postMessage({ type: "mr-import-ready" }, window.location.origin);
    const timer = window.setTimeout(() => setGaveUp(true), 1500);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(timer);
    };
  }, [mode, fixture, savePending]);

  useEffect(() => {
    if (mode !== "framed" || fixture) return;
    window.parent.postMessage({ type: "mr-import-pending", pending: savePending }, window.location.origin);
  }, [mode, fixture, savePending]);

  const vendor = hash.startsWith("#vendor");
  const shown = fixture ? { snapshot: vendor ? fixture.vendor : fixture.market, writesEnabled: false } : envelope;

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-6">
      {shown ? (
        <>
          {fixture ? (
            <>
              <h1>{vendor ? "Check prices" : "Check a vendor list"}</h1>
              <p className="type-lede text-muted-foreground">{shown.snapshot.listingName}</p>
            </>
          ) : null}
          <ImportDesk
            snapshot={shown.snapshot}
            writesEnabled={shown.writesEnabled}
            onApplied={(items) => setEnvelope((current) => current && ({
              ...current, snapshot: snapshotWithImportedPrices(current.snapshot, items),
            }))}
            onPendingChange={setSavePending}
          />
        </>
      ) : (
        <p role="status" className="text-base">
          {mode === "direct"
            ? "Open this from Menu or Vendors."
            : gaveUp
              ? (vendor ? "Start again from Menu." : "Start again from Vendors.")
              : "Loading the spreadsheet check."}
        </p>
      )}
    </div>
  );
}
