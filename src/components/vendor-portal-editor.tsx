"use client";

import { type ComponentType, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { shrinkLogoInput } from "@/lib/shrink-logo";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  beginStallPayments,
  confirmStallOrderAction,
  declineStallOrderAction,
  markStallOrderPickedUp,
  markStallOrderReady,
  openStallDashboard,
  refundStallOrderAction,
  saveStallPickupStart,
} from "@/app/actions/selling";
import {
  clearOwnedLogo,
  deleteOwnedMenuItem,
  deleteOwnedStall,
  moveOwnedMenuSection,
  renameOwnedMenuSection,
  acceptCurrentTerms,
  saveOwnedMenuItem,
  saveOwnedStall,
  saveOwnedVendor,
  searchPortalMarkets,
  uploadOwnedLogo,
} from "@/app/actions/vendor-portal";
import { MenuSectionFields } from "@/components/menu-section-fields";
import { MenuSectionsBoard } from "@/components/menu-sections-board";
import { ListingAudiencePanel } from "@/components/listing-audience-panel";
import { ProductSearchPanel } from "@/components/product-search-panel";
import { ListingMark } from "@/components/listing-mark";
import { ImportButton } from "@/components/imports/import-button";
import { StallEmblem } from "@/components/stall-emblem";
import { vendorSnapshot } from "@/lib/imports/snapshot";
import { menuFormOrigin, mergeMenuOverlays, overlayImportedMenu, retainedMenuFields, retainMenuOverlays, type ImportedMenuPrices } from "@/lib/imports/forms";
import { MaintenanceOptOutForm } from "@/components/maintenance-opt-outs";
import {
  AccountMark,
  BasketMark,
  BookmarkMark,
  ChalkTallyMark,
  CrateMark,
  KeyMark,
  SignMark,
  StallMark,
  WeekMark,
  type MarkProps,
} from "@/components/marks";
import { VendorInbox, VendorInvitePause } from "@/components/vendor-inbox";
import type { VendorInboxInvite } from "@/lib/vendor-invite";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PRODUCT_TAGS, WEEKDAYS } from "@/lib/constants";
import { tagLabel } from "@/lib/tag-label";
import { cn } from "@/lib/utils";
import { menuSectionsFromItems, type MenuSectionRef } from "@/lib/menu-sections";
import {
  dayHoursLabel,
  dollarsFromCents,
  vendorPublicPageExists,
  normalizePortalTag,
  PORTAL_TAG_CAP,
  stallForToday,
  type OwnedPortalListing,
  type OwnedPortalMenuItem,
  type PortalHours,
  type PortalListing,
  type PortalMarketHit,
  type PortalMenuItem,
  type PortalResult,
  type PortalStall,
} from "@/lib/vendor-portal";
import { SITE_NAME } from "@/lib/constants";
import {
  listingAudienceChannels,
  vendorRosterOpensDirections,
  type ListingAudienceReport,
} from "@/lib/listing-audience";
import type { ProductSearchReport } from "@/lib/product-search-analytics";
import type { MarketOpportunity } from "@/lib/market-opportunities";
import { MarketOpportunitiesPanel } from "@/components/market-opportunities-panel";
import {
  formatTorontoStamp,
  fulfillmentLabel,
  orderStatusLabel,
  stallCardStatusCopy,
  torontoDateTimeLocal,
  torontoWeekday,
  VENDOR_SALES_OPEN,
} from "@/lib/selling";
import { siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";

const stallEditor = siteCopy["/vendor/[id]"];
const actionButton = "h-11 px-4";

type WorkspaceView = "today" | "analytics" | "orders" | "products" | "markets" | "opportunities" | "inbox" | "profile" | "payments";

const WORKSPACE_NAV: { view: WorkspaceView; label: string; icon: ComponentType<MarkProps> }[] = [
  { view: "today", label: "Today", icon: StallMark },
  { view: "analytics", label: "Analytics", icon: ChalkTallyMark },
  { view: "orders", label: "Orders", icon: BasketMark },
  { view: "products", label: "Menu", icon: CrateMark },
  { view: "markets", label: "Markets", icon: WeekMark },
  { view: "opportunities", label: "Opportunities", icon: SignMark },
  { view: "inbox", label: "Inbox", icon: BookmarkMark },
  { view: "profile", label: "About", icon: AccountMark },
  { view: "payments", label: "Payments", icon: KeyMark },
];

function offeredForSale(item: PortalMenuItem) {
  return Boolean(
    item.for_sale &&
      item.price_cents != null &&
      item.price_cents >= 100 &&
      (item.offer_pickup || item.offer_preorder),
  );
}

function sellableMenuItem(item: PortalMenuItem) {
  return offeredForSale(item) && !item.contains_alcohol;
}

function reservableAlcoholItem(item: PortalMenuItem) {
  return offeredForSale(item) && item.contains_alcohol;
}

function orderNeedsConfirmation(order: PortalListing["orders"][number]) {
  const open = order.status === "paid" || order.status === "partially_refunded" || order.status === "reserved";
  return open && !order.confirmed_at && !order.picked_up_at && !order.disputed_at;
}

function orderNeedsReady(order: PortalListing["orders"][number]) {
  const open = order.status === "paid" || order.status === "partially_refunded" || order.status === "reserved";
  return open && Boolean(order.confirmed_at) && !order.ready_at && !order.picked_up_at && !order.disputed_at;
}

function orderIsReady(order: PortalListing["orders"][number]) {
  const open = order.status === "paid" || order.status === "partially_refunded" || order.status === "reserved";
  return open && Boolean(order.ready_at) && !order.picked_up_at && !order.disputed_at;
}

function vendorOrderLabel(order: PortalListing["orders"][number]) {
  if (order.disputed_at) return "Under review";
  if (order.picked_up_at) return "Picked up";
  if (order.ready_at && order.confirmed_at) return "Ready for pickup";
  if (order.confirmed_at) return "Confirmed";
  if (order.status === "reserved") return "Reserved";
  if (order.status === "paid" || order.status === "partially_refunded") return "Needs confirmation";
  return orderStatusLabel(order.status, order.ready_at, {
    confirmedAt: order.confirmed_at,
    pickedUpAt: order.picked_up_at,
  });
}

const PRODUCT_TAG_SET = new Set<string>(PRODUCT_TAGS);

function bindPortal(action: (formData: FormData) => Promise<PortalResult>) {
  return (_prev: PortalResult | undefined, formData: FormData) => action(formData);
}

const saveListing = bindPortal(saveOwnedVendor);
const uploadLogo = bindPortal(uploadOwnedLogo);
const clearLogo = bindPortal(clearOwnedLogo);
const saveItem = bindPortal(saveOwnedMenuItem);
const removeItem = bindPortal(deleteOwnedMenuItem);
const saveStall = bindPortal(saveOwnedStall);
const removeStall = bindPortal(deleteOwnedStall);
const startPayments = bindPortal(beginStallPayments);

const StallConnect = dynamic(
  () => import("@/components/stall-connect").then((mod) => mod.StallConnect),
  { ssr: false },
);

function usePortalRefresh(state: PortalResult | undefined) {
  const router = useRouter();
  useEffect(() => {
    if (state?.message) router.refresh();
  }, [state, router]);
}

function PortalNote({ state }: { state: PortalResult | undefined }) {
  if (state?.error) return <p className="text-sm text-destructive">{state.error}</p>;
  if (state?.message) return <p className="text-sm text-primary">{state.message}</p>;
  return null;
}

function DayChoices({
  openDays,
  hours,
  selected,
}: {
  openDays: number[];
  hours: PortalHours[];
  selected: number[];
}) {
  if (!openDays.length) {
    return <p className="text-sm text-muted-foreground">This market has no hours yet.</p>;
  }
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">Days at this market</legend>
      {openDays.map((day) => {
        const hoursLabel = dayHoursLabel(hours, day);
        return (
          <label key={day} className="flex items-baseline gap-2 text-sm">
            <input
              type="checkbox"
              name="days"
              value={day}
              defaultChecked={selected.includes(day)}
              className="accent-primary"
            />
            <span>{WEEKDAYS[day]}</span>
            {hoursLabel ? (
              <span className="type-nums text-muted-foreground">{hoursLabel}</span>
            ) : null}
          </label>
        );
      })}
    </fieldset>
  );
}

