import { SITE_NAME } from "@/lib/constants";
import { upkeepFromOptOuts } from "@/lib/maintenance-sections";

export function MaintenanceOptOutFields({
  selected,
  noun,
}: {
  selected: readonly string[];
  noun: "vendor" | "market";
}) {
  const upkeep = upkeepFromOptOuts(selected);
  return (
    <fieldset className="grid gap-2 sm:col-span-2">
      <legend className="text-base font-medium">Updates</legend>
      <p className="text-base text-muted-foreground">
        Upkeep from public sources skips a {noun} that is updated manually. Changing one of its sections needs
        the last box. Leave it off to keep a choice the owner made after this page opened.
      </p>
      <input type="hidden" name="upkeep_loaded" value={upkeep} />
      <label className="flex items-baseline gap-2 text-base">
        <input type="radio" name="upkeep" value="marketregular" defaultChecked={upkeep === "marketregular"} />
        <span>{SITE_NAME} keeps this current</span>
      </label>
      <label className="flex items-baseline gap-2 text-base">
        <input type="radio" name="upkeep" value="manual" defaultChecked={upkeep === "manual"} />
        <span>Updated manually</span>
      </label>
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
