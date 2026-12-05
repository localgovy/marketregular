"use client";

import { useActionState, useEffect, useState } from "react";
import { shrinkLogoInput } from "@/lib/shrink-logo";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  beginStallPayments,
  confirmStallOrderAction,
  declineStallOrderAction,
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
  saveOwnedMenuItem,
  saveOwnedStall,
  saveOwnedVendor,
  searchPortalMarkets,
  uploadOwnedLogo,
} from "@/app/actions/vendor-portal";
import { MenuSectionFields } from "@/components/menu-section-fields";
import { MenuSectionsBoard } from "@/components/menu-sections-board";
import { ListingMark } from "@/components/listing-mark";
import { MaintenanceOptOutForm } from "@/components/maintenance-opt-outs";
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
  normalizePortalTag,
  PORTAL_TAG_CAP,
  type PortalHours,
  type PortalListing,
  type PortalMarketHit,
  type PortalMenuItem,
  type PortalResult,
  type PortalStall,
} from "@/lib/vendor-portal";
import { SITE_NAME } from "@/lib/constants";
import {
  formatTorontoStamp,
  fulfillmentLabel,
  orderStatusLabel,
  stallCardStatusCopy,
  torontoDateTimeLocal,
  VENDOR_SALES_OPEN,
} from "@/lib/selling";
import { siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";

const stallEditor = siteCopy["/vendor/[id]"];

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
        Phone and email show on the public page.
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
  pickedUpAt,
  disputedAt,
  pickupStartsAt,
}: {
  vendorId: string;
  orderId: string;
  fulfillment: string;
  reserved: boolean;
  confirmedAt: string | null;
  pickedUpAt: string | null;
  disputedAt: string | null;
  pickupStartsAt: string | null;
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
  const [timeState, saveTime, timePending] = useActionState(
    (_prev: PortalResult | undefined, formData: FormData) => saveStallPickupStart(formData),
    undefined,
  );
  usePortalRefresh(confirmState);
  usePortalRefresh(declineState);
  usePortalRefresh(refundState);
  usePortalRefresh(timeState);
  const pickupStamp = pickupStartsAt ? formatTorontoStamp(pickupStartsAt) : null;
  const needsPickupBeforeConfirm = fulfillment === "preorder" && !pickupStartsAt;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3">
      {disputedAt ? (
        <p className="basis-full text-sm text-muted-foreground">
          This payment is being reviewed. Respond in the payments panel above.
        </p>
      ) : null}
      {!confirmedAt && !pickedUpAt && !disputedAt ? (
        <>
          <form action={confirm}>
            <input type="hidden" name="vendor_id" value={vendorId} />
            <input type="hidden" name="order_id" value={orderId} />
            <Button type="submit" variant="outline" disabled={confirmPending || needsPickupBeforeConfirm || timePending}>
              {confirmPending ? "Saving…" : "Confirm"}
            </Button>
          </form>
          <form action={decline}>
            <input type="hidden" name="vendor_id" value={vendorId} />
            <input type="hidden" name="order_id" value={orderId} />
            <Button type="submit" variant="outline" disabled={declinePending}>
              {declinePending ? "Saving…" : "Decline"}
            </Button>
          </form>
          {confirmState?.error ? <p className="text-sm text-destructive">{confirmState.error}</p> : null}
          {declineState?.error ? <p className="text-sm text-destructive">{declineState.error}</p> : null}
          {confirmState?.message ? <p className="text-sm text-muted-foreground">{confirmState.message}</p> : null}
        </>
      ) : null}
      {confirmedAt && !pickedUpAt && !disputedAt ? (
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
                  Refund at shopper’s request
                  <span className="block text-muted-foreground">
                    Your {SITE_NAME} commission and flat fee stay on the order.
                  </span>
                </span>
              </label>
              <label className="flex items-baseline gap-2 text-sm">
                <input type="radio" name="refund_cause" value="vendor" className="accent-primary" required />
                <span>
                  Cancel as vendor
                  <span className="block text-muted-foreground">
                    Your {SITE_NAME} commission and flat fee are returned.
                  </span>
                </span>
              </label>
            </fieldset>
          )}
          <Button type="submit" variant="outline" disabled={refundPending} className="w-fit">
            {refundPending ? "Saving…" : reserved ? "Cancel reservation" : "Submit refund"}
          </Button>
          {refundState?.error ? <p role="alert" className="text-sm text-destructive">{refundState.error}</p> : null}
          {refundState?.message ? <p className="text-sm text-muted-foreground">{refundState.message}</p> : null}
        </form>
      ) : null}
      <form action={saveTime} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="order_id" value={orderId} />
        <div className="grid gap-1">
          {pickupStamp ? <p className="type-nums text-sm">{pickupStamp}</p> : null}
          <Label htmlFor={`${orderId}-pickup`}>
            {pickupStartsAt ? "Change pickup time" : "Pickup starts (Toronto time)"}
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
              Save a pickup time during this market’s hours before confirming the preorder.
            </p>
          ) : null}
        </div>
        <Button type="submit" variant="outline" disabled={timePending}>
          {timePending ? "Saving…" : "Save time"}
        </Button>
        {timeState?.error ? <p className="text-sm text-destructive">{timeState.error}</p> : null}
      </form>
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
      <label className="flex items-baseline gap-2 text-sm">
        <input type="checkbox" name="contains_alcohol" defaultChecked={containsAlcohol} className="accent-primary" />
        <span>
          {classifiedAlcohol
            ? "Alcohol. Buyers reserve it, pay at the vendor, and show ID."
            : "Contains alcohol. Buyers reserve it, pay at the vendor, and show ID."}
        </span>
      </label>
      <p className="text-sm text-muted-foreground">
        A sale needs a price of at least $1.00, and pickup or preorder. Buyers pay this vendor.
        {classifiedAlcohol ? " Alcohol is reserved and paid at the vendor." : ""}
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
  item: PortalMenuItem;
  sections: MenuSectionRef[];
}) {
  const [state, action, pending] = useActionState(saveItem, undefined);
  const [removeState, remove, removePending] = useActionState(removeItem, undefined);
  usePortalRefresh(state);
  usePortalRefresh(removeState);
  const field = `${item.id}`;

  return (
    <li className="grid gap-3 border-b border-border py-4 last:border-b-0">
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <input type="hidden" name="item_id" value={item.id} />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-name`}>{stallEditor.item}</Label>
          <Input id={`${field}-name`} name="name" required maxLength={160} defaultValue={item.name} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-price`}>{stallEditor.price}</Label>
          <Input
            id={`${field}-price`}
            name="price"
            inputMode="decimal"
            placeholder="8.50"
            defaultValue={dollarsFromCents(item.price_cents)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-season`}>{stallEditor.season}</Label>
          <Input id={`${field}-season`} name="season" maxLength={120} defaultValue={item.season ?? ""} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-description`}>{stallEditor.descriptionField}</Label>
          <Input
            id={`${field}-description`}
            name="description"
            maxLength={2000}
            defaultValue={item.description ?? ""}
          />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-dietary`}>{stallEditor.dietary}</Label>
          <Input
            id={`${field}-dietary`}
            name="dietary"
            placeholder="vegan, gluten-free"
            defaultValue={item.dietary.join(", ")}
          />
          <p className="text-sm text-muted-foreground">Shown on the vendor page. Use tags that match the food.</p>
        </div>
        <MenuSectionFields id={field} sections={sections} defaultSection={item.menu_section} />
        {VENDOR_SALES_OPEN ? (
          <SaleFields
            id={field}
            forSale={item.for_sale}
            pickup={item.offer_pickup}
            preorder={item.offer_preorder}
            terms={item.offer_terms ?? ""}
            containsAlcohol={item.contains_alcohol}
            classifiedAlcohol={item.product_category === "alcohol"}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>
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

  return (
    <div className="mt-4 grid gap-3">
      <h3>{stallEditor.addItem}</h3>
      <form key={formKey} action={action} className="grid gap-3 sm:grid-cols-2">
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
              : "Removing the last market hides the public page until you add a hall again."}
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

export function VendorPortalEditor({
  listing,
  staysWithoutHall,
  paymentsConfigured,
  feeNote,
  setupError = null,
}: {
  listing: PortalListing;
  staysWithoutHall: boolean;
  paymentsConfigured: boolean;
  feeNote: string | null;
  setupError?: string | null;
}) {
  const menuSections = menuSectionsFromItems(listing.menus);
  const full = listing.stalls.length >= 40;
  const [setupState, setup, setupPending] = useActionState(startPayments, undefined);
  const [dashboardState, dashboard, dashboardPending] = useActionState(
    (_prev: { error: string | null } | undefined, formData: FormData) => openStallDashboard(formData),
    undefined,
  );
  usePortalRefresh(setupState);

  return (
    <div className="grid gap-10">
      <MaintenanceOptOutForm
        kind="vendor"
        listingId={listing.id}
        selected={listing.maintenance_opt_outs}
      />
      {VENDOR_SALES_OPEN ? (
      <section id="selling">
        <h2>{stallEditor.selling}</h2>
        {feeNote ? <p className="mt-2 text-sm text-muted-foreground">{feeNote}</p> : null}
        {listing.selling_approved ? (
          <div className="mt-4 grid gap-4">
            <p className="text-base text-muted-foreground">
              Stripe, not {SITE_NAME}, asks for your identity and bank account. Stripe needs them so this
              vendor can be paid, and so a buyer&apos;s card statement shows the vendor. {SITE_NAME} does not
              see the bank account number or the identity document. When Stripe finishes checking, buyers
              can pay this vendor on the site.
            </p>
            {paymentsConfigured ? (
              listing.payments_started ? (
                <div className="grid gap-3">
                  <p className="text-base text-muted-foreground">
                    {stallCardStatusCopy({
                      published: listing.status === "published",
                      cardPaymentsActive: listing.card_payments_active,
                      menus: listing.menus.map((item) => ({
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
                      ? "Payouts are on. Stripe pays this vendor on Stripe's schedule. A new Canadian account is currently daily, 7 days after the charge."
                      : "Payouts are not on yet. Stripe pays a new vendor on Stripe's schedule. A new Canadian account is currently daily, 7 days after the charge, once payouts are on."}
                  </p>
                  {listing.card_payments_active ? (
                    <form action={dashboard} className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="vendor_id" value={listing.id} />
                      <Button type="submit" variant="outline" disabled={dashboardPending}>
                        {dashboardPending ? "Opening…" : "Open vendor dashboard"}
                      </Button>
                      {dashboardState?.error ? (
                        <p className="text-sm text-destructive">{dashboardState.error}</p>
                      ) : null}
                    </form>
                  ) : null}
                  <StallConnect vendorId={listing.id} cardPaymentsActive={listing.card_payments_active} />
                </div>
              ) : (
                <form action={setup} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="vendor_id" value={listing.id} />
                  <Button type="submit" disabled={setupPending}>
                    {setupPending ? "Starting…" : "Set up payments"}
                  </Button>
                  {setupError ? <p className="text-sm text-destructive">{setupError}</p> : null}
                  <PortalNote state={setupState} />
                </form>
              )
            ) : (
              <p className="text-sm text-muted-foreground">Payments are not available yet.</p>
            )}
            <p className="text-base text-muted-foreground">
              Buyers pay this vendor. {SITE_NAME} keeps {listing.commission_bps / 100}% of the item
              subtotal plus {formatPrice(listing.commission_flat_cents)} on each order. The shopper also pays
              a service fee of $0.50 when the order is under $15, or $0.99 when it is $15 or more. That fee is
              its own line, and the percentage is not charged on it. Stripe&apos;s card processing fee comes out
              of this vendor. On a refund, Stripe usually keeps that processing fee. The {listing.commission_bps / 100}%
              and the flat fee come back only when this vendor cancels.
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Selling is off for this vendor. You can still set pickup or preorder on an item.
          </p>
        )}
        {listing.orders.length ? (
          <>
          <p className="mt-4 text-base text-muted-foreground">
            A shopper can cancel until you confirm. After 24 hours with no confirmation, the order is
            cancelled and the shopper is refunded in full. After you confirm, an order left at close counts
            as picked up.
            {listing.card_payments_active ? " After that, a refund is in the payments panel." : ""}
          </p>
          <ul className="divide-y divide-border">
            {listing.orders.map((order) => {
              const pickupStamp = order.pickup_starts_at ? formatTorontoStamp(order.pickup_starts_at) : null;
              return (
              <li key={order.id} className="grid gap-1 py-3">
                <p className="text-base font-medium">{order.item_name}</p>
                <p className="type-nums text-sm text-muted-foreground">
                  {order.quantity} · {formatPrice(order.charge_cents)}
                  {order.service_fee_cents > 0
                    ? ` plus ${formatPrice(order.service_fee_cents)} service fee · ${formatPrice(order.charge_cents + order.service_fee_cents)}`
                    : ""}{" "}
                  · {fulfillmentLabel(order.fulfillment)}
                  {pickupStamp ? ` · ${pickupStamp}` : ""} · {orderStatusLabel(order.status, order.ready_at, { confirmedAt: order.confirmed_at, pickedUpAt: order.picked_up_at })}
                </p>
                {order.status === "refund_pending" ? (
                  <p className="text-sm text-muted-foreground">The refund is on its way.</p>
                ) : null}
                {order.status === "paid" || order.status === "partially_refunded" || order.status === "reserved" ? (
                  <StallOrderControls
                    vendorId={listing.id}
                    orderId={order.id}
                    fulfillment={order.fulfillment}
                    reserved={order.status === "reserved"}
                    confirmedAt={order.confirmed_at}
                    pickedUpAt={order.picked_up_at}
                    pickupStartsAt={order.pickup_starts_at}
                    disputedAt={order.disputed_at}
                  />
                ) : null}
                {order.pickup_name ? <p className="text-sm">{order.pickup_name}</p> : null}
                {order.market_name ? <p className="text-sm text-muted-foreground">{order.market_name}</p> : null}
                {order.buyer_email ? (
                  <p className="text-sm text-muted-foreground">{order.buyer_email}</p>
                ) : null}
                {order.fulfillment_note ? (
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">{order.fulfillment_note}</p>
                ) : null}
                {order.delivery_line1 ? (
                  <p className="text-sm text-muted-foreground">
                    {[order.delivery_name, order.delivery_line1, order.delivery_city, order.delivery_region, order.delivery_postal]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                ) : null}
              </li>
              );
            })}
          </ul>
          </>
        ) : listing.selling_approved ? (
          <p className="mt-4 text-sm text-muted-foreground">No paid orders yet.</p>
        ) : null}
      </section>
      ) : (
        <p className="text-sm text-muted-foreground">Listing for sale is closed for now.</p>
      )}
      <section>
        <h2>{stallEditor.profile}</h2>
        <div className="mt-4">
          <ListingForm
            key={[
              listing.name,
              listing.about ?? "",
              listing.phone ?? "",
              listing.email ?? "",
              listing.website ?? "",
              listing.instagram ?? "",
              listing.tiktok ?? "",
              listing.facebook ?? "",
              listing.tags.join(","),
            ].join("\n")}
            listing={listing}
          />
        </div>
      </section>
      <section>
        <h2>{stallEditor.logo}</h2>
        <div className="mt-4">
          <LogoForm listing={listing} />
        </div>
      </section>
      <section>
        <h2>{stallEditor.menu}</h2>
        <MenuSectionsBoard
          vendorId={listing.id}
          sections={menuSections}
          rename={renameOwnedMenuSection}
          move={moveOwnedMenuSection}
        />
        {listing.menus.length ? (
          <ul className="mt-2">
            {listing.menus.map((item) => (
              <MenuItemForm
                key={[
                  item.id,
                  item.price_cents ?? "",
                  item.menu_section ?? "",
                  item.menu_section_order ?? "",
                  item.for_sale ? "1" : "0",
                  item.offer_delivery ? "1" : "0",
                  item.offer_pickup ? "1" : "0",
                  item.offer_preorder ? "1" : "0",
                  item.offer_terms ?? "",
                  item.contains_alcohol ? "1" : "0",
                ].join("\n")}
                vendorId={listing.id}
                item={item}
                sections={menuSections}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No items yet.</p>
        )}
        {listing.menus.length < 80 ? (
          <AddMenuItem vendorId={listing.id} sections={menuSections} />
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">The menu is full.</p>
        )}
      </section>
      <section>
        <h2>{stallEditor.markets}</h2>
        <p className="mt-2 text-base text-muted-foreground">
          Add a market on the days this vendor is there. Those days show on the public page.
        </p>
        {listing.stalls.length ? (
          <ul className="mt-2">
            {listing.stalls.map((stall) => (
              <StallForm
                key={stall.market_id}
                vendorId={listing.id}
                stall={stall}
                last={listing.stalls.length === 1}
                staysWithoutHall={staysWithoutHall}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {staysWithoutHall
              ? "This listing stays on the site without a market."
              : "This vendor is not at a hall, so the public page is hidden until you add one."}
          </p>
        )}
        {full ? (
          <p className="mt-4 text-sm text-muted-foreground">The vendor list is full.</p>
        ) : (
          <AddStall vendorId={listing.id} takenIds={listing.stalls.map((stall) => stall.market_id)} />
        )}
      </section>
    </div>
  );
}