function TagPicker({ id, tags }: { id: string; tags: string[] }) {
  const [selected, setSelected] = useState(
    () => new Set(tags.filter((tag) => PRODUCT_TAG_SET.has(tag))),
  );
  const [extras, setExtras] = useState(() => tags.filter((tag) => !PRODUCT_TAG_SET.has(tag)));
  const [draft, setDraft] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const all = [...PRODUCT_TAGS.filter((tag) => selected.has(tag)), ...extras];

  function addExtra() {
    const cleaned = normalizePortalTag(draft);
    if (!cleaned) {
      setTagError("That tag is not allowed.");
      return;
    }
    const already = PRODUCT_TAG_SET.has(cleaned) ? selected.has(cleaned) : extras.includes(cleaned);
    if (!already && selected.size + extras.length >= PORTAL_TAG_CAP) {
      setTagError("Too many tags.");
      return;
    }
    setTagError(null);
    setDraft("");
    if (PRODUCT_TAG_SET.has(cleaned)) {
      setSelected((current) => new Set(current).add(cleaned));
      return;
    }
    setExtras((current) => (current.includes(cleaned) ? current : [...current, cleaned]));
  }

  function toggleProduct(tag: string) {
    if (selected.has(tag)) {
      setTagError(null);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(tag);
        return next;
      });
      return;
    }
    if (selected.size + extras.length >= PORTAL_TAG_CAP) {
      setTagError("Too many tags.");
      return;
    }
    setTagError(null);
    setSelected((current) => new Set(current).add(tag));
  }

  return (
    <div className="grid gap-3 sm:col-span-2">
      <p className="text-sm font-medium" id={`${id}-tags`}>
        Tags
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-tags`}>
        {PRODUCT_TAGS.map((tag) => {
          const on = selected.has(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => toggleProduct(tag)}
              className={cn(
                "stall-chip-sm inline-flex h-9 items-center px-3 text-sm font-medium",
                on
                  ? "bg-stamp text-chalk"
                  : "border border-input bg-card text-foreground hover:bg-muted",
              )}
            >
              {tagLabel(tag)}
            </button>
          );
        })}
      </div>
      {extras.length ? (
        <ul className="flex flex-wrap gap-2">
          {extras.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                onClick={() => setExtras((current) => current.filter((item) => item !== tag))}
                className="stall-chip-sm inline-flex h-9 items-center gap-2 border border-input bg-card px-3 text-sm font-medium hover:bg-muted"
              >
                {tagLabel(tag)}
                <span className="text-muted-foreground">Remove</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor={`${id}-extra-tag`}>{stallEditor.anotherTag}</Label>
          <Input
            id={`${id}-extra-tag`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addExtra();
            }}
            placeholder="Jamaican"
            maxLength={40}
          />
        </div>
        <Button type="button" variant="outline" onClick={addExtra}>
          Add tag
        </Button>
      </div>
      {tagError ? <p className="text-sm text-destructive">{tagError}</p> : null}
      {all.map((tag) => (
        <input key={tag} type="hidden" name="tags" value={tag} />
      ))}
    </div>
  );
}

function ListingForm({ listing }: { listing: PortalListing }) {
  const [state, action, pending] = useActionState(saveListing, undefined);
  usePortalRefresh(state);
  const id = listing.id;

  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="vendor_id" value={id} />
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-name`}>{stallEditor.name}</Label>
        <Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={listing.name} />
        <p className="text-sm text-muted-foreground">{`The page address stays /vendors/${listing.slug}.`}</p>
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-about`}>{stallEditor.about}</Label>
        <Textarea
          id={`${id}-about`}
          name="about"
          rows={5}
          maxLength={4000}
          defaultValue={listing.about ?? ""}
        />
      </div>
      <TagPicker id={id} tags={listing.tags} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-phone`}>{stallEditor.phone}</Label>
        <Input
          id={`${id}-phone`}
          name="phone"
          type="tel"
          autoComplete="tel"
          maxLength={40}
          defaultValue={listing.phone ?? ""}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-email`}>{stallEditor.email}</Label>
        <Input
          id={`${id}-email`}
          name="email"
          type="email"
          autoComplete="email"
          maxLength={120}
          defaultValue={listing.email ?? ""}
        />
      </div>
      <p className="text-sm text-muted-foreground sm:col-span-2">
        Phone shows on the public page. An email shows there after you save one.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-website`}>{stallEditor.website}</Label>
        <Input id={`${id}-website`} name="website" defaultValue={listing.website ?? ""} maxLength={2048} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-instagram`}>{stallEditor.instagram}</Label>
        <Input
          id={`${id}-instagram`}
          name="instagram"
          defaultValue={listing.instagram ?? ""}
          maxLength={2048}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-tiktok`}>{stallEditor.tiktok}</Label>
        <Input id={`${id}-tiktok`} name="tiktok" defaultValue={listing.tiktok ?? ""} maxLength={2048} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-facebook`}>{stallEditor.facebook}</Label>
        <Input
          id={`${id}-facebook`}
          name="facebook"
          defaultValue={listing.facebook ?? ""}
          maxLength={2048}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save listing"}
        </Button>
        <PortalNote state={state} />
      </div>
    </form>
  );
}

function LogoForm({ listing }: { listing: PortalListing }) {
  const [uploadState, upload, uploadPending] = useActionState(uploadLogo, undefined);
  const [clearState, clear, clearPending] = useActionState(clearLogo, undefined);
  usePortalRefresh(uploadState);
  usePortalRefresh(clearState);

  return (
    <div className="grid gap-4">
      {listing.logo_url ? <ListingMark src={listing.logo_url} className="h-16 w-24" /> : null}
      <form action={upload} className="grid gap-3">
        <input type="hidden" name="vendor_id" value={listing.id} />
        <div className="grid gap-1.5">
          <Label htmlFor={`${listing.id}-logo`}>{stallEditor.logo}</Label>
          <Input
            id={`${listing.id}-logo`}
            name="logo"
            type="file"
            onChange={(event) => {
              void shrinkLogoInput(event.currentTarget);
            }}
            accept="image/jpeg,image/png,image/webp"
            required
          />
        </div>
        <p className="text-sm text-muted-foreground">JPEG, PNG, or WebP, under 5 MB. Use a logo you have the right to show.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={uploadPending}>
            {uploadPending ? "Saving…" : "Upload logo"}
          </Button>
          <PortalNote state={uploadState} />
        </div>
      </form>
      {listing.logo_url ? (
        <form action={clear} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="vendor_id" value={listing.id} />
          <Button type="submit" variant="outline" disabled={clearPending}>
            {clearPending ? "Removing…" : "Remove logo"}
          </Button>
          <PortalNote state={clearState} />
        </form>
      ) : null}
    </div>
  );
}

function StallOrderControls({
  vendorId,
  orderId,
  fulfillment,
  reserved,
  confirmedAt,
  readyAt,
  pickedUpAt,
  disputedAt,
  pickupStartsAt,
  pickupEndsAt,
  now,
}: {
  vendorId: string;
  orderId: string;
  fulfillment: string;
  reserved: boolean;
  confirmedAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  disputedAt: string | null;
  pickupStartsAt: string | null;
  pickupEndsAt: string | null;
  now: number;
}) {
  const [confirmState, confirm, confirmPending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => confirmStallOrderAction(formData),
    undefined,
  );
  const [declineState, decline, declinePending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => declineStallOrderAction(formData),
    undefined,
  );
  const [refundState, refund, refundPending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => refundStallOrderAction(formData),
    undefined,
  );
  const [readyState, markReady, readyPending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => markStallOrderReady(formData),
    undefined,
  );
  const [pickedState, markPicked, pickedPending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => markStallOrderPickedUp(formData),
    undefined,
  );
  const [timeState, saveTime, timePending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => saveStallPickupStart(formData),
    undefined,
  );
  usePortalRefresh(confirmState);
  usePortalRefresh(declineState);
  usePortalRefresh(refundState);
  usePortalRefresh(readyState);
  usePortalRefresh(pickedState);
  usePortalRefresh(timeState);
  const pickupStamp = pickupStartsAt ? formatTorontoStamp(pickupStartsAt) : null;
  const needsPickupBeforeConfirm = fulfillment === "preorder" && !pickupStartsAt;
  const windowClosed = Boolean(pickupEndsAt && Date.parse(pickupEndsAt) <= now);
  const open = !pickedUpAt && !disputedAt;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3">
      {disputedAt ? (
        <p className="basis-full text-sm text-muted-foreground">
          This payment is under review. Answer it on Payments.
        </p>
      ) : null}
      {open && !confirmedAt ? (
        <>
          {windowClosed ? (
            <p className="basis-full text-sm text-muted-foreground">The pickup window closed.</p>
          ) : (
            <form action={confirm}>
              <input type="hidden" name="vendor_id" value={vendorId} />
              <input type="hidden" name="order_id" value={orderId} />
              <Button type="submit" className="h-11 px-4" disabled={confirmPending || needsPickupBeforeConfirm || timePending}>
                {confirmPending ? "Saving…" : "Confirm"}
              </Button>
            </form>
          )}
          <form action={decline}>
            <input type="hidden" name="vendor_id" value={vendorId} />
            <input type="hidden" name="order_id" value={orderId} />
            <Button type="submit" variant="outline" className="h-11 px-4" disabled={declinePending}>
              {declinePending ? "Saving…" : "Decline"}
            </Button>
          </form>
          {confirmState?.error ? <p className="text-sm text-destructive">{confirmState.error}</p> : null}
          {declineState?.error ? <p className="text-sm text-destructive">{declineState.error}</p> : null}
          {confirmState?.message ? <p className="text-sm text-muted-foreground">{confirmState.message}</p> : null}
        </>
      ) : null}
      {open && confirmedAt && !readyAt ? (
        <form action={markReady}>
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="order_id" value={orderId} />
          <Button type="submit" className="h-11 px-4" disabled={readyPending}>
            {readyPending ? "Saving…" : "Mark ready"}
          </Button>
          {readyState?.error ? <p className="text-sm text-destructive">{readyState.error}</p> : null}
        </form>
      ) : null}
      {open && readyAt ? (
        <form action={markPicked}>
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="order_id" value={orderId} />
          <Button type="submit" className="h-11 px-4" disabled={pickedPending}>
            {pickedPending ? "Saving…" : "Mark picked up"}
          </Button>
          {pickedState?.error ? <p className="text-sm text-destructive">{pickedState.error}</p> : null}
        </form>
      ) : null}
      {open && confirmedAt ? (
        <form action={refund} className="grid basis-full gap-2">
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="order_id" value={orderId} />
          {reserved ? (
            <input type="hidden" name="refund_cause" value="vendor" />
          ) : (
            <fieldset className="grid gap-2" disabled={refundPending}>
              <legend className="text-sm font-medium">Why is this order being refunded?</legend>
              <label className="flex items-baseline gap-2 text-sm">
                <input type="radio" name="refund_cause" value="shopper" className="accent-primary" required />
                <span>
                  The shopper asked for this
                  <span className="block text-muted-foreground">The {SITE_NAME} fee stays.</span>
                </span>
              </label>
              <label className="flex items-baseline gap-2 text-sm">
                <input type="radio" name="refund_cause" value="vendor" className="accent-primary" required />
                <span>
                  I’m cancelling this order
                  <span className="block text-muted-foreground">The {SITE_NAME} fee comes back to you.</span>
                </span>
              </label>
            </fieldset>
          )}
          <Button type="submit" variant="outline" disabled={refundPending} className="h-11 w-fit px-4">
            {refundPending ? "Saving…" : reserved ? "Cancel reservation" : "Request the refund"}
          </Button>
          {refundState?.error ? <p role="alert" className="text-sm text-destructive">{refundState.error}</p> : null}
          {refundState?.message ? <p className="text-sm text-muted-foreground">{refundState.message}</p> : null}
        </form>
      ) : null}
      {open ? (
      <form action={saveTime} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="order_id" value={orderId} />
        <div className="grid gap-1">
          {pickupStamp ? <p className="type-nums text-sm">{pickupStamp}</p> : null}
          <Label htmlFor={`${orderId}-pickup`}>
            {pickupStartsAt ? "Change pickup time" : "Pickup time"}
          </Label>
          <Input
            id={`${orderId}-pickup`}
            name="pickup_starts"
            type="datetime-local"
            aria-describedby={needsPickupBeforeConfirm && !confirmedAt ? `${orderId}-pickup-help` : undefined}
            required
            key={pickupStartsAt ?? "open"}
            defaultValue={pickupStartsAt ? torontoDateTimeLocal(pickupStartsAt) : undefined}
          />
          {needsPickupBeforeConfirm && !confirmedAt ? (
            <p id={`${orderId}-pickup-help`} className="text-sm text-muted-foreground">
              Choose a pickup time during market hours before you confirm.
            </p>
          ) : null}
        </div>
        <Button type="submit" variant="outline" className="h-11 px-4" disabled={timePending}>
          {timePending ? "Saving…" : "Save pickup time"}
        </Button>
        {timeState?.error ? <p className="text-sm text-destructive">{timeState.error}</p> : null}
      </form>
      ) : null}
    </div>
  );
}

function SaleFields({
  id,
  forSale,
  pickup,
  preorder,
  terms,
  containsAlcohol,
  classifiedAlcohol = false,
}: {
  id: string;
  forSale: boolean;
  pickup: boolean;
  preorder: boolean;
  terms: string;
  containsAlcohol: boolean;
  classifiedAlcohol?: boolean;
}) {
  return (
    <fieldset className="grid gap-3 sm:col-span-2">
      <legend className="text-sm font-medium">Selling</legend>
      <label className="flex items-baseline gap-2 text-sm">
        <input type="checkbox" name="for_sale" defaultChecked={forSale} className="accent-primary" />
        <span>Offer this item for sale</span>
      </label>
      <p className="text-sm text-muted-foreground">
        Offering it for sale states that you are registered for GST/HST and any tax you must collect
        is in the price, or that the item is a zero-rated grocery and no tax is due. Keep a phone
        number on the public page. An order over $50 cannot be paid without it.
      </p>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-baseline gap-2 text-sm">
          <input type="checkbox" name="offer_pickup" defaultChecked={pickup} className="accent-primary" />
          <span>Pickup</span>
        </label>
        <label className="flex items-baseline gap-2 text-sm">
          <input type="checkbox" name="offer_preorder" defaultChecked={preorder} className="accent-primary" />
          <span>Preorder</span>
        </label>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-terms`}>{stallEditor.terms}</Label>
        <Textarea id={`${id}-terms`} name="offer_terms" rows={4} maxLength={4000} defaultValue={terms} />
        <p className="text-sm text-muted-foreground">
          Buyers see this before they pay. Stripe usually keeps its card processing fee on a refund, and that
          cost stays with this vendor.
        </p>
      </div>
      {classifiedAlcohol ? (
        <>
          <input type="hidden" name="contains_alcohol" value="on" />
          <p className="text-sm">Alcohol. Buyers reserve it, pay at the vendor, and show ID.</p>
        </>
      ) : (
        <label className="flex items-baseline gap-2 text-sm">
          <input type="checkbox" name="contains_alcohol" defaultChecked={containsAlcohol} className="accent-primary" />
          <span>Contains alcohol. Buyers reserve it, pay at the vendor, and show ID.</span>
        </label>
      )}
      <p className="text-sm text-muted-foreground">
        A sale needs a price of at least $1.00, and pickup or preorder.
        {classifiedAlcohol || containsAlcohol ? " Alcohol is reserved and paid at the stall." : " Buyers pay this vendor."}
      </p>
    </fieldset>
  );
}

