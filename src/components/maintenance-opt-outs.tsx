"use client";

import { useActionState, useId } from "react";
import { saveOwnedMaintenanceOptOuts } from "@/app/actions/maintenance-opt-outs";
import { Button } from "@/components/ui/button";
import { SITE_NAME } from "@/lib/constants";
import { upkeepFromOptOuts, type MaintenanceKind } from "@/lib/maintenance-sections";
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
  const upkeep = upkeepFromOptOuts(selected);
  const [state, action, pending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => saveOwnedMaintenanceOptOuts(formData),
    undefined,
  );
  return (
    <section>
      <h2 id={headingId}>Updates</h2>
      <p className="mt-2 text-base text-muted-foreground">
        We keep this page current from public sources, such as your website and socials. Those updates
        can change what you entered here. If you update it yourself, we leave the whole page alone.
      </p>
      <form action={action} className="mt-4 grid gap-3">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="listing_id" value={listingId} />
        <fieldset aria-labelledby={headingId} className="grid gap-3">
          <label className="flex items-baseline gap-2 text-base">
            <input
              type="radio"
              name="upkeep"
              value="marketregular"
              defaultChecked={upkeep === "marketregular"}
              className="accent-primary"
            />
            <span>{SITE_NAME} keeps this current</span>
          </label>
          <label className="flex items-baseline gap-2 text-base">
            <input
              type="radio"
              name="upkeep"
              value="manual"
              defaultChecked={upkeep === "manual"}
              className="accent-primary"
            />
            <span>I update this myself</span>
          </label>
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
