"use client";

import { useActionState, useId, useState } from "react";
import { saveOwnedMaintenanceOptOuts } from "@/app/actions/maintenance-opt-outs";
import { Button } from "@/components/ui/button";
import { SITE_NAME } from "@/lib/constants";
import { sectionsFor, upkeepFromOptOuts, type MaintenanceKind } from "@/lib/maintenance-sections";
import type { ListingUpkeep } from "@/types/database";
import type { PortalResult } from "@/lib/vendor-portal";

function note(state: PortalResult | undefined) {
  if (state?.error) return <p className="text-sm text-destructive">{state.error}</p>;
  if (state?.message) return <p className="text-sm text-primary">{state.message}</p>;
  return null;
}

export function MaintenanceOptOutForm({
  kind,
  listingId,
  selected,
}: {
  kind: MaintenanceKind;
  listingId: string;
  selected: readonly string[];
}) {
  const headingId = useId();
  const upkeep = upkeepFromOptOuts(kind, selected);
  const saved = `${upkeep}:${selected.join(",")}`;
  const [choice, setChoice] = useState<ListingUpkeep>(upkeep);
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setChoice(upkeep);
  }
  const [state, action, pending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => saveOwnedMaintenanceOptOuts(formData),
    undefined,
  );
  return (
    <section>
      <h2 id={headingId}>Updates</h2>
      <p className="mt-2 text-base text-muted-foreground">
        You can leave this page with our team at {SITE_NAME}, keep it up to date yourself, or pick the sections
        you keep. {SITE_NAME} still updates the ones you leave open.
      </p>
      <form action={action} className="mt-4 grid gap-3">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="listing_id" value={listingId} />
        <fieldset key={`${upkeep}:${selected.join(",")}`} aria-labelledby={headingId} className="grid gap-3">
          <label className="flex items-baseline gap-2 text-base">
            <input
              type="radio"
              name="upkeep"
              value="marketregular"
              checked={choice === "marketregular"}
              onChange={() => setChoice("marketregular")}
              className="accent-primary"
            />
            <span>{SITE_NAME} keeps this current</span>
          </label>
          <label className="flex items-baseline gap-2 text-base">
            <input
              type="radio"
              name="upkeep"
              value="manual"
              checked={choice === "manual"}
              onChange={() => setChoice("manual")}
              className="accent-primary"
            />
            <span>I update this myself</span>
          </label>
          <label className="flex items-baseline gap-2 text-base">
            <input
              type="radio"
              name="upkeep"
              value="sections"
              checked={choice === "sections"}
              onChange={() => setChoice("sections")}
              className="accent-primary"
            />
            <span>I pick the sections</span>
          </label>
          {choice === "sections" ? (
            <div className="grid gap-2 pl-6">
              {sectionsFor(kind).map((section) => (
                <label key={section.key} className="flex items-baseline gap-2 text-base">
                  <input
                    type="checkbox"
                    name="maintenance_opt_outs"
                    value={section.key}
                    defaultChecked={selected.includes(section.key)}
                    className="accent-primary"
                  />
                  <span>{section.label}</span>
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save updates"}
          </Button>
          {note(state)}
        </div>
      </form>
    </section>
  );
}
