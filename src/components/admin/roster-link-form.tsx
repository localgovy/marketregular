"use client";

import { useActionState, useState } from "react";
import { linkVendorToMarket, unlinkVendorFromMarket } from "@/app/actions/admin";
import { AdminForm, AdminSubmit } from "@/components/admin/admin-form";
import { MaintenanceOverride } from "@/components/maintenance-opt-out-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEEKDAYS } from "@/lib/constants";
import { dayHoursLabel, type PortalHours } from "@/lib/vendor-portal";

export type RosterVendorChoice = {
  id: string;
  name: string;
  keepsMarkets: boolean;
};

export function RosterLinkForm({
  marketId,
  marketManual,
  vendors,
  openDays,
  hours,
}: {
  marketId: string;
  marketManual: boolean;
  vendors: readonly RosterVendorChoice[];
  openDays: readonly number[];
  hours: PortalHours[];
}) {
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const vendorKeepsMarkets = vendors.some((vendor) => vendor.id === vendorId && vendor.keepsMarkets);
  if (!vendors.length) {
    return <p className="mt-4 text-sm text-muted-foreground">No vendors to link.</p>;
  }
  if (!openDays.length) {
    return <p className="mt-4 text-sm text-muted-foreground">This market has no hours yet.</p>;
  }
  return (
    <AdminForm action={linkVendorToMarket} resetOnSuccess className="mt-4 grid gap-3">
      <input type="hidden" name="market_id" value={marketId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${marketId}-vendor`}>Vendor</Label>
          <select
            id={`${marketId}-vendor`}
            name="vendor_id"
            value={vendorId}
            onChange={(event) => setVendorId(event.target.value)}
            className="h-8 rounded-lg border border-input px-2 text-sm"
          >
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${marketId}-stall`}>Booth or row</Label>
          <Input id={`${marketId}-stall`} name="stall" maxLength={80} placeholder="Booth or row" />
        </div>
      </div>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Days at this market</legend>
        {openDays.map((day) => {
          const hoursLabel = dayHoursLabel(hours, day);
          return (
            <label key={day} className="flex items-baseline gap-2 text-sm">
              <input type="checkbox" name="days" value={day} className="accent-primary" />
              <span>{WEEKDAYS[day]}</span>
              {hoursLabel ? <span className="type-nums text-muted-foreground">{hoursLabel}</span> : null}
            </label>
          );
        })}
      </fieldset>
      <MaintenanceOverride show={marketManual || vendorKeepsMarkets} />
      <AdminSubmit className="w-fit" pendingLabel="Linking…">
        Link
      </AdminSubmit>
    </AdminForm>
  );
}

export function UnlinkVendorForm({
  marketId,
  vendorId,
  showOverride,
}: {
  marketId: string;
  vendorId: string;
  showOverride: boolean;
}) {
  const [state, action, pending] = useActionState(unlinkVendorFromMarket, undefined);
  return (
    <form action={action} className="grid justify-items-end gap-2">
      <input type="hidden" name="market_id" value={marketId} />
      <input type="hidden" name="vendor_id" value={vendorId} />
      <div className="flex items-center gap-3">
        <MaintenanceOverride show={showOverride} />
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {pending ? "Removing…" : "Unlink"}
        </Button>
      </div>
      {state?.error ? (
        <p role="alert" className="max-w-48 text-right text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