function MenuItemForm({
  vendorId,
  item,
  sections,
}: {
  vendorId: string;
  item: OwnedPortalMenuItem;
  sections: MenuSectionRef[];
}) {
  const [conflict, setConflict] = useState<{
    revision: string;
    priceCents: number | null;
    draft: Map<string, string>;
    against: string;
  } | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [state, action, pending] = useActionState(async (_prev: PortalResult | undefined, formData: FormData) => {
    const saved = await saveOwnedMenuItem(formData);
    if (saved.conflict?.itemId === item.id) {
      setConflict({
        ...saved.conflict,
        draft: retainedMenuFields(formData.entries()),
        against: item.revision ?? "",
      });
    } else if (!saved.error) {
      setConflict(null);
    }
    return saved;
  }, undefined);
  const [removeState, remove, removePending] = useActionState(removeItem, undefined);
  usePortalRefresh(state);
  usePortalRefresh(removeState);
  useEffect(() => {
    if (state?.message) saveButton.current?.focus();
  }, [state]);
  const field = `${item.id}`;
  const conflictOpen = Boolean(
    conflict && (item.revision === conflict.against || item.revision === conflict.revision),
  );
  const liveRevision = conflictOpen ? conflict!.revision : item.revision;
  const livePrice = dollarsFromCents(conflictOpen ? conflict!.priceCents : item.price_cents);
  const draft = conflictOpen ? conflict!.draft : undefined;
  const classifiedAlcohol = item.product_category === "alcohol";
  const origin: [string, string][] = [
    ["vendor_id", vendorId],
    ["item_id", item.id],
    ["name", item.name],
    ["price", livePrice],
    ["season", item.season ?? ""],
    ["description", item.description ?? ""],
    ["dietary", item.dietary.join(", ")],
    ["menu_section_choice", item.menu_section?.trim() ?? ""],
  ];
  if (VENDOR_SALES_OPEN) {
    if (item.for_sale) origin.push(["for_sale", "on"]);
    if (item.offer_pickup) origin.push(["offer_pickup", "on"]);
    if (item.offer_preorder) origin.push(["offer_preorder", "on"]);
    if (item.contains_alcohol || classifiedAlcohol) origin.push(["contains_alcohol", "on"]);
    origin.push(["offer_terms", item.offer_terms ?? ""]);
  }

  return (
    <li className="grid gap-3 border-b border-border py-4 last:border-b-0">
      <form
        key={JSON.stringify([
          liveRevision,
          item.name,
          livePrice,
          item.season ?? "",
          item.description ?? "",
          item.dietary.join(", "),
          item.menu_section ?? "",
          item.for_sale,
          item.offer_pickup,
          item.offer_preorder,
          item.offer_terms ?? "",
          item.contains_alcohol,
          draft ? [...draft.entries()] : null,
        ])}
        action={action}
        data-mr-menu="1"
        data-mr-origin={menuFormOrigin(origin)}
        aria-busy={pending || removePending ? "true" : undefined}
        className="grid gap-3 sm:grid-cols-2"
      >
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="item_id" value={item.id} />
        <input type="hidden" name="expected_revision" value={liveRevision ?? ""} />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-name`}>{stallEditor.item}</Label>
          <Input id={`${field}-name`} name="name" required maxLength={160} defaultValue={draft?.get("name") ?? item.name} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-price`}>{stallEditor.price}</Label>
          <Input
            id={`${field}-price`}
            name="price"
            inputMode="decimal"
            placeholder="8.50"
            defaultValue={livePrice}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-season`}>{stallEditor.season}</Label>
          <Input id={`${field}-season`} name="season" maxLength={120} defaultValue={draft?.get("season") ?? item.season ?? ""} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-description`}>{stallEditor.descriptionField}</Label>
          <Input
            id={`${field}-description`}
            name="description"
            maxLength={2000}
            defaultValue={draft?.get("description") ?? item.description ?? ""}
          />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-dietary`}>{stallEditor.dietary}</Label>
          <Input
            id={`${field}-dietary`}
            name="dietary"
            placeholder="vegan, gluten-free"
            defaultValue={draft?.get("dietary") ?? item.dietary.join(", ")}
          />
          <p className="text-sm text-muted-foreground">Shown on the vendor page. Use tags that match the food.</p>
        </div>
        <MenuSectionFields id={field} sections={sections} defaultSection={draft?.get("menu_section_choice") ?? item.menu_section} defaultNewSection={draft?.get("menu_section_new")} />
        {VENDOR_SALES_OPEN ? (
          <SaleFields
            id={field}
            forSale={draft ? draft.has("for_sale") : item.for_sale}
            pickup={draft ? draft.has("offer_pickup") : item.offer_pickup}
            preorder={draft ? draft.has("offer_preorder") : item.offer_preorder}
            terms={draft?.get("offer_terms") ?? item.offer_terms ?? ""}
            containsAlcohol={draft ? draft.has("contains_alcohol") : item.contains_alcohol}
            classifiedAlcohol={classifiedAlcohol}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button ref={saveButton} type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save item"}
          </Button>
          <PortalNote state={state} />
        </div>
      </form>
      <form action={remove} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="item_id" value={item.id} />
        <Button type="submit" variant="outline" disabled={removePending}>
          {removePending ? "Removing…" : "Remove item"}
        </Button>
        <PortalNote state={removeState} />
      </form>
    </li>
  );
}

function AddMenuItem({ vendorId, sections }: { vendorId: string; sections: MenuSectionRef[] }) {
  const [state, action, pending] = useActionState(saveItem, undefined);
  const [formKey, setFormKey] = useState(0);
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.message) setFormKey((key) => key + 1);
  }
  usePortalRefresh(state);
  const origin: [string, string][] = [
    ["vendor_id", vendorId],
    ...["name", "price", "season", "description", "dietary", "menu_section_choice"].map(
      (key): [string, string] => [key, ""],
    ),
  ];
  if (VENDOR_SALES_OPEN) origin.push(["offer_terms", ""]);

  return (
    <div className="mt-4 grid gap-3">
      <h3>{stallEditor.addItem}</h3>
      <form key={formKey} action={action} data-mr-menu="1" data-mr-origin={menuFormOrigin(origin)} aria-busy={pending ? "true" : undefined} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${vendorId}-new-name`}>{stallEditor.item}</Label>
          <Input id={`${vendorId}-new-name`} name="name" required maxLength={160} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${vendorId}-new-price`}>{stallEditor.price}</Label>
          <Input id={`${vendorId}-new-price`} name="price" inputMode="decimal" placeholder="8.50" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${vendorId}-new-season`}>{stallEditor.season}</Label>
          <Input id={`${vendorId}-new-season`} name="season" maxLength={120} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${vendorId}-new-description`}>{stallEditor.descriptionField}</Label>
          <Input id={`${vendorId}-new-description`} name="description" maxLength={2000} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${vendorId}-new-dietary`}>{stallEditor.dietary}</Label>
          <Input id={`${vendorId}-new-dietary`} name="dietary" placeholder="vegan, gluten-free" />
          <p className="text-sm text-muted-foreground">Shown on the vendor page. Use tags that match the food.</p>
        </div>
        <MenuSectionFields id={`${vendorId}-new`} sections={sections} />
        {VENDOR_SALES_OPEN ? (
          <SaleFields
            id={`${vendorId}-new`}
            forSale={false}
            pickup={false}
            preorder={false}
            terms=""
            containsAlcohol={false}
          />
        ) : null}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add item"}
          </Button>
        </div>
      </form>
      <PortalNote state={state} />
    </div>
  );
}

