"use client";

import { useEffect, useMemo, useState } from "react";
import { cancelOrderAction, payOrderAction, reportNoShowAction, saveOrderToAccountAction } from "@/app/actions/cart";
import { useCart } from "@/components/cart/cart-provider";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatPrice } from "@/lib/format";
import { formatTorontoStamp } from "@/lib/selling";
import { pickupChoiceLabel } from "@/lib/pickup-label";
import { noteBuyEvent } from "@/lib/buy-events";
import { canReportNoShow, orderConflictLines, orderGroups } from "@/lib/order-view";
import { useRouter } from "next/navigation";

export type OrderLoaded = {
  purchase: { pickup_name?: string | null; buyer_id?: string | null };
  charges: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  vendors: Array<Record<string, unknown>>;
  markets: Array<Record<string, unknown>>;
};

function statusLabel(status: string, confirmedAt: string | null, readyAt: string | null, pickedUpAt: string | null) {
  if (pickedUpAt) return "Picked up";
  if (readyAt) return "Ready";
  if (status === "pending" || status === "expired") return "Not paid";
  if (status === "refund_pending") return "Refund on its way";
  if (status === "refunded") return "Refunded";
  if (status === "cancelled") return "Cancelled";
  if (confirmedAt) return "Confirmed";
  if (status === "reserved" || status === "paid" || status === "partially_refunded") return "Waiting for the vendor";
  return status;
}

