"use client";

import { useState } from "react";
import { SITE_NAME } from "@/lib/constants";
import { sectionsFor, upkeepFromOptOuts, type MaintenanceKind } from "@/lib/maintenance-sections";
import type { ListingUpkeep } from "@/types/database";

export function MaintenanceOptOutFields({
  selected,
  noun,
}: {
  selected: readonly string[];
  noun: "vendor" | "market";
}) {
  const kind: MaintenanceKind = noun;
  const upkeep = upkeepFromOptOuts(kind, selected);
  const [choice, setChoice] = useState<ListingUpkeep>(upkeep);
  const [picked, setPicked] = useState(() => [...selected]);
  return (
    <fieldset className="grid gap-2 sm:col-span-2">
      <legend className="text-base font-medium">Updates</legend>
      <p className="text-base text-muted-foreground">
        Upkeep from public sources skips a {noun} that is updated manually, and skips a section someone picked.
        Changing one of those needs the last box. Leave it off to keep a choice the owner made after this page
        opened.
      </p>
      <input type="hidden" name="upkeep_loaded" value={upkeep} />
      <input type="hidden" name="sections_loaded" value={selected.join(",")} />
      <label className="flex items-baseline gap-2 text-base">
        <input
          type="radio"
          name="upkeep"
          value="marketregular"
          checked={choice === "marketregular"}
          onChange={() => setChoice("marketregular")}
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
        />
        <span>I pick the sections</span>
      </label>
      <div className={choice === "sections" ? "grid gap-2 pl-6" : "hidden"}>
        {sectionsFor(kind).map((section) => (
          <label key={section.key} className="flex items-baseline gap-2 text-base">
            <input
              type="checkbox"
              name="maintenance_opt_outs"
              value={section.key}
              checked={picked.includes(section.key)}
              onChange={() =>
                setPicked((current) =>
                  current.includes(section.key)
                    ? current.filter((key) => key !== section.key)
                    : [...current, section.key],
                )
              }
            />
            <span>{section.label}</span>
          </label>
        ))}
      </div>
      <label className="mt-2 flex items-baseline gap-2 text-base">
        <input type="checkbox" name="maintenance_override" />
        <span>Save these sections anyway</span>
      </label>
    </fieldset>
  );
}

export function MaintenanceOverride({ show, className }: { show: boolean; className?: string }) {
  if (!show) return null;
  return (
    <label className={`flex items-baseline gap-2 text-base ${className ?? ""}`}>
      <input type="checkbox" name="maintenance_override" />
      <span>Save these sections anyway</span>
    </label>
  );
}
