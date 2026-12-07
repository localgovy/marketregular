"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { respondMarketVendorInvite, setVendorInvitesOpen } from "@/app/actions/vendor-invites";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { daysLabel } from "@/lib/market-desk";
import { dayHoursLabel, type PortalResult } from "@/lib/vendor-portal";
import type { VendorInboxInvite } from "@/lib/vendor-invite";

const actionButton = "h-11 px-4";

export function VendorInvitePause({
  vendorId,
  invitesOpen,
}: {
  vendorId: string;
  invitesOpen: boolean;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    async (_prev: PortalResult | undefined, formData: FormData) => {
      const result = await setVendorInvitesOpen(formData);
      if (result.message) router.refresh();
      return result;
    },
    undefined,
  );
  return (
    <section className="border border-border bg-card p-4">
      <h2>Invitations</h2>
      <p className="mt-2 text-base text-muted-foreground">
        Markets can invite you to sell with them. Pause this when you are not taking new markets.
      </p>
      <form action={action} className="mt-4 flex flex-wrap items-center gap-3">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="open" value={invitesOpen ? "0" : "1"} />
        <Button type="submit" variant="outline" className={actionButton} disabled={pending}>
          {pending ? "Saving…" : invitesOpen ? "Pause invitations" : "Take invitations"}
        </Button>
        {state?.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
        {state?.message ? <p role="status" className="text-base text-primary">{state.message}</p> : null}
      </form>
    </section>
  );
}

function InviteCard({ vendorId, invite }: { vendorId: string; invite: VendorInboxInvite }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    async (_prev: PortalResult | undefined, formData: FormData) => {
      const result = await respondMarketVendorInvite(formData);
      if (result.message) router.refresh();
      return result;
    },
    undefined,
  );
  const when = invite.days
    .map((day) => {
      const hours = dayHoursLabel(invite.hours, day);
      return hours ? `${daysLabel([day])}, ${hours}` : daysLabel([day]);
    })
    .join("; ");
  return (
    <li className="grid gap-3 px-4 py-4">
      <div>
        <p className="text-base font-medium">
          <Link href={`/markets/${invite.marketSlug}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
            {invite.marketName}
          </Link>
        </p>
        {invite.marketCity ? <p className="text-sm text-muted-foreground">{invite.marketCity}</p> : null}
      </div>
      <p className="text-base whitespace-pre-wrap">{invite.message}</p>
      {when ? <p className="text-base">{when}</p> : null}
      {invite.status === "pending" ? (
        <form action={action} className="grid gap-3">
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="invite_id" value={invite.id} />
          <div className="grid gap-2">
            <Label htmlFor={`note-${invite.id}`}>Note</Label>
            <Textarea id={`note-${invite.id}`} name="note" maxLength={500} rows={3} placeholder="Optional" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              name="accept"
              value="1"
              className="inline-flex h-11 items-center bg-primary px-4 text-base font-medium text-primary-foreground disabled:opacity-50"
              disabled={pending}
            >
              {pending ? "Saving…" : "Accept"}
            </button>
            <button
              type="submit"
              name="accept"
              value="0"
              className="inline-flex h-11 items-center border border-border bg-background px-4 text-base font-medium disabled:opacity-50"
              disabled={pending}
            >
              Decline
            </button>
          </div>
          {state?.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          {state?.message ? <p role="status" className="text-base text-primary">{state.message}</p> : null}
        </form>
      ) : (
        <p className="text-base text-muted-foreground">
          {invite.status === "accepted"
            ? "You accepted."
            : invite.status === "declined"
              ? "You declined."
              : "The market withdrew this."}
          {invite.vendorNote ? ` ${invite.vendorNote}` : ""}
        </p>
      )}
    </li>
  );
}

export function VendorInbox({
  vendorId,
  invites,
  error = null,
}: {
  vendorId: string;
  invites: VendorInboxInvite[];
  error?: string | null;
}) {
  return (
    <>
      <header className="mb-6 border-b border-border pb-4">
        <h1>Inbox</h1>
        <p className="type-lede mt-2 text-muted-foreground">Invitations from markets. Accepting adds you to that roster.</p>
      </header>
      {error ? <p className="mb-4 text-base text-destructive">{error}</p> : null}
      <section className="min-w-0 border border-border bg-card">
        {invites.length ? (
          <ul className="divide-y divide-border">
            {invites.map((invite) => <InviteCard key={invite.id} vendorId={vendorId} invite={invite} />)}
          </ul>
        ) : (
          <p className="px-4 py-6 text-base text-muted-foreground">No invitations yet.</p>
        )}
      </section>
    </>
  );
}
