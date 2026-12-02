"use client";

import { useState } from "react";
import { linkVendorToMarket } from "@/app/actions/admin";
import { MaintenanceOverride } from "@/components/maintenance-opt-out-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type RosterVendorChoice = {
  id: string;
  name: string;
  keepsMarkets: boolean;
};

export function RosterLinkForm({
  marketId,
  marketManual,
  vendors,
}: {
  marketId: string;
  marketManual: boolean;
  vendors: readonly RosterVendorChoice[];
}) {
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const vendorKeepsMarkets = vendors.some((vendor) => vendor.id === vendorId && vendor.keepsMarkets);
  return (
    <form action={linkVendorToMarket} className="mt-4 grid gap-2 sm:grid-cols-3">
      <input type="hidden" name="market_id" value={marketId} />
      <select
        name="vendor_id"
        aria-label="Vendor"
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
      <Input name="stall" placeholder="Vendor" aria-label="Vendor" />
      <Input name="days" placeholder="Days 0–6, at least one" aria-label="Days" required />
      <MaintenanceOverride show={marketManual || vendorKeepsMarkets} className="sm:col-span-3" />
      <Button type="submit" className="w-fit">
        Link
      </Button>
    </form>
  );
}
