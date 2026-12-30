"use client";

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { menuFormsDirty, type ImportedMenuPrice } from "@/lib/imports/forms";
import { importFrameHash, menuOverlaysForSnapshot } from "@/lib/imports/desk-channel";
import { IMPORT_DESK_PATH } from "@/lib/imports/paths";
import type { ImportSnapshot } from "@/lib/imports/snapshot";

export function ImportDialog({
  open,
  frame,
  snapshot,
  writesEnabled,
  returnFocus,
  onOpenChange,
  onApplied,
}: {
  open: boolean;
  frame: number;
  snapshot: ImportSnapshot;
  writesEnabled: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onOpenChange: (open: boolean) => void;
  onApplied?: (items: ImportedMenuPrice[]) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [savePending, setSavePending] = useState(false);
  const title = snapshot.kind === "market" ? "Check a vendor list" : writesEnabled ? "Update prices" : "Check prices";
  const description =
    snapshot.kind === "market"
      ? `${snapshot.listingName}. This check does not change who is on the market.`
      : writesEnabled
        ? `${snapshot.listingName}. Only the prices you update are saved.`
        : `${snapshot.listingName}. This check does not change your menu.`;
  const src = `${IMPORT_DESK_PATH}${importFrameHash(snapshot)}`;

  const receive = useEffectEvent((event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const frameWindow = iframeRef.current?.contentWindow;
    if (!frameWindow || event.source !== frameWindow) return;
    if (event.data?.type === "mr-import-ready") {
      frameWindow.postMessage({ type: "mr-import-snapshot", snapshot, writesEnabled }, window.location.origin);
    }
    if (event.data?.type === "mr-import-pending") setSavePending(event.data.pending === true);
    if (event.data?.type === "mr-import-cancel") {
      if (!savePending) onOpenChange(false);
    }
    if (event.data?.type === "mr-import-applied" && Array.isArray(event.data.items)) {
      onApplied?.(menuOverlaysForSnapshot(snapshot, event.data.items));
    }
    if (event.data?.type === "mr-import-dirty") {
      frameWindow.postMessage(
        { type: "mr-import-dirty-result", requestId: event.data.requestId, dirty: menuFormsDirty(document) },
        window.location.origin,
      );
    }
  });

  useEffect(() => {
    if (!open) return;
    const onMessage = (event: MessageEvent) => receive(event);
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    iframeRef.current?.contentWindow?.postMessage(
      { type: "mr-import-snapshot", snapshot, writesEnabled },
      window.location.origin,
    );
  }, [open, snapshot, writesEnabled]);

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!next && savePending) return;
      if (next) setSavePending(false);
      onOpenChange(next);
    }}>
      <DialogContent finalFocus={returnFocus} showCloseButton={!savePending} closeClassName="size-11" className="flex h-[min(44rem,calc(100dvh-2rem))] max-w-[calc(100%-1rem)] flex-col overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="px-4 pt-4 pr-12">
          <DialogTitle className="font-heading text-2xl leading-tight">{title}</DialogTitle>
          <DialogDescription className="text-base text-muted-foreground">{description}</DialogDescription>
        </DialogHeader>
        {open ? (
          <iframe
            key={`${frame}:${snapshot.kind}:${snapshot.listingId}`}
            ref={iframeRef}
            title={title}
            src={src}
            className="min-h-0 w-full flex-1 border-0 bg-background"
            onLoad={() => {
              iframeRef.current?.contentWindow?.postMessage(
                { type: "mr-import-snapshot", snapshot, writesEnabled },
                window.location.origin,
              );
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
