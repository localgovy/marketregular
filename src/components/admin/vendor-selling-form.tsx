"use client";

import { useActionState } from "react";
import { setVendorSelling } from "@/app/actions/selling";
import { Button } from "@/components/ui/button";

export function VendorSellingForm({
  vendorId,
  approved,
}: {
  vendorId: string;
  approved: boolean;
}) {
  const [state, action, pending] = useActionState(
    (_prev: { error: string | null; message?: string } | undefined, formData: FormData) =>
      setVendorSelling(formData),
    undefined,
  );

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        action(new FormData(event.currentTarget));
      }}
    >
      <input type="hidden" name="vendor_id" value={vendorId} />
      <label className="flex items-baseline gap-2 text-sm">
        <input
          key={approved ? "selling-on" : "selling-off"}
          type="checkbox"
          name="selling_approved"
          defaultChecked={approved}
          className="accent-primary"
        />
        <span>This vendor can sell to signed-in buyers</span>
      </label>
      <input type="hidden" name="selling_loaded" value={approved ? "on" : "off"} />
      <p className="text-sm text-muted-foreground">
        Turning selling off closes pending checkouts. Card payments still wait until Stripe approves
        them. Alcohol is reserved without a card.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save selling"}
        </Button>
        {state?.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
        {state?.message ? <p className="text-sm text-primary">{state.message}</p> : null}
      </div>
    </form>
  );
}
