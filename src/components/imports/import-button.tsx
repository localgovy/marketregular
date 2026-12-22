"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CrateMark } from "@/components/marks";
import { clearImportDeskStorage } from "@/lib/imports/desk-channel";
import type { ImportedMenuPrice } from "@/lib/imports/forms";
import type { ImportSnapshot } from "@/lib/imports/snapshot";

const ImportDialog = dynamic(
  () => import("@/components/imports/import-dialog").then((mod) => mod.ImportDialog),
  { ssr: false },
);

export function ImportButton({
  snapshot,
  writesEnabled,
  label,
  onApplied,
}: {
  snapshot: ImportSnapshot;
  writesEnabled: boolean;
  label: string;
  onApplied?: (items: ImportedMenuPrice[]) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    clearImportDeskStorage();
    function onHide() {
      clearImportDeskStorage();
    }
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      clearImportDeskStorage();
    };
  }, []);

  if (!snapshot.listingId) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex min-h-11 items-center gap-2 border border-border bg-background px-4 py-2 text-left text-base font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        onClick={() => {
          clearImportDeskStorage();
          setFrame((current) => current + 1);
          setMounted(true);
          setOpen(true);
        }}
      >
        <CrateMark size="row" className="shrink-0 text-primary" />
        {label}
      </button>
      {mounted ? (
        <ImportDialog
          open={open}
          frame={frame}
          snapshot={snapshot}
          writesEnabled={writesEnabled}
          returnFocus={buttonRef}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) clearImportDeskStorage();
          }}
          onApplied={onApplied}
        />
      ) : null}
    </>
  );
}