function StallForm({
  vendorId,
  stall,
  last,
  staysWithoutHall,
}: {
  vendorId: string;
  stall: PortalStall;
  last: boolean;
  staysWithoutHall: boolean;
}) {
  const [state, action, pending] = useActionState(saveStall, undefined);
  const [removeState, remove, removePending] = useActionState(removeStall, undefined);
  usePortalRefresh(state);
  usePortalRefresh(removeState);

  return (
    <li className="grid gap-3 border-b border-border py-4 last:border-b-0">
      <div>
        <p className="text-base font-medium">{stall.market_name}</p>
        {stall.market_city ? (
          <p className="text-sm text-muted-foreground">{stall.market_city}</p>
        ) : null}
      </div>
      <form action={action} className="grid gap-3">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="market_id" value={stall.market_id} />
        <input type="hidden" name="market_slug" value={stall.market_slug} />
        <div className="grid gap-1.5">
          <Label htmlFor={`${stall.market_id}-stall`}>{stallEditor.stallLabel}</Label>
          <Input
            id={`${stall.market_id}-stall`}
            name="stall"
            maxLength={80}
            defaultValue={stall.stall ?? ""}
            placeholder="Booth or row"
          />
        </div>
        <DayChoices openDays={stall.open_days} hours={stall.hours} selected={stall.days} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || stall.open_days.length === 0}>
            {pending ? "Saving…" : "Save days"}
          </Button>
          <PortalNote state={state} />
        </div>
      </form>
      <form action={remove} className="grid gap-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="market_id" value={stall.market_id} />
        {last ? (
          <p className="text-sm text-muted-foreground">
            {staysWithoutHall
              ? "This listing stays on the site without a market."
              : "Removing the last market hides the public page until you add a market again."}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={removePending}>
            {removePending ? "Removing…" : "Remove market"}
          </Button>
          <PortalNote state={removeState} />
        </div>
      </form>
    </li>
  );
}

function AddStall({ vendorId, takenIds }: { vendorId: string; takenIds: string[] }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PortalMarketHit[]>([]);
  const [picked, setPicked] = useState<PortalMarketHit | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [state, action, pending] = useActionState(saveStall, undefined);
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.message) {
      setPicked(null);
      setQuery("");
      setHits([]);
      setSearchError(null);
      setSearching(false);
    }
  }
  const takenKey = takenIds.join(",");
  const q = query.trim();
  const short = q.length < 2;
  usePortalRefresh(state);

  useEffect(() => {
    if (short) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchPortalMarkets(q).then((result) => {
        if (cancelled) return;
        setSearching(false);
        setSearchError(result.error);
        const taken = new Set(takenKey.split(",").filter(Boolean));
        setHits(result.markets.filter((market) => !taken.has(market.id)));
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, short, takenKey]);

  return (
    <div className="mt-4 grid gap-3">
      <h3>{stallEditor.addMarket}</h3>
      <div className="grid gap-1.5">
        <Label htmlFor={`${vendorId}-market-q`}>{stallEditor.findAMarket}</Label>
        <Input
          id={`${vendorId}-market-q`}
          value={query}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            setPicked(null);
            setHits([]);
            setSearchError(null);
            setSearching(next.trim().length >= 2);
          }}
          placeholder="Market name"
          autoComplete="off"
        />
      </div>
      {short || !searchError ? null : <p className="text-sm text-destructive">{searchError}</p>}
      {!short && hits.length ? (
        <ul className="grid gap-1">
          {hits.map((market) => (
            <li key={market.id}>
              <button
                type="button"
                className="w-full rounded-lg px-3 py-2.5 text-left outline-none hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                onClick={() => setPicked(market)}
              >
                <span className="block text-base font-medium">{market.name}</span>
                {market.city ? (
                  <span className="mt-0.5 block text-sm text-muted-foreground">{market.city}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : !short && !searchError && !searching ? (
        <p className="text-sm text-muted-foreground">No markets match that name.</p>
      ) : null}
      {picked ? (
        <form action={action} className="grid gap-3 rounded-xl bg-secondary/50 p-4">
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="market_id" value={picked.id} />
          <input type="hidden" name="market_slug" value={picked.slug} />
          <p className="text-base font-medium">{picked.name}</p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${picked.id}-new-stall`}>{stallEditor.stallLabel}</Label>
            <Input id={`${picked.id}-new-stall`} name="stall" maxLength={80} placeholder="Booth or row" />
          </div>
          <DayChoices openDays={picked.openDays} hours={picked.hours} selected={picked.openDays} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || picked.openDays.length === 0}>
              {pending ? "Saving…" : "Add market"}
            </Button>
            <PortalNote state={state} />
          </div>
        </form>
      ) : (
        <PortalNote state={state} />
      )}
    </div>
  );
}

function VendorAudience({
  listing,
  report,
}: {
  listing: PortalListing;
  report?: ListingAudienceReport | null;
}) {
  if (report === undefined) return null;
  return (
    <ListingAudiencePanel
      report={report}
      published={listing.status === "published"}
      channels={listingAudienceChannels({
        phone: listing.phone,
        email: listing.email,
        website: listing.website,
        instagram: listing.instagram,
        directions: vendorRosterOpensDirections(listing.stalls),
        apply: false,
      })}
    />
  );
}

export function VendorPortalEditor({
  listing,
  staysWithoutHall,
  paymentsConfigured,
  feeNote,
  view = "today",
  opportunities = [],
  invites = [],
  invitesOpen = true,
  invitesKnown = false,
  inboxError = null,
  fee = null,
  setupError = null,
  now,
  termsAccepted = false,
  audience,
  search,
  importPreview = false,
  importWrites = false,
}: {
  listing: OwnedPortalListing;
  staysWithoutHall: boolean;
  paymentsConfigured: boolean;
  feeNote: string | null;
  view?: WorkspaceView;
  opportunities?: MarketOpportunity[];
  invites?: VendorInboxInvite[];
  invitesOpen?: boolean;
  invitesKnown?: boolean;
  inboxError?: string | null;
  fee?: string | null;
  setupError?: string | null;
  now: string;
  termsAccepted?: boolean;
  /** Omitted on previews. Null means the totals could not be loaded. */
  audience?: ListingAudienceReport | null;
  /** Omitted when this desk is not showing search totals. Null means they could not be loaded. */
  search?: ProductSearchReport | null;
  importPreview?: boolean;
  importWrites?: boolean;
}) {
  const [importedPrices, setImportedPrices] = useState<ImportedMenuPrices>({});
  const retainedPrices = retainMenuOverlays(listing.menus, importedPrices);
  if (retainedPrices !== importedPrices) setImportedPrices(retainedPrices);
  const menus = useMemo(() => overlayImportedMenu(listing.menus, retainedPrices), [listing.menus, retainedPrices]);
  const importSnapshot = useMemo(
    () => importPreview ? vendorSnapshot({ id: listing.id, name: listing.name, menus }) : null,
    [importPreview, listing.id, listing.name, menus],
  );
  const menuSections = menuSectionsFromItems(menus);
  const full = listing.stalls.length >= 40;
  const [agreeState, agree, agreePending] = useActionState(
    async () => acceptCurrentTerms(),
    undefined,
  );
  const [setupState, setup, setupPending] = useActionState(startPayments, undefined);
  const [dashboardState, dashboard, dashboardPending] = useActionState(
    (_prev: { error: string | null } | undefined, formData: FormData) => openStallDashboard(formData),
    undefined,
  );
  usePortalRefresh(setupState);
  const router = useRouter();
  const hasMarket = listing.stalls.length > 0;
  const marketOnSite = listing.stalls.some((stall) => stall.market_published);
  const forSale = menus.filter((item) => item.for_sale);
  const alcoholOnly = forSale.length > 0 && forSale.every(reservableAlcoholItem);
  const hasSellable = menus.some((item) => sellableMenuItem(item) || reservableAlcoholItem(item));
  const aboutReady = Boolean(listing.name.trim() && (listing.phone?.trim() || listing.email?.trim()));
  const paymentsReady = listing.selling_approved && (listing.card_payments_active || alcoholOnly);
  const pageOnSite = vendorPublicPageExists(listing.status, listing.stalls.length, staysWithoutHall);
  const setupSteps = [
    { title: "Market", done: marketOnSite, view: "markets" as const, body: marketOnSite ? listing.stalls.filter((stall) => stall.market_published).map((stall) => stall.market_name).join(", ") : hasMarket ? "This market isn’t on the site yet." : staysWithoutHall ? "Your page stays up without a market. Add one before shoppers can order." : "Add the market you sell at." },
    { title: "Something to sell", done: hasSellable, view: "products" as const, body: "Add a price of at least $1, and pickup or preorder. Pickup charges only while that market is open. Preorder is how shoppers pay before then. Alcohol is paid at the stall." },
    { title: "Payments", done: paymentsReady, view: "payments" as const, body: !listing.selling_approved ? "Card payments are off." : paymentsReady && !listing.card_payments_active ? "Alcohol is paid at the stall." : listing.payments_started && !listing.card_payments_active ? "Stripe is still checking." : paymentsConfigured ? "Stripe checks who you are and where to send the money." : "Card payments aren’t open yet." },
    { title: "About", done: aboutReady, view: "profile" as const, body: aboutReady ? "Shoppers can see your name and how to reach you." : "Add your name and a phone or email." },
    { title: "On the site", done: pageOnSite, view: "profile" as const, body: pageOnSite ? "Shoppers can open this page." : listing.status === "published" ? "This page stays hidden until a market is on the site." : "This page isn’t on the site yet, so a Buy or Reserve button can’t show." },
  ];
  const setupDone = setupSteps.filter((step) => step.done).length;
  const showSetup = listing.orders.length === 0 && setupDone < setupSteps.length;
  const waitingConfirm = listing.orders.filter(orderNeedsConfirmation);
  const waitingReady = listing.orders.filter(orderNeedsReady);
  const waitingHandoff = listing.orders.filter(orderIsReady);
  const freshOrders = waitingConfirm.length + waitingReady.length + waitingHandoff.length;
  const todayOrders = [
    waitingConfirm.length ? `${waitingConfirm.length} ${waitingConfirm.length === 1 ? "needs" : "need"} confirmation` : "",
    waitingReady.length ? `${waitingReady.length} ${waitingReady.length === 1 ? "needs" : "need"} to be marked ready` : "",
    waitingHandoff.length ? `${waitingHandoff.length} ${waitingHandoff.length === 1 ? "is" : "are"} ready for pickup` : "",
  ].filter(Boolean);
  const todayStall = stallForToday(listing.stalls);
  const todayWeekday = torontoWeekday();
  useEffect(() => {
    if (agreeState?.message) router.refresh();
  }, [agreeState, router]);
  useEffect(() => {
    if (window.location.hash !== "#selling") return;
    const params = new URLSearchParams(window.location.search);
    if (fee === "paid" || fee === "cancelled") params.set("fee", fee);
    params.set("view", "payments");
    router.replace(`/vendor/${listing.id}?${params.toString()}`);
  }, [fee, listing.id, router]);
  function go(next: WorkspaceView) {
    const params = new URLSearchParams();
    if (fee === "paid" || fee === "cancelled") params.set("fee", fee);
    if (next !== "today") params.set("view", next);
    const query = params.toString();
    router.replace(query ? `/vendor/${listing.id}?${query}` : `/vendor/${listing.id}`, { scroll: false });
  }

  const paymentsPanel = (
    <section className="border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2>Getting paid</h2>
      </div>
      <div className="grid gap-4 p-4">
        {feeNote ? <p className="text-base">{feeNote}</p> : null}
        {!VENDOR_SALES_OPEN ? (
          <p className="text-base text-muted-foreground">Shoppers can’t order from you right now.</p>
        ) : !listing.selling_approved ? (
          <div className="grid gap-3">
            <p className="text-base text-muted-foreground">Card payments are off. You can still edit the menu.</p>
            {listing.payments_started && paymentsConfigured ? (
              <form action={dashboard} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="vendor_id" value={listing.id} />
                <Button type="submit" variant="outline" className={actionButton} disabled={dashboardPending}>
                  {dashboardPending ? "Opening…" : "Open Stripe"}
                </Button>
                {dashboardState?.error ? <p className="text-sm text-destructive">{dashboardState.error}</p> : null}
              </form>
            ) : null}
          </div>
        ) : (
          <>
            <p className="text-base text-muted-foreground">
              {listing.card_payments_active
                ? `Shoppers pay you by card. Stripe sends the money to your bank. ${SITE_NAME} does not see your identity or bank account.`
                : `Stripe asks for your identity and bank account so it can pay you. ${SITE_NAME} does not see either one. A buyer can’t pay until Stripe finishes and an item is offered.`}
            </p>
            {paymentsConfigured ? (
              listing.payments_started ? (
                <div className="grid gap-3">
                  <p className="text-base text-muted-foreground">
                    {stallCardStatusCopy({
                      published: listing.status === "published",
                      hasMarket,
                      marketOnSite,
                      cardPaymentsActive: listing.card_payments_active,
                      menus: menus.map((item) => ({
                        forSale: item.for_sale,
                        priceCents: item.price_cents,
                        pickup: item.offer_pickup,
                        preorder: item.offer_preorder,
                        alcohol: item.contains_alcohol,
                      })),
                    })}
                  </p>
                  <p className="text-base text-muted-foreground">
                    {listing.payouts_active
                      ? "Bank deposits are on. Stripe sends the money to your bank each day, 7 days after the charge."
                      : "Bank deposits aren’t on yet. Once they are, Stripe sends the money to your bank each day, 7 days after the charge."}
                  </p>
                  <dl className="grid gap-2 text-base sm:grid-cols-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                      <dt>Card payments</dt>
                      <dd className="font-medium">{listing.card_payments_active ? "On" : "Off"}</dd>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                      <dt>Bank deposits</dt>
                      <dd className="font-medium">{listing.payouts_active ? "On" : "Off"}</dd>
                    </div>
                  </dl>
                  <form action={dashboard} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="vendor_id" value={listing.id} />
                    <Button type="submit" variant="outline" className={actionButton} disabled={dashboardPending}>
                      {dashboardPending ? "Opening…" : "Open Stripe"}
                    </Button>
                    {dashboardState?.error ? <p className="text-sm text-destructive">{dashboardState.error}</p> : null}
                  </form>
                  <StallConnect vendorId={listing.id} cardPaymentsActive={listing.card_payments_active} />
                </div>
              ) : (
                <form action={setup} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="vendor_id" value={listing.id} />
                  <Button type="submit" className={actionButton} disabled={setupPending}>
                    {setupPending ? "Starting…" : "Set up payments"}
                  </Button>
                  {setupError ? <p className="text-sm text-destructive">{setupError}</p> : null}
                  <PortalNote state={setupState} />
                </form>
              )
            ) : (
              <p className="text-base text-muted-foreground">Card payments aren’t open yet.</p>
            )}
            <div className="border-t border-border pt-4">
              <h3>What comes out of a sale</h3>
              <dl className="mt-3 grid gap-3">
                <div>
                  <dt className="text-base font-medium">Item price</dt>
                  <dd className="text-base text-muted-foreground">Paid to you.</dd>
                </div>
                <div>
                  <dt className="text-base font-medium">{SITE_NAME} fee</dt>
                  <dd className="text-base text-muted-foreground">
                    {listing.commission_bps / 100}% of the item price{listing.commission_flat_cents ? `, plus ${formatPrice(listing.commission_flat_cents)}` : ""}. If you cancel, {SITE_NAME} gives its fee back. If the shopper asks for the refund, it does not.
                  </dd>
                </div>
                <div>
                  <dt className="text-base font-medium">Shopper service fee</dt>
                  <dd className="text-base text-muted-foreground">$0.50 when the order is under $15, or $0.99 when it is $15 or more. The shopper pays this. It is not part of your price.</dd>
                </div>
                <div>
                  <dt className="text-base font-medium">Card fee</dt>
                  <dd className="text-base text-muted-foreground">Stripe takes this from the money it sends you. Stripe usually keeps it if the order is refunded.</dd>
                </div>
              </dl>
            </div>
          </>
        )}
      </div>
    </section>
  );

  const ordersPanel = (
    <section className="border border-border bg-card">
      {listing.orders.length ? (
        <ul className="divide-y divide-border">
          {listing.orders.map((order) => {
            const pickupStamp = order.pickup_starts_at ? formatTorontoStamp(order.pickup_starts_at) : null;
            const siblings = order.vendor_charge_id
              ? listing.orders.filter((row) => row.vendor_charge_id === order.vendor_charge_id)
              : [order];
            if (siblings[0]?.id !== order.id) return null;
            return (
              <li key={order.id} className="grid gap-1 px-4 py-4">
                <p className="text-base font-medium">{order.pickup_name || "Shopper"}</p>
                {order.pickup_code ? (
                  <p className="text-sm">Pickup code <span className="type-nums">{order.pickup_code}</span></p>
                ) : null}
                {siblings.map((line) => (
                  <p key={line.id} className="text-sm text-muted-foreground">
                    {line.quantity} × {line.item_name}
                    {line.charge_cents > 0 ? <> · <span className="type-nums">{formatPrice(line.charge_cents)}</span></> : <> · Pay at the vendor</>}
                  </p>
                ))}
                <p className="text-sm text-muted-foreground">
                  <span className="type-nums">{formatPrice(siblings.reduce((sum, line) => sum + line.charge_cents, 0))}</span>
                  {order.service_fee_cents > 0 ? (
                    <>
                      {" "}plus <span className="type-nums">{formatPrice(order.service_fee_cents)}</span> service fee
                    </>
                  ) : null}
                  {" · "}
                  {fulfillmentLabel(order.fulfillment)}
                  {pickupStamp ? <> · <span className="type-nums">{pickupStamp}</span></> : null}
                  {" · "}
                  {vendorOrderLabel(order)}
                </p>
                {order.market_name ? <p className="text-sm text-muted-foreground">{order.market_name}</p> : null}
                {order.vendor_charge_id && order.confirmed_at && siblings.length > 1 ? (
                  <div className="mt-2 grid gap-2">
                    {siblings.filter((line) => line.charge_cents > 0).map((line) => (
                      <form
                        key={`refund-${line.id}`}
                        action={async (formData) => { await refundStallOrderAction(formData); }}
                        onSubmit={(event) => {
                          if (!window.confirm(`Refund ${line.item_name} for ${formatPrice(line.charge_cents)}?`)) {
                            event.preventDefault();
                          }
                        }}
                      >
                        <input type="hidden" name="vendor_id" value={listing.id} />
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="refund_item_id" value={line.id} />
                        <input type="hidden" name="refund_cause" value="vendor" />
                        <Button type="submit" variant="outline" className="h-11 px-4">
                          Refund one item: {line.item_name} · {formatPrice(line.charge_cents)}
                        </Button>
                      </form>
                    ))}
                  </div>
                ) : null}
                {order.buyer_email ? <p className="text-sm text-muted-foreground">{order.buyer_email}</p> : null}
                {order.fulfillment_note ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{order.fulfillment_note}</p> : null}
                {order.status === "refund_pending" ? <p className="text-sm text-muted-foreground">The refund is on its way.</p> : null}
                {order.status === "paid" || order.status === "partially_refunded" || order.status === "reserved" ? (
                  <StallOrderControls
                    vendorId={listing.id}
                    orderId={order.id}
                    fulfillment={order.fulfillment}
                    reserved={order.status === "reserved"}
                    confirmedAt={order.confirmed_at}
                    readyAt={order.ready_at}
                    pickedUpAt={order.picked_up_at}
                    pickupStartsAt={order.pickup_starts_at}
                    pickupEndsAt={order.pickup_ends_at}
                    disputedAt={order.disputed_at}
                    now={Date.parse(now)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-6 text-base text-muted-foreground">No orders yet. New orders show up here.</p>
      )}
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-6xl md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start">
      <aside className="border-b border-border md:sticky md:top-[var(--header-offset)] md:max-h-[calc(100vh-var(--header-offset))] md:self-start md:overflow-y-auto md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-4 py-4 md:pt-6">
          <StallEmblem name={listing.name} src={listing.logo_url} kind="vendor" size="md" />
          <div className="min-w-0">
            <p className="text-base font-medium break-words">{listing.name}</p>
            <p className="text-sm text-muted-foreground">Your page</p>
          </div>
        </div>
        <nav aria-label="Vendor workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
          {(search === undefined ? WORKSPACE_NAV.filter((item) => item.view !== "analytics") : WORKSPACE_NAV).map((item) => {
            const Icon = item.icon;
            const current = view === item.view;
            return (
              <button
                key={item.view}
                id={`nav-${item.view}`}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => go(item.view)}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-2 px-3 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:w-full",
                  current ? "bg-secondary shadow-[inset_0_-3px_0_0_var(--primary)] md:shadow-[inset_3px_0_0_0_var(--primary)]" : "hover:bg-secondary",
                )}
              >
                <Icon size="row" className="shrink-0 text-primary" />
                {item.label}
                {item.view === "orders" && freshOrders > 0 ? (
                  <span className="stall-chip-sm type-nums ml-1 inline-flex min-w-6 justify-center bg-stamp px-1.5 text-sm text-receipt md:ml-auto">{freshOrders}</span>
                ) : null}
                {item.view === "inbox" && invites.some((invite) => invite.status === "pending") ? (
                  <span className="stall-chip-sm type-nums ml-1 inline-flex min-w-6 justify-center bg-stamp px-1.5 text-sm text-receipt md:ml-auto">
                    {invites.filter((invite) => invite.status === "pending").length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </aside>
      <main id="vendor-portal-main" className="min-w-0 px-4 py-6 sm:px-6">
        {termsAccepted ? null : (
          <form action={agree} className="mb-6 grid gap-3 border border-border bg-card px-4 py-4">
            <p className="text-base">
              Agree to the{" "}
              <Link href="/terms" className="font-medium underline">Terms</Link>
              {" "}and the{" "}
              <Link href="/privacy" className="font-medium underline">Privacy policy</Link>
              {" "}before you offer an item or set up payments.
            </p>
            <Button type="submit" disabled={agreePending} className="w-fit">
              {agreePending ? "Saving…" : "I agree"}
            </Button>
            {agreeState?.error ? <p role="alert" className="text-sm text-destructive">{agreeState.error}</p> : null}
          </form>
        )}
        {view === "analytics" && search !== undefined ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Analytics</h1>
              <p className="type-lede mt-2 text-muted-foreground">
                Product searches where something on your menu was on the first page.
              </p>
            </header>
            <ProductSearchPanel
              report={search}
              kind="vendor"
              published={listing.status === "published"}
            />
          </>
        ) : null}
        {view === "today" ? (
          showSetup ? (
            <>
              <header className="mb-6 border-b border-border pb-4">
                <h1>Today</h1>
                <p className="type-lede mt-2 text-muted-foreground">Welcome, {listing.name}.</p>
              </header>
              {audience !== undefined ? <div className="mb-4"><VendorAudience listing={listing} report={audience} /></div> : null}
              <section className="border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <h2>Before shoppers can order</h2>
                  <p className="text-base text-muted-foreground">{setupDone} of {setupSteps.length} complete</p>
                </div>
                <ul>
                  {setupSteps.map((step, index) => (
                    <li key={step.title} className={index > 0 ? "border-t border-border" : undefined}>
                      <button type="button" onClick={() => go(step.view)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-secondary">
                        <span className="min-w-0">
                          <span className="block text-base font-medium">{step.done ? "Done · " : ""}{step.title}</span>
                          <span className="mt-1 block text-sm text-muted-foreground">{step.body}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            <>
              <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h1>Today</h1>
                  <p className="type-lede mt-2 text-muted-foreground">Orders that need you, and the market you’re at.</p>
                </div>
                <a href={`/vendors/${listing.slug}`} className={cn("inline-flex items-center border border-border bg-background hover:bg-muted", actionButton)}>
                  Preview storefront
                </a>
              </header>
              <div className="grid gap-4">
                {audience !== undefined ? <VendorAudience listing={listing} report={audience} /> : null}
                {todayStall ? (
                  <section className="bg-primary px-5 py-5 text-primary-foreground">
                    <h2>{todayStall.market_name}</h2>
                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                      <span>{WEEKDAYS[todayWeekday]}</span>
                      <span className="type-nums whitespace-nowrap">{dayHoursLabel(todayStall.hours, todayWeekday) || "Hours on the market page"}</span>
                    </div>
                    {todayStall.stall ? <p className="mt-3 text-base">{todayStall.stall}</p> : null}
                    <Button type="button" variant="outline" className={cn(actionButton, "mt-4 text-foreground")} onClick={() => go("markets")}>
                      Your markets
                    </Button>
                  </section>
                ) : listing.stalls.length > 0 ? (
                  <section className="border border-border bg-card px-4 py-5">
                    <h2>No market today</h2>
                    <p className="mt-2 text-base text-muted-foreground">Your other markets are on Markets.</p>
                    <Button type="button" variant="outline" className={cn(actionButton, "mt-4")} onClick={() => go("markets")}>
                      Markets
                    </Button>
                  </section>
                ) : (
                  <section className="border border-border bg-card px-4 py-5">
                    <h2>{staysWithoutHall ? "No market yet" : "Add your first market"}</h2>
                    <p className="mt-2 text-base text-muted-foreground">
                      {staysWithoutHall ? "Your page stays up without a market." : "Your page stays hidden until you add a market."}
                    </p>
                  </section>
                )}
                <section className="border border-border bg-card">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <h2>Orders</h2>
                    <button type="button" className="text-base font-medium text-primary" onClick={() => go("orders")}>All orders</button>
                  </div>
                  <p className="px-4 py-4 text-base text-muted-foreground">
                    {todayOrders.length > 0 ? `${todayOrders.join(". ")}.` : "You’re caught up. New orders show up here."}
                  </p>
                </section>
              </div>
            </>
          )
        ) : null}
        {view === "orders" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Orders</h1>
              <p className="type-lede mt-2 text-muted-foreground">Confirm, mark it ready, and hand it over. If you don’t confirm within 24 hours, or the pickup window closes first, the order is cancelled. A paid order is refunded. A reservation was never charged. A confirmed order still open at closing counts as picked up.</p>
            </header>
            {ordersPanel}
          </>
        ) : null}
        {view === "products" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="min-w-0">
                  <h1>Menu</h1>
                  <p className="type-lede mt-2 text-muted-foreground">What you sell, and what shoppers can only look at.</p>
                </div>
                {importSnapshot && listing.status === "published" ? (
                  <ImportButton
                    snapshot={importSnapshot}
                    writesEnabled={importWrites}
                    label={importWrites ? "Update prices from a spreadsheet" : "Check prices from a spreadsheet"}
                    onApplied={(items) => {
                      setImportedPrices((current) => mergeMenuOverlays(listing.menus, current, items));
                      router.refresh();
                    }}
                  />
                ) : null}
              </div>
            </header>
            <section className="border border-border bg-card p-4">
              <MenuSectionsBoard vendorId={listing.id} sections={menuSections} rename={renameOwnedMenuSection} move={moveOwnedMenuSection} />
              {menus.length ? (
                <ul className="mt-2">
                  {menus.map((item) => (
                    <MenuItemForm
                      key={item.id}
                      vendorId={listing.id}
                      item={item}
                      sections={menuSections}
                    />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-base text-muted-foreground">No items yet. Add one, then select it to edit the details.</p>
              )}
              {menus.length < 80 ? <AddMenuItem vendorId={listing.id} sections={menuSections} /> : <p className="mt-4 text-base text-muted-foreground">The menu is full.</p>}
            </section>
          </>
        ) : null}
        {view === "markets" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Markets</h1>
              <p className="type-lede mt-2 text-muted-foreground">Where you sell, and how shoppers find the stall.</p>
            </header>
            <section className="border border-border bg-card p-4">
              {listing.stalls.length ? (
                <ul>
                  {listing.stalls.map((stall) => (
                    <StallForm key={stall.market_id} vendorId={listing.id} stall={stall} last={listing.stalls.length === 1} staysWithoutHall={staysWithoutHall} />
                  ))}
                </ul>
              ) : (
                <p className="text-base text-muted-foreground">
                  {staysWithoutHall ? "Your page stays up without a market." : "Your page stays hidden until you add a market."}
                </p>
              )}
              {full ? <p className="mt-4 text-base text-muted-foreground">You can’t add another market.</p> : <AddStall vendorId={listing.id} takenIds={listing.stalls.map((stall) => stall.market_id)} />}
            </section>
          </>
        ) : null}
        {view === "opportunities" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Market opportunities</h1>
              <p className="type-lede mt-2 text-muted-foreground">Openings markets have posted. Apply on the market’s own site.</p>
            </header>
            <MarketOpportunitiesPanel opportunities={opportunities} />
          </>
        ) : null}
        {view === "inbox" ? (
          <div className="grid gap-4">
            <VendorInbox vendorId={listing.id} invites={invites} error={inboxError} />
            {invitesKnown ? <VendorInvitePause vendorId={listing.id} invitesOpen={invitesOpen} /> : null}
          </div>
        ) : null}
        {view === "profile" ? (
          <>
            <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
              <div>
                <h1>About</h1>
                <p className="type-lede mt-2 text-muted-foreground">Your name, photo, and how shoppers reach you.</p>
              </div>
              <a href={`/vendors/${listing.slug}`} className={cn("inline-flex items-center border border-border bg-background hover:bg-muted", actionButton)}>
                Preview storefront
              </a>
            </header>
            <div className="grid gap-4">
              <section className="border border-border bg-card p-4">
                <h2>Business details</h2>
                <div className="mt-4">
                  <ListingForm
                    key={[listing.name, listing.about ?? "", listing.phone ?? "", listing.email ?? "", listing.tags.join(",")].join("\n")}
                    listing={listing}
                  />
                </div>
              </section>
              <section className="border border-border bg-card p-4">
                <h2>Logo</h2>
                <div className="mt-4"><LogoForm listing={listing} /></div>
              </section>
              <section className="border border-border bg-card p-4">
                <MaintenanceOptOutForm kind="vendor" listingId={listing.id} selected={listing.maintenance_opt_outs} />
              </section>
            </div>
          </>
        ) : null}
        {view === "payments" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Payments</h1>
              <p className="type-lede mt-2 text-muted-foreground">
                {!listing.selling_approved
                  ? "Card payments are off."
                  : alcoholOnly && !listing.card_payments_active
                    ? "Alcohol is paid at the stall."
                    : listing.card_payments_active
                      ? "Shoppers pay you by card. The money goes to your bank."
                      : "Finish Stripe before a shopper can pay you by card."}
              </p>
            </header>
            {paymentsPanel}
            {listing.orders.some((order) => order.disputed_at) ? (
              <section className="mt-4 border border-border bg-card">
                <div className="border-b border-border px-4 py-3">
                  <h2>A payment under review</h2>
                  <p className="mt-2 text-base text-muted-foreground">Open the order to see the shopper. Answer the bank in Stripe.</p>
                </div>
                <ul className="divide-y divide-border">
                  {listing.orders.filter((order) => order.disputed_at).map((order) => (
                    <li key={order.id} className="grid gap-1 px-4 py-4">
                      <p className="text-base font-medium">{order.pickup_name || "Shopper"}</p>
                      <p className="text-sm text-muted-foreground">
                        {order.quantity} × {order.item_name}
                        {order.market_name ? ` · ${order.market_name}` : ""}
                      </p>
                      <p className="type-nums text-base">{formatPrice(order.charge_cents)}</p>
                    </li>
                  ))}
                </ul>
                {listing.payments_started ? (
                  <form action={dashboard} className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-4">
                    <input type="hidden" name="vendor_id" value={listing.id} />
                    <Button type="submit" variant="outline" className={actionButton} disabled={dashboardPending}>
                      {dashboardPending ? "Opening…" : "Open Stripe"}
                    </Button>
                    {dashboardState?.error ? <p className="text-sm text-destructive">{dashboardState.error}</p> : null}
                  </form>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
