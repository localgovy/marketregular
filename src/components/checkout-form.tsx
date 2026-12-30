"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { placeOrderAction } from "@/app/actions/cart";
import { useCart } from "@/components/cart/cart-provider";
import { openQuickView } from "@/components/buy-action";
import { acceptNewPrice, attemptFor, groupCart, lineKey, removeOrderedLines } from "@/lib/cart";
import { formatPrice } from "@/lib/format";
import { noteBuyEvent } from "@/lib/buy-events";
import { pickupChoiceLabel } from "@/lib/pickup-label";
import type { CartConflict } from "@/lib/cart";

const ATTEMPT_KEY = "mr-checkout-attempt";

export function CheckoutForm({
  pickupName = "",
  email = "",
  preview = false,
}: {
  pickupName?: string;
  email?: string;
  preview?: boolean;
}) {
  const cart = useCart();
  const router = useRouter();
  const groups = useMemo(() => groupCart(cart.cart), [cart.cart]);
  const [name, setName] = useState(pickupName);
  const [mail, setMail] = useState(email);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<CartConflict[]>([]);
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const vendors = new Set(groups.map((group) => group.vendorSlug)).size;
  const paid = groups.filter((group) => !group.reserveOnly);
  const reserveOnly = paid.length === 0 && groups.length > 0;
  const firstPaid = paid[0];
  const button = reserveOnly
    ? "Place reservation"
    : vendors === 1 && firstPaid
      ? `Continue to pay ${formatPrice(firstPaid.subtotalCents + firstPaid.serviceFeeCents)}`
      : `Place order and pay ${firstPaid?.vendorName ?? "the first vendor"}`;

  useEffect(() => {
    noteBuyEvent("checkout_started");
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function submit() {
    setPending(true);
    setError(null);
    setConflicts([]);
    const payload = {
      pickupName: name,
      email: mail,
      groups: groups.map((group) => ({
        vendorSlug: group.vendorSlug,
        marketSlug: group.marketSlug,
        date: group.date,
        kind: group.kind,
        note: notes[group.key] || null,
        lines: group.lines.map((line) => ({
          menuItemId: line.itemId,
          quantity: line.quantity,
          priceCents: line.priceCents,
        })),
      })),
    };
    const payloadJson = JSON.stringify(payload);
    let previous: { id: string; payload: string } | null = null;
    try {
      previous = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) ?? "null");
    } catch {
      previous = null;
    }
    const attempt = attemptFor(previous, payloadJson);
    try {
      sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
    } catch {
      // Private mode still checks out.
    }
    if (preview) {
      setPending(false);
      setError("This preview does not place an order.");
      return;
    }
    const result = await placeOrderAction({ ...payload, attemptId: attempt.id });
    if (result.error || !result.purchaseId) {
      setPending(false);
      setError(result.error ?? "Could not start checkout.");
      setConflicts((result.conflicts ?? []) as CartConflict[]);
      noteBuyEvent("checkout_problem", result.conflicts?.length ? "changed" : "error");
      summaryRef.current?.focus();
      return;
    }
    cart.update((state) => removeOrderedLines(state, groups.flatMap((group) => group.lines)));
    if (result.url) {
      noteBuyEvent("payment_opened");
      window.location.assign(result.url);
      return;
    }
    router.push(`/orders/${result.purchaseId}`);
  }

  if (!groups.length) {
    return (
      <p className="mt-6 text-base">
        Your cart is empty. If you already placed an order, open it from the receipt email.
      </p>
    );
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {!email ? <p className="text-base">No account needed.</p> : null}
        <label className="grid gap-1 text-sm">
          Pickup name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={80}
            autoComplete="name"
            className="h-11 border border-border px-3 text-base"
          />
        </label>
        <label className="grid gap-1 text-sm">
          Email
          <input
            type="email"
            value={mail}
            onChange={(event) => setMail(event.target.value)}
            required
            autoComplete="email"
            className="h-11 border border-border px-3 text-base"
          />
        </label>
        <div className="grid gap-4 lg:hidden">
          <VendorOrders groups={groups} notes={notes} setNotes={setNotes} />
        </div>
        <div className="hidden lg:grid lg:gap-4">
          {groups.map((group) => (
            <label key={group.key} className="grid gap-1 text-sm">
              Note for {group.vendorName}
              <textarea
                value={notes[group.key] ?? ""}
                onChange={(event) => setNotes((current) => ({ ...current, [group.key]: event.target.value }))}
                maxLength={500}
                className="min-h-20 border border-border px-3 py-2 text-base"
              />
            </label>
          ))}
        </div>
        <p className="text-sm">Your bank will show one charge per vendor.</p>
        <p className="text-sm">Cancel free until the vendor confirms. If they do not confirm in 24 hours or before pickup closes, you are refunded.</p>
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        <button type="submit" disabled={pending} className="stall-chip h-12 bg-primary text-sm font-medium text-primary-foreground">
          {pending ? "Checking the cart…" : button}
        </button>
      </form>
      <div ref={summaryRef} tabIndex={-1} className="grid gap-4">
        {conflicts.length ? (
          <div className="bg-card p-4 ring-1 ring-border">
            <h2>Some items changed</h2>
            <ul className="mt-2 grid gap-2">
              {conflicts.map((conflict) => (
                <li key={`${conflict.menuItemId}|${conflict.marketSlug}|${conflict.date}|${conflict.kind}`} className="grid gap-1 text-sm">
                  <p>
                    {conflict.name}: {conflict.reason === "price" ? `Use the new price, ${formatPrice(conflict.priceCents)}` : conflict.reason === "date" ? "Choose a new date" : conflict.reason === "paused" ? "Online orders are paused" : conflict.reason === "phone" ? "This vendor needs a public phone number" : "No longer available"}
                  </p>
                  {conflict.reason === "price" && conflict.priceCents != null ? (
                    <button
                      type="button"
                      className="min-h-11 w-fit text-left font-medium text-primary"
                      onClick={() => {
                        cart.update((state) => {
                          const line = state.lines.find((row) => row.itemId === conflict.menuItemId && row.marketSlug === conflict.marketSlug && row.date === conflict.date && row.kind === conflict.kind);
                          if (!line) return state;
                          return acceptNewPrice({
                            ...state,
                            lines: state.lines.map((row) => lineKey(row) === lineKey(line) ? { ...row, newPriceCents: conflict.priceCents } : row),
                          }, lineKey(line));
                        });
                        setConflicts((current) => current.filter((row) => !(row.menuItemId === conflict.menuItemId && row.marketSlug === conflict.marketSlug && row.date === conflict.date && row.kind === conflict.kind)));
                      }}
                    >
                      Use the new price, {formatPrice(conflict.priceCents)}
                    </button>
                  ) : null}
                  {conflict.reason === "date" ? (
                    <button type="button" className="min-h-11 w-fit text-left font-medium text-primary" onClick={() => openQuickView(conflict.menuItemId)}>
                      Choose a new date
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="hidden lg:grid lg:gap-4">
          <VendorOrders groups={groups} notes={notes} setNotes={setNotes} showNotes={false} />
        </div>
      </div>
    </div>
  );
}

function VendorOrders({
  groups,
  notes,
  setNotes,
  showNotes = true,
}: {
  groups: ReturnType<typeof groupCart>;
  notes: Record<string, string>;
  setNotes: (update: (current: Record<string, string>) => Record<string, string>) => void;
  showNotes?: boolean;
}) {
  return (
    <>
      {groups.map((group) => (
        <section key={group.key} className="bg-card p-4 ring-1 ring-border">
          <h2>{group.vendorName}</h2>
          <p className="text-sm text-muted-foreground">
            {group.marketName} · {pickupChoiceLabel({ date: group.date, kind: group.kind, startsAt: group.lines[0]!.startsAt, endsAt: group.lines[0]!.endsAt })}
          </p>
          <ul className="mt-2 grid gap-1">
            {group.lines.map((line) => (
              <li key={line.itemId} className="flex justify-between gap-3 text-sm">
                <span>{line.quantity} × {line.name}</span>
                <span className="type-nums">{line.reserve ? "Pay at the vendor" : formatPrice((line.priceCents ?? 0) * line.quantity)}</span>
              </li>
            ))}
          </ul>
          {showNotes ? (
            <label className="mt-3 grid gap-1 text-sm">
              Note for {group.vendorName}
              <textarea
                value={notes[group.key] ?? ""}
                onChange={(event) => setNotes((current) => ({ ...current, [group.key]: event.target.value }))}
                maxLength={500}
                className="min-h-20 border border-border px-3 py-2 text-base"
              />
            </label>
          ) : null}
          {group.reserveOnly ? (
            <p className="mt-2 text-sm">Pay at the vendor and show ID.</p>
          ) : (
            <p className="mt-2 text-sm">
              Service fee <span className="type-nums">{formatPrice(group.serviceFeeCents)}</span>
              {" · "}
              Total <span className="type-nums">{formatPrice(group.subtotalCents + group.serviceFeeCents)}</span>
            </p>
          )}
        </section>
      ))}
    </>
  );
}
