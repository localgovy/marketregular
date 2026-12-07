"use client";

import { useActionState, useId, useState, type FormEvent } from "react";
import { saveOwnedMaintenanceOptOuts } from "@/app/actions/maintenance-opt-outs";
import { Button } from "@/components/ui/button";
import { SITE_NAME } from "@/lib/constants";
import { sectionsFor, upkeepFromOptOuts, type MaintenanceKind } from "@/lib/maintenance-sections";
import { cn } from "@/lib/utils";
import type { PortalResult } from "@/lib/vendor-portal";

function note(state: PortalResult | undefined) {
  if (state?.error) return <p className="text-sm text-destructive">{state.error}</p>;
  if (state?.message) return <p className="text-sm text-primary">{state.message}</p>;
  return null;
}

function offFrom(kind: MaintenanceKind, selected: readonly string[]) {
  const kept = new Set(selected);
  return sectionsFor(kind).filter((section) => kept.has(section.key)).map((section) => section.key);
}

export function MaintenanceOptOutForm({
  kind,
  listingId,
  selected,
  heading = "Automatic updates",
  beforeSubmit,
}: {
  kind: MaintenanceKind;
  listingId: string;
  selected: readonly string[];
  heading?: string;
  beforeSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const headingId = useId();
  const sections = sectionsFor(kind);
  const saved = offFrom(kind, selected).join(",");
  const [off, setOff] = useState<string[]>(() => offFrom(kind, selected));
  const [seen, setSeen] = useState(saved);
  const [held, setHeld] = useState<string | null>(null);
  if (saved !== seen) {
    setSeen(saved);
    setOff(offFrom(kind, selected));
  }
  const upkeep = upkeepFromOptOuts(kind, off);
  const onCount = sections.length - off.length;
  const [state, action, pending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => saveOwnedMaintenanceOptOuts(formData),
    undefined,
  );

  function toggle(key: string) {
    setOff((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  return (
    <section>
      <h2 id={headingId}>{heading}</h2>
      <p className="mt-2 text-base text-muted-foreground">
        {SITE_NAME} can keep each section current from public sources. Turn a section off when you want to update it yourself.
      </p>
      <form
        action={action}
        className="mt-4 grid gap-3"
        onSubmit={(event) => {
          beforeSubmit?.(event);
          if (event.defaultPrevented) {
            event.preventDefault();
            setHeld("This preview does not save.");
            return;
          }
          setHeld(null);
        }}
      >
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="listing_id" value={listingId} />
        <input type="hidden" name="upkeep" value={upkeep} />
        {off.map((key) => (
          <input key={key} type="hidden" name="maintenance_opt_outs" value={key} />
        ))}
        <div className="divide-y divide-border border border-border" role="group" aria-labelledby={headingId}>
          {sections.map((section) => {
            const automatic = !off.includes(section.key);
            const labelId = `${headingId}-${section.key}`;
            return (
              <div key={section.key} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p id={labelId} className="text-base font-medium">{section.label}</p>
                  <p className="text-sm text-muted-foreground">
                    {automatic ? `${SITE_NAME} updates this` : "You update this"}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={automatic}
                  aria-labelledby={labelId}
                  onClick={() => toggle(section.key)}
                  className={cn(
                    "relative flex h-11 w-16 shrink-0 items-center border border-border px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    automatic ? "bg-primary" : "bg-secondary",
                  )}
                >
                  <span className={cn("size-8 bg-card", automatic && "ml-auto")} />
                  <span className="sr-only">{automatic ? "On" : "Off"}</span>
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          {SITE_NAME} updates {onCount} of {sections.length}.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <button type="button" className="text-base font-medium text-primary underline underline-offset-4" onClick={() => setOff([])}>
            {SITE_NAME} updates every section
          </button>
          <button
            type="button"
            className="text-base font-medium text-primary underline underline-offset-4"
            onClick={() => setOff(sections.map((section) => section.key))}
          >
            I’ll update every section
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} className="h-11 px-4">
            {pending ? "Saving…" : "Save updates"}
          </Button>
          {note(state) ?? (held ? <p role="status" className="text-sm text-primary">{held}</p> : null)}
        </div>
      </form>
    </section>
  );
}
