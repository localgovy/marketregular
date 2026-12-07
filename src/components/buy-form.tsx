"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { placeStallOrder } from "@/app/actions/selling";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BasketMark } from "@/components/marks";
import { siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";
import { checkoutTotalCents, MAX_QUANTITY, serviceFeeCents } from "@/lib/selling";

type MarketOption = {
  id: string;
  name: string;
  place: string | null;
  pickup: { startsAt: string; endsAt: string; label: string } | null;
};

function MarketWindow({ pickup }: { pickup: MarketOption["pickup"] }) {
  if (!pickup) return <span className="block text-muted-foreground">No pickup window available</span>;
  return (
    <span className="type-nums block text-muted-foreground">
      {pickup.label}
    </span>
  );
}

export function BuyForm({
  vendorSlug,
  itemId,
  initialAttemptId,
  priceCents,
  offers,
  terms,
  cancelled,
  markets,
  reserve = false,
}: {
  vendorSlug: string;
  itemId: string;
  initialAttemptId: string;
  priceCents: number;
  offers: { pickup: boolean; preorder: boolean };
  terms: string | null;
  cancelled: boolean;
  markets: MarketOption[];
  reserve?: boolean;
}) {
  const [state, action, pending] = useActionState(
    (_prev: { error: string | null } | undefined, formData: FormData) => placeStallOrder(formData),
    undefined,
  );
  const [attemptId] = useState(initialAttemptId);
  const [preferredMethod, setPreferredMethod] = useState<"pickup" | "preorder">("pickup");
  const [marketId, setMarketId] = useState("");
  const [pickupName, setPickupName] = useState("");
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);
  const pickupMarkets = markets.filter((market) => market.pickup);
  const pickupAvailable = offers.pickup && pickupMarkets.length > 0;
  const fulfillment = pickupAvailable && (preferredMethod === "pickup" || !offers.preorder) ? "pickup" : "preorder";
  const eligibleMarkets = fulfillment === "pickup" ? pickupMarkets : markets;
  const selectedMarket = eligibleMarkets.length === 1
    ? eligibleMarkets[0]
    : eligibleMarkets.find((market) => market.id === marketId);
  const shownPickup = fulfillment === "pickup" ? selectedMarket?.pickup : null;
  const subtotal = priceCents * quantity;
  const service = serviceFeeCents(subtotal);
  const total = formatPrice(reserve ? subtotal : checkoutTotalCents(subtotal));
  const cancelledNote = cancelled ? <p className="text-sm text-muted-foreground">Payment was not finished.</p> : null;

  if (!markets.length || (!pickupAvailable && !offers.preorder)) {
    return (
      <div className="mt-8 grid gap-2">
        {cancelledNote}
        <p>
          {markets.length
            ? "Pickup is unavailable right now. This vendor has no pickup window you can order for."
            : "Ordering is unavailable because this vendor has no market listed for pickup."}
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="mt-8 grid gap-4">
      <input type="hidden" name="vendor_slug" value={vendorSlug} />
      <input type="hidden" name="item_id" value={itemId} />
      <input type="hidden" name="unit_price_cents" value={priceCents} />
      <input type="hidden" name="attempt_id" value={attemptId} />
      {shownPickup ? (
        <>
          <input type="hidden" name="shown_pickup_starts_at" value={shownPickup.startsAt} />
          <input type="hidden" name="shown_pickup_ends_at" value={shownPickup.endsAt} />
        </>
      ) : null}
      {cancelledNote}
      {reserve ? (
        <p className="text-base text-muted-foreground">
          This is a reservation. Pay at the vendor and show ID. There is no card charge.
        </p>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="pickup_name">Your name</Label>
        <Input
          id="pickup_name"
          name="pickup_name"
          autoComplete="name"
          maxLength={80}
          value={pickupName}
          onChange={(event) => setPickupName(event.target.value)}
          required
        />
      </div>
      <div className="grid gap-1.5 max-w-32">
        <Label htmlFor="quantity">Quantity</Label>
        <Input
          id="quantity"
          name="quantity"
          type="number"
          min={1}
          max={MAX_QUANTITY}
          value={quantity}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isInteger(next)) setQuantity(Math.min(MAX_QUANTITY, Math.max(1, next)));
          }}
          required
        />
      </div>
      {pickupAvailable && offers.preorder ? (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Pickup or preorder</legend>
          {(["pickup", "preorder"] as const).map((method) => (
            <label key={method} className="flex items-baseline gap-2 text-sm">
              <input
                type="radio"
                name="fulfillment"
                value={method}
                checked={fulfillment === method}
                onChange={() => setPreferredMethod(method)}
                className="accent-primary"
                required
              />
              <span>{method === "pickup" ? "Pickup" : "Preorder"}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <input type="hidden" name="fulfillment" value={fulfillment} />
      )}
      {offers.pickup && !pickupAvailable ? (
        <p className="text-sm text-muted-foreground">Pickup is unavailable right now, but you can preorder.</p>
      ) : null}
      {fulfillment === "preorder" ? (
        <p className="text-sm text-muted-foreground">The vendor will set a pickup time before confirming your preorder.</p>
      ) : null}
      {markets.length === 1 && selectedMarket ? (
        <div className="grid gap-1 text-sm">
          <input type="hidden" name="market_id" value={selectedMarket.id} />
          <p className="font-medium">{fulfillment === "pickup" ? "Pickup window (Toronto time)" : "Market"}</p>
          <p>{selectedMarket.name}</p>
          {selectedMarket.place ? <p className="text-muted-foreground">{selectedMarket.place}</p> : null}
          {fulfillment === "pickup" ? <MarketWindow pickup={selectedMarket.pickup} /> : null}
        </div>
      ) : markets.length > 1 ? (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">
            {fulfillment === "pickup" ? "Market and pickup window (Toronto time)" : "Market"}
          </legend>
          {markets.map((market) => {
            const unavailable = fulfillment === "pickup" && !market.pickup;
            return (
              <label key={market.id} className="flex items-baseline gap-2 text-sm">
                <input
                  type="radio"
                  name="market_id"
                  value={market.id}
                  checked={selectedMarket?.id === market.id}
                  onChange={() => setMarketId(market.id)}
                  disabled={unavailable}
                  className="accent-primary"
                  required={!unavailable}
                />
                <span>
                  {market.name}
                  {market.place ? <span className="block text-muted-foreground">{market.place}</span> : null}
                  {fulfillment === "pickup" ? <MarketWindow pickup={market.pickup} /> : null}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="note">Note for the vendor</Label>
        <Input id="note" name="note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <p className="text-sm text-muted-foreground">Optional.</p>
      </div>
      {terms ? (
        <div>
          <h2>{siteCopy["/vendors/[slug]/buy/[itemId]"].stallTerms}</h2>
          <p className="mt-2 whitespace-pre-wrap text-base text-muted-foreground">{terms}</p>
        </div>
      ) : null}
      <p className="type-nums text-base">
        {reserve ? total : `${formatPrice(subtotal)} plus ${formatPrice(service)} service fee · ${total}`}
      </p>
      <p className="text-sm text-muted-foreground">
        You can change these fields before you continue.{" "}
        {reserve ? "Reserving" : "Paying the vendor"} is acceptance. Leaving without{" "}
        {reserve ? "reserving" : "paying"} is declining. You agree to the{" "}
        <Link href="/terms" className="font-medium text-foreground hover:underline">
          Terms
        </Link>{" "}
        and to any vendor terms on this page.
      </p>
      {state?.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      <Button type="submit" disabled={pending} className="w-fit">
        {!pending && !reserve ? <BasketMark size="chip" /> : null}
        {pending ? "Starting…" : reserve ? "Reserve" : "Pay the vendor"}
      </Button>
    </form>
  );
}