export function OrderPurchase({
  purchaseId,
  loaded,
  signedIn,
  checking,
  preview = false,
}: {
  purchaseId: string;
  loaded: OrderLoaded;
  signedIn: boolean;
  checking?: boolean;
  preview?: boolean;
}) {
  const cart = useCart();
  const router = useRouter();
  const groups = useMemo(() => orderGroups(loaded), [loaded]);
  const unpaid = loaded.charges.filter((charge) => charge.status === "pending" || charge.status === "expired");
  const paidCount = loaded.charges.filter((charge) => charge.status !== "pending" && charge.status !== "expired" && Number(charge.subtotal_cents) > 0).length;
  const paidTotal = loaded.charges.filter((charge) => Number(charge.subtotal_cents) > 0).length;
  const next = unpaid[0];
  const nextVendor = loaded.vendors.find((item) => item.id === next?.vendor_id);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [payConflicts, setPayConflicts] = useState<string[]>([]);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const cancelCharge = loaded.charges.find((charge) => charge.id === cancelId);
  const cancelTotal = cancelCharge ? Number(cancelCharge.subtotal_cents ?? 0) + Number(cancelCharge.service_fee_cents ?? 0) : 0;

  function restoreLines(charges: typeof loaded.charges) {
    for (const charge of charges) {
      const vendor = loaded.vendors.find((item) => item.id === charge.vendor_id);
      const market = loaded.markets.find((item) => item.id === charge.market_id);
      const lines = loaded.orders.filter((order) => order.vendor_charge_id === charge.id);
      for (const line of lines) {
        if (typeof line.menu_item_id !== "string") continue;
        cart.add({
          itemId: line.menu_item_id,
          vendorSlug: typeof vendor?.slug === "string" ? vendor.slug : "vendor",
          vendorName: typeof vendor?.name === "string" ? vendor.name : "Vendor",
          marketSlug: typeof market?.slug === "string" ? market.slug : "market",
          marketName: typeof market?.name === "string" ? market.name : "Market",
          date: String(charge.pickup_on ?? ""),
          kind: charge.fulfillment === "preorder" ? "preorder" : "pickup",
          quantity: Number(line.quantity ?? 1),
          name: String(line.item_name ?? "Item"),
          priceCents: Number(line.charge_cents ?? 0) === 0 ? null : Math.round(Number(line.charge_cents ?? 0) / Math.max(1, Number(line.quantity ?? 1))),
          reserve: Number(line.charge_cents ?? 0) === 0,
          startsAt: String(charge.pickup_starts_at ?? ""),
          endsAt: String(charge.pickup_ends_at ?? ""),
          orderBy: String(charge.order_by ?? charge.pickup_starts_at ?? ""),
        });
      }
    }
    cart.setOpen(true);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      {preview ? <h2>Your order</h2> : <h1>Your order</h1>}
      <p className="mt-2 text-base text-muted-foreground">
        Pickup name {loaded.purchase.pickup_name || "not set"}. Each vendor is paid separately.
      </p>
      {checking ? (
        <p className="mt-4 text-base" role="status">
          Checking your payment.{" "}
          <button
            type="button"
            className="min-h-11 font-medium text-primary"
            onClick={() => {
              if (preview) {
                setActionNote("This preview does not refresh payment.");
                return;
              }
              window.location.reload();
            }}
          >
            Refresh
          </button>
        </p>
      ) : null}
      {payError ? <p className="mt-4 text-sm text-destructive" role="alert">{payError}</p> : null}
      {payConflicts.length ? (
        <ul className="mt-4 grid gap-1" role="alert">
          {payConflicts.map((line) => (
            <li key={line} className="text-sm text-destructive">{line}</li>
          ))}
        </ul>
      ) : null}
      {actionNote ? <p className="mt-4 text-sm" role="status">{actionNote}</p> : null}
      {next ? (
        <form
          action={async () => {
            noteBuyEvent("payment_opened");
            if (preview) {
              setPayError("This preview does not open payment.");
              return;
            }
            const result = await payOrderAction(purchaseId, String(next.id));
            if (result.status === "paid") router.refresh();
            else if (result.url) window.location.assign(result.url);
            else if (result.conflicts?.length) {
              setPayConflicts(orderConflictLines(result.conflicts));
              setPayError(null);
            } else if (result.error) setPayError(result.error);
          }}
          className="mt-4"
        >
          <button type="submit" className="stall-chip h-12 bg-primary px-4 text-sm font-medium text-primary-foreground">
            Pay {typeof nextVendor?.name === "string" ? nextVendor.name : "vendor"} {formatPrice(Number(next.subtotal_cents ?? 0) + Number(next.service_fee_cents ?? 0))}
            {paidTotal > 1 ? `. ${paidCount} of ${paidTotal} paid.` : ""}
          </button>
        </form>
      ) : null}
      {signedIn && !loaded.purchase.buyer_id ? (
        <form action={async () => {
          if (preview) { setActionNote("This preview does not save the order."); return; }
          setBusy(true);
          const saved = await saveOrderToAccountAction(purchaseId);
          setActionNote(saved.error ?? "Saved to your account.");
          setBusy(false);
          router.refresh();
        }} className="mt-3">
          <button type="submit" disabled={busy} className="min-h-11 text-sm font-medium text-primary">Save this order to my account</button>
        </form>
      ) : null}
      <ul className="mt-6 grid gap-4">
        {groups.map((group) => {
          const vendor = loaded.vendors.find((item) => item.id === group.vendorId);
          const market = loaded.markets.find((item) => item.id === group.marketId);
          return (
            <li key={group.key} className="bg-card p-4 ring-1 ring-border">
              <h2>{typeof vendor?.name === "string" ? vendor.name : "Vendor"}</h2>
              {group.charges.map((charge) => {
                const reserved = charge.subtotalCents === 0;
                const showCode = charge.status === "paid" || charge.status === "reserved" || charge.status === "partially_refunded" || Boolean(charge.confirmedAt);
                const unpaidGroup = charge.status === "pending" || charge.status === "expired";
                return (
                  <div key={charge.id} className="mt-3 grid gap-1">
              <p className="text-sm text-muted-foreground">
                {statusLabel(charge.status, charge.confirmedAt, charge.readyAt, charge.pickedUpAt)}
              </p>
              {showCode && charge.pickupCode ? (
                <p className="mt-2">
                  Pickup code <span className="type-nums text-2xl">{charge.pickupCode}</span>
                </p>
              ) : null}
              {group.startsAt && group.endsAt ? (
                <p className="text-sm">
                  {pickupChoiceLabel({
                    date: group.pickupOn,
                    kind: group.fulfillment === "preorder" ? "preorder" : "pickup",
                    startsAt: group.startsAt,
                    endsAt: group.endsAt,
                  })}
                </p>
              ) : group.startsAt ? (
                <p className="text-sm">Pickup {formatTorontoStamp(group.startsAt)}</p>
              ) : null}
              {market ? (
                <p className="text-sm text-muted-foreground">
                  {[market.name, market.address, market.city].filter(Boolean).join(", ")}
                  {market.address ? (
                    <>
                      {" · "}
                      <a className="inline-flex min-h-11 items-center font-medium text-primary hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([market.address, market.city].filter(Boolean).join(", "))}`}>
                        Directions
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              <ul className="mt-2 grid gap-1">
                {charge.lines.map((line) => (
                  <li key={String(line.id)} className="flex justify-between gap-3 text-sm">
                    <span>{String(line.quantity)} × {String(line.item_name)}</span>
                    <span className="type-nums">{reserved || Number(line.charge_cents) === 0 ? "Pay at the vendor" : formatPrice(Number(line.charge_cents ?? 0))}</span>
                  </li>
                ))}
              </ul>
              {reserved ? <p className="mt-2 text-sm">Pay at the vendor and show ID.</p> : null}
              {vendor?.phone || vendor?.email ? (
                <p className="mt-2 text-sm text-muted-foreground">{[vendor.phone, vendor.email].filter(Boolean).join(" · ")}</p>
              ) : null}
              <p className="mt-2 text-sm">
                <a className="inline-flex min-h-11 items-center font-medium text-primary hover:underline" href={`/orders/${purchaseId}/calendar`}>Add to calendar</a>
              </p>
              {!charge.confirmedAt && (charge.status === "paid" || charge.status === "reserved") ? (
                <button type="button" className="mt-3 min-h-11 text-sm font-medium" onClick={() => setCancelId(charge.id)}>
                  Cancel
                </button>
              ) : null}
              {canReportNoShow({ status: charge.status, startsAt: group.startsAt, endsAt: group.endsAt, now }) ? (
                <form action={async () => {
                  if (preview) { setActionNote("This preview does not report a no-show."); return; }
                  setBusy(true);
                  const reported = await reportNoShowAction(purchaseId, charge.id);
                  setActionNote(reported.error ?? reported.message ?? "Report sent.");
                  setBusy(false);
                  router.refresh();
                }} className="mt-2">
                  <button type="submit" disabled={busy} className="min-h-11 text-sm font-medium">Report a no-show</button>
                </form>
              ) : null}
              {unpaidGroup ? (
                <p className="mt-2 text-sm">
                  {charge.status === "expired" ? "This payment expired." : "This vendor is not paid yet."}{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => restoreLines(loaded.charges.filter((row) => row.id === charge.id))}>
                    Put these items back in the cart
                  </button>
                </p>
              ) : null}
                  </div>
                );
              })}
            </li>
          );
        })}
      </ul>
      <Dialog open={Boolean(cancelCharge)} onOpenChange={(open) => { if (!open) setCancelId(null); }}>
        <DialogContent>
          <DialogTitle>Cancel this vendor order?</DialogTitle>
          <DialogDescription>
            {cancelCharge && Number(cancelCharge.subtotal_cents) === 0
              ? "Nothing was charged."
              : `You will be refunded ${formatPrice(cancelTotal)}.`}
          </DialogDescription>
          <div className="mt-4 flex gap-2">
            {cancelCharge ? (
              <form action={async () => {
                if (preview) { setActionNote("This preview does not cancel the order."); setCancelId(null); return; }
                setBusy(true);
                const cancelled = await cancelOrderAction(purchaseId, String(cancelCharge.id));
                setActionNote(cancelled.error ?? cancelled.message ?? "Cancelled.");
                setBusy(false);
                setCancelId(null);
                router.refresh();
              }}>
                <button type="submit" disabled={busy} className="stall-chip h-11 bg-primary px-4 text-sm font-medium text-primary-foreground">Cancel order</button>
              </form>
            ) : null}
            <button type="button" className="h-11 px-4 text-sm font-medium" onClick={() => setCancelId(null)}>Keep order</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
