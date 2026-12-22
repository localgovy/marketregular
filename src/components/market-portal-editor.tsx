"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useActionState, useCallback, useContext, useEffect, useRef, useState, createContext, type ComponentType, type FormEvent, type ReactNode } from "react";
import { shrinkLogoInput } from "@/lib/shrink-logo";
import {
  clearMarketVendorLogo,
  clearOwnedMarketLogo,
  createMarketVendor,
  deleteMarketRoster,
  deleteOwnedSchedule,
  saveMarketRoster,
  saveMarketVendorProfile,
  saveOwnedMarket,
  saveOwnedSchedule,
  searchPortalVendors,
  uploadMarketVendorLogo,
  uploadOwnedMarketLogo,
} from "@/app/actions/market-portal";
import { ListingMark } from "@/components/listing-mark";
import { MaintenanceOptOutForm } from "@/components/maintenance-opt-outs";
import { MarketVendorSearch } from "@/components/market-vendor-search";
import { AccountMark, BangMark, CaretRightMark, ChalkTallyMark, SearchMark, SignMark, StallMark, WeekMark, type MarkProps } from "@/components/marks";
import { SearchField } from "@/components/search-field";
import { ListingAudiencePanel } from "@/components/listing-audience-panel";
import { ProductSearchPanel } from "@/components/product-search-panel";
import { ImportButton } from "@/components/imports/import-button";
import { StallEmblem } from "@/components/stall-emblem";
import { marketSnapshot } from "@/lib/imports/snapshot";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AMENITY_TAGS, PRODUCT_TAGS, RECORD_TAGS, WEEKDAYS } from "@/lib/constants";
import {
  MARKET_CREATED_CAP,
  MARKET_ROSTER_CAP,
  MARKET_SCHEDULE_CAP,
  openDaysFromSchedules,
  type MarketPortalListing,
  type MarketPortalSchedule,
  type MarketRosterStall,
  type PortalVendorHit,
} from "@/lib/market-portal";
import {
  listingAudienceChannels,
  marketOpensDirections,
  type ListingAudienceReport,
} from "@/lib/listing-audience";
import type { ProductSearchReport } from "@/lib/product-search-analytics";
import {
  blockedHoursMessage,
  daysLabel,
  deskAttention,
  monthName,
  nextMarketSession,
  ownershipCopy,
  parseDeskView,
  seasonLabel,
  sessionsOn,
  vendorsBlockedByNextHours,
  weekPoints,
  type DeskAttention,
  type DeskView,
} from "@/lib/market-desk";
import { formatHours, sortScheduleRows } from "@/lib/schedule";
import { tagLabel } from "@/lib/tag-label";
import { cn } from "@/lib/utils";
import {
  dayHoursLabel,
  normalizePortalTag,
  PORTAL_TAG_CAP,
  type PortalHours,
  type PortalResult,
} from "@/lib/vendor-portal";
import { siteCopy } from "@/content/site-copy";

const marketEditor = siteCopy["/market/[id]"];
const actionButton = "h-11 px-4";
const portalCopy = siteCopy["/market"];

const PreviewSubmit = createContext<((event: FormEvent<HTMLFormElement>) => boolean) | null>(null);

function usePreviewSubmit() {
  return useContext(PreviewSubmit);
}

function usePreviewHold() {
  const blockPreview = usePreviewSubmit();
  const [held, setHeld] = useState<string | null>(null);
  return {
    hold(event: FormEvent<HTMLFormElement>) {
      if (blockPreview?.(event)) setHeld("This preview does not save.");
    },
    note: held ? <p role="status" className="text-sm text-primary">{held}</p> : null,
  };
}

const MARKET_TAGS = [...PRODUCT_TAGS, ...AMENITY_TAGS, ...RECORD_TAGS];

function bindPortal(action: (formData: FormData) => Promise<PortalResult>) {
  return (_prev: PortalResult | undefined, formData: FormData) => action(formData);
}

const saveListing = bindPortal(saveOwnedMarket);
const uploadLogo = bindPortal(uploadOwnedMarketLogo);
const clearLogo = bindPortal(clearOwnedMarketLogo);
const saveHours = bindPortal(saveOwnedSchedule);
const removeHours = bindPortal(deleteOwnedSchedule);
const saveStall = bindPortal(saveMarketRoster);
const removeStall = bindPortal(deleteMarketRoster);
const saveStallProfile = bindPortal(saveMarketVendorProfile);
const uploadStallLogo = bindPortal(uploadMarketVendorLogo);
const clearStallLogo = bindPortal(clearMarketVendorLogo);
const addStall = bindPortal(createMarketVendor);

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

function TagPicker({
  id,
  tags,
  choices,
}: {
  id: string;
  tags: string[];
  choices: readonly string[];
}) {
  const choiceSet = new Set<string>(choices);
  const [selected, setSelected] = useState(() => new Set(tags.filter((tag) => choiceSet.has(tag))));
  const [extras, setExtras] = useState(() => tags.filter((tag) => !choiceSet.has(tag)));
  const [draft, setDraft] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const all = [...choices.filter((tag) => selected.has(tag)), ...extras];

  function addExtra() {
    const cleaned = normalizePortalTag(draft);
    if (!cleaned) {
      setTagError("That tag is not allowed.");
      return;
    }
    const already = choiceSet.has(cleaned) ? selected.has(cleaned) : extras.includes(cleaned);
    if (!already && selected.size + extras.length >= PORTAL_TAG_CAP) {
      setTagError("Too many tags.");
      return;
    }
    setTagError(null);
    setDraft("");
    if (choiceSet.has(cleaned)) {
      setSelected((current) => new Set(current).add(cleaned));
      return;
    }
    setExtras((current) => (current.includes(cleaned) ? current : [...current, cleaned]));
  }

  function toggle(tag: string) {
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
        {choices.map((tag) => {
          const on = selected.has(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(tag)}
              className={cn(
                "stall-chip-sm inline-flex h-9 items-center px-3 text-sm font-medium",
                on ? "bg-stamp text-chalk" : "border border-input bg-card text-foreground hover:bg-muted",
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
          <Label htmlFor={`${id}-extra-tag`}>{marketEditor.anotherTag}</Label>
          <Input
            id={`${id}-extra-tag`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addExtra();
            }}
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
    return <p className="text-sm text-muted-foreground">Add hours before choosing days.</p>;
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
            {hoursLabel ? <span className="type-nums text-muted-foreground">{hoursLabel}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

function ContactFields({
  id,
  phone,
  email,
  website,
  instagram,
  tiktok,
  facebook,
}: {
  id: string;
  phone: string;
  email: string;
  website: string;
  instagram: string;
  tiktok: string;
  facebook: string;
}) {
  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-phone`}>{marketEditor.phone}</Label>
        <Input id={`${id}-phone`} name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={phone} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-email`}>{marketEditor.email}</Label>
        <Input
          id={`${id}-email`}
          name="email"
          type="email"
          autoComplete="email"
          maxLength={120}
          defaultValue={email}
        />
      </div>
      <p className="text-sm text-muted-foreground sm:col-span-2">Phone shows on the public page. An email shows there after you save one.</p>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-website`}>{marketEditor.website}</Label>
        <Input id={`${id}-website`} name="website" defaultValue={website} maxLength={2048} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-instagram`}>{marketEditor.instagram}</Label>
        <Input id={`${id}-instagram`} name="instagram" defaultValue={instagram} maxLength={2048} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-tiktok`}>{marketEditor.tiktok}</Label>
        <Input id={`${id}-tiktok`} name="tiktok" defaultValue={tiktok} maxLength={2048} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-facebook`}>{marketEditor.facebook}</Label>
        <Input id={`${id}-facebook`} name="facebook" defaultValue={facebook} maxLength={2048} />
      </div>
    </>
  );
}

function ListingForm({ listing }: { listing: MarketPortalListing }) {
  const previewHold = usePreviewHold();
  const [state, action, pending] = useActionState(saveListing, undefined);
  usePortalRefresh(state);
  const id = listing.id;

  return (
    <form
      action={action}
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(event) => {
        previewHold.hold(event);
      }}
    >
      <input type="hidden" name="market_id" value={id} />
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-name`}>{marketEditor.name}</Label>
        <Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={listing.name} />
        <p className="text-sm text-muted-foreground">{`The page address stays /markets/${listing.slug}.`}</p>
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-about`}>{marketEditor.about}</Label>
        <Textarea id={`${id}-about`} name="about" rows={5} maxLength={4000} defaultValue={listing.about ?? ""} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <p className="text-sm text-muted-foreground">Address</p>
        <p className="text-base">
          {[listing.address, listing.city, listing.province, listing.postal_code]
            .filter(Boolean)
            .join(", ")}
        </p>
        <p className="text-sm text-muted-foreground">A move is set in admin, with the map pin.</p>
      </div>
      <TagPicker id={id} tags={listing.tags} choices={MARKET_TAGS} />
      <ContactFields
        id={id}
        phone={listing.phone ?? ""}
        email={listing.email ?? ""}
        website={listing.website ?? ""}
        instagram={listing.instagram ?? ""}
        tiktok={listing.tiktok ?? ""}
        facebook={listing.facebook ?? ""}
      />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save listing"}
        </Button>
        <PortalNote state={state} />
        {previewHold.note}
      </div>
    </form>
  );
}

function LogoForm({ listing }: { listing: MarketPortalListing }) {
  const uploadHold = usePreviewHold();
  const clearHold = usePreviewHold();
  const [uploadState, upload, uploadPending] = useActionState(uploadLogo, undefined);
  const [clearState, clear, clearPending] = useActionState(clearLogo, undefined);
  usePortalRefresh(uploadState);
  usePortalRefresh(clearState);

  return (
    <div className="grid gap-4">
      {listing.logo_url ? <ListingMark src={listing.logo_url} className="h-16 w-24" /> : null}
      <form
        action={upload}
        className="grid gap-3"
        onSubmit={(event) => {
          uploadHold.hold(event);
        }}
      >
        <input type="hidden" name="market_id" value={listing.id} />
        <div className="grid gap-1.5">
          <Label htmlFor={`${listing.id}-logo`}>{marketEditor.logo}</Label>
          <Input
            id={`${listing.id}-logo`}
            name="logo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required
            onChange={(event) => {
              void shrinkLogoInput(event.currentTarget);
            }}
          />
        </div>
        <p className="text-sm text-muted-foreground">JPEG, PNG, or WebP, under 5 MB. Use a logo you have the right to show.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={uploadPending}>
            {uploadPending ? "Saving…" : "Upload logo"}
          </Button>
          <PortalNote state={uploadState} />
          {uploadHold.note}
        </div>
      </form>
      {listing.logo_url ? (
        <form
          action={clear}
          className="flex flex-wrap items-center gap-3"
          onSubmit={(event) => {
            clearHold.hold(event);
          }}
        >
          <input type="hidden" name="market_id" value={listing.id} />
          <Button type="submit" variant="outline" disabled={clearPending}>
            {clearPending ? "Removing…" : "Remove logo"}
          </Button>
          <PortalNote state={clearState} />
          {clearHold.note}
        </form>
      ) : null}
    </div>
  );
}

function HoursForm({
  marketId,
  schedule,
  schedules,
  stalls,
  onSaved,
}: {
  marketId: string;
  schedule?: MarketPortalSchedule;
  schedules: MarketPortalSchedule[];
  stalls: MarketRosterStall[];
  onSaved?: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveHours, undefined);
  const [removeState, remove, removePending] = useActionState(removeHours, undefined);
  const [formKey, setFormKey] = useState(0);
  const [seen, setSeen] = useState(state);
  const [blocked, setBlocked] = useState<string | null>(null);
  const blockPreview = usePreviewSubmit();
  if (!schedule && state !== seen) {
    setSeen(state);
    if (state?.message) setFormKey((key) => key + 1);
  }
  if (schedule && state !== seen) setSeen(state);
  usePortalRefresh(state);
  usePortalRefresh(removeState);
  useEffect(() => {
    if (state?.message) onSaved?.(state.message);
  }, [state, onSaved]);
  useEffect(() => {
    if (removeState?.message) onSaved?.(removeState.message);
  }, [removeState, onSaved]);
  const field = schedule?.id ?? `${marketId}-new-hours`;

  function blockChange(nextWeekday: number | null) {
    const names = vendorsBlockedByNextHours(schedules, stalls, schedule?.id ?? null, nextWeekday);
    if (!names.length) {
      setBlocked(null);
      return false;
    }
    setBlocked(blockedHoursMessage(names));
    return true;
  }

  return (
    <div className="grid gap-3 px-4 py-4">
      <form
        key={schedule ? schedule.id : formKey}
        action={action}
        className="grid gap-3"
        onSubmit={(event) => {
          const weekday = Number(String(new FormData(event.currentTarget).get("weekday") ?? ""));
          if (blockChange(weekday) || blockPreview?.(event)) event.preventDefault();
        }}
      >
        <input type="hidden" name="market_id" value={marketId} />
        {schedule ? <input type="hidden" name="schedule_id" value={schedule.id} /> : null}
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-weekday`}>{marketEditor.day}</Label>
          <select
            id={`${field}-weekday`}
            name="weekday"
            defaultValue={schedule?.weekday ?? 6}
            className="h-8 w-full rounded-none border border-input bg-transparent px-2.5 text-base md:text-sm"
          >
            {WEEKDAYS.map((day, index) => (
              <option key={day} value={index}>
                {day}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`${field}-opens`}>{marketEditor.opens}</Label>
            <Input
              id={`${field}-opens`}
              name="opens_at"
              type="time"
              required
              defaultValue={schedule?.opens_at ?? "08:00"}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${field}-closes`}>{marketEditor.closes}</Label>
            <Input
              id={`${field}-closes`}
              name="closes_at"
              type="time"
              required
              defaultValue={schedule?.closes_at ?? "14:00"}
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-season-start`}>{marketEditor.seasonStart}</Label>
          <Input
            id={`${field}-season-start`}
            name="season_start"
            placeholder="MM-DD"
            maxLength={5}
            defaultValue={schedule?.season_start ?? ""}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${field}-season-end`}>{marketEditor.seasonEnd}</Label>
          <Input
            id={`${field}-season-end`}
            name="season_end"
            placeholder="MM-DD"
            maxLength={5}
            defaultValue={schedule?.season_end ?? ""}
          />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${field}-notes`}>{marketEditor.visitorNote}</Label>
          <Textarea id={`${field}-notes`} name="notes" rows={2} maxLength={500} defaultValue={schedule?.notes ?? ""} />
        </div>
        {blocked ? <p role="alert" className="text-sm text-destructive">{blocked}</p> : <PortalNote state={state} />}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" className={actionButton} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
      {schedule ? (
        <form
          action={remove}
          className="flex flex-wrap items-center gap-3"
          onSubmit={(event) => {
            if (blockChange(null) || blockPreview?.(event)) event.preventDefault();
          }}
        >
          <input type="hidden" name="market_id" value={marketId} />
          <input type="hidden" name="schedule_id" value={schedule.id} />
          <Button type="submit" variant="outline" className={actionButton} disabled={removePending}>
            {removePending ? "Removing…" : "Remove hours"}
          </Button>
          <PortalNote state={removeState} />
        </form>
      ) : null}
    </div>
  );
}

function StallRosterForm({
  marketId,
  stall,
  hours,
  openDays,
  onSaved,
}: {
  marketId: string;
  stall: MarketRosterStall;
  hours: PortalHours[];
  openDays: number[];
  onSaved?: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveStall, undefined);
  const [removeState, remove, removePending] = useActionState(removeStall, undefined);
  const blockPreview = usePreviewSubmit();
  usePortalRefresh(state);
  usePortalRefresh(removeState);
  useEffect(() => {
    if (state?.message) onSaved?.(state.message);
  }, [state, onSaved]);
  useEffect(() => {
    if (removeState?.message) onSaved?.(removeState.message);
  }, [removeState, onSaved]);

  return (
    <div className="grid gap-3">
      <form
        action={action}
        className="grid gap-3"
        onSubmit={(event) => {
          blockPreview?.(event);
        }}
      >
        <input type="hidden" name="market_id" value={marketId} />
        <input type="hidden" name="vendor_id" value={stall.vendor_id} />
        <input type="hidden" name="vendor_slug" value={stall.vendor_slug} />
        <div className="grid gap-1.5">
          <Label htmlFor={`${stall.vendor_id}-stall`}>{marketEditor.stallLabel}</Label>
          <Input
            id={`${stall.vendor_id}-stall`}
            name="stall"
            maxLength={80}
            defaultValue={stall.stall ?? ""}
            placeholder="Booth or row"
          />
        </div>
        <DayChoices openDays={openDays} hours={hours} selected={stall.days} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || openDays.length === 0}>
            {pending ? "Saving…" : "Save days"}
          </Button>
          <PortalNote state={state} />
        </div>
      </form>
      <form
        action={remove}
        className="grid gap-2"
        onSubmit={(event) => {
          blockPreview?.(event);
        }}
      >
        <input type="hidden" name="market_id" value={marketId} />
        <input type="hidden" name="vendor_id" value={stall.vendor_id} />
        <p className="text-sm text-muted-foreground">
          {stall.editable
            ? "If nobody has asked to run it and it has no orders, this also removes the public listing. Otherwise it leaves this market and the page stays."
            : "They leave this market. Their listing stays."}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={removePending}>
            {removePending ? "Removing…" : "Remove vendor"}
          </Button>
          <PortalNote state={removeState} />
        </div>
      </form>
    </div>
  );
}

function EditableStall({
  marketId,
  stall,
  onSaved,
}: {
  marketId: string;
  stall: MarketRosterStall;
  onSaved?: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveStallProfile, undefined);
  const blockPreview = usePreviewSubmit();
  const [uploadState, upload, uploadPending] = useActionState(uploadStallLogo, undefined);
  const [clearState, clear, clearPending] = useActionState(clearStallLogo, undefined);
  usePortalRefresh(state);
  usePortalRefresh(uploadState);
  usePortalRefresh(clearState);
  useEffect(() => {
    if (state?.message) onSaved?.(state.message);
  }, [state, onSaved]);
  const id = stall.vendor_id;

  return (
    <div className="grid gap-4 rounded-xl bg-secondary/40 p-4">
      <p className="text-sm text-muted-foreground">
        You can edit this listing until we assign it to a vendor account. The page address stays /vendors/
        {stall.vendor_slug}.
      </p>
      <form
        action={action}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          blockPreview?.(event);
        }}
      >
        <input type="hidden" name="market_id" value={marketId} />
        <input type="hidden" name="vendor_id" value={id} />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${id}-name`}>{marketEditor.name}</Label>
          <Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={stall.vendor_name} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${id}-about`}>{marketEditor.about}</Label>
          <Textarea id={`${id}-about`} name="about" rows={3} maxLength={4000} defaultValue={stall.about ?? ""} />
        </div>
        <TagPicker id={`${id}-stall`} tags={stall.tags} choices={PRODUCT_TAGS} />
        <ContactFields
          id={id}
          phone={stall.phone ?? ""}
          email={stall.email ?? ""}
          website={stall.website ?? ""}
          instagram={stall.instagram ?? ""}
          tiktok={stall.tiktok ?? ""}
          facebook={stall.facebook ?? ""}
        />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save vendor"}
          </Button>
          <PortalNote state={state} />
        </div>
      </form>
      <div className="grid gap-3">
        {stall.logo_url ? <ListingMark src={stall.logo_url} className="h-16 w-24" /> : null}
        <form
          action={upload}
          className="grid gap-3"
          onSubmit={(event) => {
            blockPreview?.(event);
          }}
        >
          <input type="hidden" name="market_id" value={marketId} />
          <input type="hidden" name="vendor_id" value={id} />
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-logo`}>{marketEditor.logo}</Label>
            <Input
              id={`${id}-logo`}
              name="logo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(event) => {
                void shrinkLogoInput(event.currentTarget);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={uploadPending}>
              {uploadPending ? "Saving…" : "Upload logo"}
            </Button>
            <PortalNote state={uploadState} />
          </div>
        </form>
        {stall.logo_url ? (
          <form
            action={clear}
            className="flex flex-wrap items-center gap-3"
            onSubmit={(event) => {
              blockPreview?.(event);
            }}
          >
            <input type="hidden" name="market_id" value={marketId} />
            <input type="hidden" name="vendor_id" value={id} />
            <Button type="submit" variant="outline" disabled={clearPending}>
              {clearPending ? "Removing…" : "Remove logo"}
            </Button>
            <PortalNote state={clearState} />
          </form>
        ) : null}
      </div>
    </div>
  );
}

function AddExistingStall({
  marketId,
  takenIds,
  hours,
  openDays,
  onSaved,
}: {
  marketId: string;
  takenIds: string[];
  hours: PortalHours[];
  openDays: number[];
  onSaved?: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PortalVendorHit[]>([]);
  const [picked, setPicked] = useState<PortalVendorHit | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const blockPreview = usePreviewSubmit();
  const [state, action, pending] = useActionState(async (prev: PortalResult | undefined, formData: FormData) => {
    const result = await saveMarketRoster(formData);
    if (result.message) {
      setPicked(null);
      setQuery("");
      setHits([]);
      setSearchError(null);
      setSearching(false);
    }
    return result;
  }, undefined);
  const takenKey = takenIds.join(",");
  usePortalRefresh(state);
  useEffect(() => {
    if (state?.message) onSaved?.(state.message);
  }, [state, onSaved]);
  const visibleHits = query.trim().length < 2 ? [] : hits;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchPortalVendors(q).then((result) => {
        if (cancelled) return;
        setSearching(false);
        setSearchError(result.error);
        const taken = new Set(takenKey.split(",").filter(Boolean));
        setHits(result.vendors.filter((vendor) => !taken.has(vendor.id)));
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, takenKey]);

  return (
    <div className="grid gap-3 px-4 py-4">
      <SearchField
        id={`${marketId}-vendor-q`}
        size="panel"
        value={query}
        onChange={(next) => {
          setQuery(next);
          setPicked(null);
          setSearching(next.trim().length >= 2);
          if (next.trim().length < 2) setSearchError(null);
        }}
        aria-label={marketEditor.findAStall}
        placeholder={marketEditor.findAStall}
      />
      {query.trim().length < 2 ? <p className="text-sm text-muted-foreground">Type at least two letters.</p> : null}
      {searchError ? <p className="text-sm text-destructive">{searchError}</p> : null}
      {visibleHits.length ? (
        <ul className="grid gap-1">
          {visibleHits.map((vendor) => (
            <li key={vendor.id}>
              <button
                type="button"
                className="w-full rounded-lg px-3 py-2.5 text-left outline-none hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                onClick={() => setPicked(vendor)}
              >
                <span className="block text-base font-medium">{vendor.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim().length >= 2 && !searchError && !searching ? (
        <p className="text-sm text-muted-foreground">No vendors match that name.</p>
      ) : null}
      {picked ? (
        <form
          action={action}
          className="grid gap-3 rounded-xl bg-secondary/50 p-4"
          onSubmit={(event) => {
            blockPreview?.(event);
          }}
        >
          <input type="hidden" name="market_id" value={marketId} />
          <input type="hidden" name="vendor_id" value={picked.id} />
          <input type="hidden" name="vendor_slug" value={picked.slug} />
          <p className="text-base font-medium">{picked.name}</p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${picked.id}-new-stall`}>{marketEditor.stallLabel}</Label>
            <Input id={`${picked.id}-new-stall`} name="stall" maxLength={80} placeholder="Booth or row" />
          </div>
          <DayChoices openDays={openDays} hours={hours} selected={[]} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || openDays.length === 0}>
              {pending ? "Saving…" : "Add vendor"}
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

function NewStall({
  marketId,
  hours,
  openDays,
  onSaved,
}: {
  marketId: string;
  hours: PortalHours[];
  openDays: number[];
  onSaved?: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(addStall, undefined);
  const blockPreview = usePreviewSubmit();
  const [formKey, setFormKey] = useState(0);
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.message) setFormKey((key) => key + 1);
  }
  usePortalRefresh(state);
  useEffect(() => {
    if (state?.message) onSaved?.(state.message);
  }, [state, onSaved]);

  return (
    <div className="grid gap-3 px-4 py-4">
      <p className="text-sm text-muted-foreground">
        It shows on this market with no owner. The person who runs it can create a vendor account, and then only they edit the listing after we assign it.
      </p>
      <form
        key={formKey}
        action={action}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          blockPreview?.(event);
        }}
      >
        <input type="hidden" name="market_id" value={marketId} />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${marketId}-new-name`}>{marketEditor.name}</Label>
          <Input id={`${marketId}-new-name`} name="name" required maxLength={200} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${marketId}-new-about`}>{marketEditor.about}</Label>
          <Textarea id={`${marketId}-new-about`} name="about" rows={3} maxLength={4000} />
        </div>
        <TagPicker id={`${marketId}-new`} tags={[]} choices={PRODUCT_TAGS} />
        <ContactFields id={`${marketId}-new-contact`} phone="" email="" website="" instagram="" tiktok="" facebook="" />
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${marketId}-new-label`}>{marketEditor.stallLabel}</Label>
          <Input id={`${marketId}-new-label`} name="stall" maxLength={80} placeholder="Booth or row" />
        </div>
        <div className="sm:col-span-2">
          <DayChoices openDays={openDays} hours={hours} selected={[]} />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending || openDays.length === 0}>
            {pending ? "Adding…" : "Add vendor"}
          </Button>
          <PortalNote state={state} />
        </div>
      </form>
    </div>
  );
}

type DialogRequest =
  | { kind: "hours"; id: string | null }
  | { kind: "vendor"; id: string }
  | { kind: "add"; mode: "choose" | "lookup" | "create" };

const NAV: { view: DeskView; label: string; icon: ComponentType<MarkProps> }[] = [
  { view: "week", label: "This week", icon: WeekMark },
  { view: "hours", label: "Hours", icon: SignMark },
  { view: "vendors", label: "Vendors", icon: StallMark },
  { view: "find", label: "Find vendors", icon: SearchMark },
  { view: "listing", label: "Listing", icon: AccountMark },
];

function StatusChip({ label, tone }: { label: string; tone: "primary" | "neutral" }) {
  return (
    <span
      className={cn(
        "stall-chip-sm inline-flex items-center px-2 py-0.5 text-sm font-medium",
        tone === "primary" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground",
      )}
    >
      {label}
    </span>
  );
}

function FilterChip({ pressed, children, onClick }: { pressed: boolean; children: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "stall-chip-sm inline-flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        pressed ? "bg-primary text-primary-foreground" : "bg-card text-primary ring-1 ring-border hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function Panel({ title, icon: Icon, action, children }: { title: string; icon?: ComponentType<MarkProps>; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2">
          {Icon ? <Icon size="heading" className="shrink-0 text-primary" /> : null}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function DialogFrame({ title, label, notice, children }: { title: string; label: string; notice: string | null; children: ReactNode }) {
  return (
    <>
      <div className="border-b border-border px-4 py-4 pr-14">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{label}</DialogDescription>
        {notice ? <p role="status" className="mt-3 text-base text-primary">{notice}</p> : null}
      </div>
      {children}
    </>
  );
}

function listingHours(listing: MarketPortalListing): PortalHours[] {
  return listing.schedules.map((row) => ({
    weekday: row.weekday,
    opens_at: row.opens_at,
    closes_at: row.closes_at,
    season_start: row.season_start,
    season_end: row.season_end,
    notes: row.notes,
  }));
}

export function MarketPortalEditor({
  listing,
  basePath,
  now,
  preview = false,
  audience,
  search,
  applyOpen = false,
  importPreview = false,
}: {
  listing: MarketPortalListing;
  /** Where the rail keeps this desk. Defaults to the live market editor. */
  basePath?: string;
  /** Request time, so the week matches on the server and in the browser. */
  now: string;
  /** Review fixture. Forms stay on the page and do not write. */
  preview?: boolean;
  /** Omitted on previews. Null means the totals could not be loaded. */
  audience?: ListingAudienceReport | null;
  /** Omitted when this desk is not showing search totals. Null means they could not be loaded. */
  search?: ProductSearchReport | null;
  /** The public page has an open https apply link. */
  applyOpen?: boolean;
  /** Server flag. The button stays off unless this listing is in the cohort. */
  importPreview?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = parseDeskView(searchParams.get("view"));
  const showAnalytics = search !== undefined;
  const view = requested === "analytics" && !showAnalytics ? "week" : requested;
  const clock = new Date(now);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const skipFocus = useRef(true);
  const hours = listingHours(listing);
  const openDays = openDaysFromSchedules(listing.schedules);
  const attention = deskAttention(listing.status, listing.schedules, listing.stalls, openDays);
  const setup = listing.schedules.length === 0 && listing.stalls.length === 0;
  const setupLeft = setup
    ? [true, true, !(listing.name.trim() && (listing.phone || listing.email))].filter(Boolean).length
    : 0;
  const badge = setup ? setupLeft : attention.length;

  const finish = useCallback((message: string) => {
    setNotice(message);
    setDialog(null);
  }, []);

  const blockPreview = useCallback((event: FormEvent<HTMLFormElement>) => {
    if (!preview) return false;
    event.preventDefault();
    setNotice("This preview does not save.");
    return true;
  }, [preview]);

  useEffect(() => {
    if (skipFocus.current) {
      skipFocus.current = false;
      return;
    }
    document.getElementById("market-portal-heading")?.focus();
  }, [view]);

  const nav = showAnalytics
    ? [
        { view: "week" as const, label: "This week", icon: WeekMark },
        { view: "analytics" as const, label: "Analytics", icon: ChalkTallyMark },
        ...NAV.filter((item) => item.view !== "week"),
      ]
    : NAV;

  function go(next: DeskView) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "week") params.delete("view");
    else params.set("view", next);
    const query = params.toString();
    const path = basePath ?? `/market/${listing.id}`;
    router.replace(query ? `${path}?${query}` : path, { scroll: false });
    setDialog(null);
    setNotice(null);
  }

  function fix(item: DeskAttention) {
    go(item.view);
    if (item.vendorId) setDialog({ kind: "vendor", id: item.vendorId });
    else if (item.id === "hours") setDialog({ kind: "hours", id: null });
  }

  return (
    <PreviewSubmit.Provider value={preview ? blockPreview : null}>
    <div className="mt-4 md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start">
      <aside className="border-b border-border md:sticky md:top-[var(--header-offset)] md:max-h-[calc(100vh-var(--header-offset))] md:self-start md:overflow-y-auto md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-4 py-4 md:pt-6">
          <StallEmblem src={listing.logo_url} name={listing.name} kind="market" setup={listing.tags.includes("outdoor") ? "outdoor" : "indoor"} size="md" />
          <div className="min-w-0">
            <p className="text-base font-medium break-words">{listing.name}</p>
            <p className="text-sm text-muted-foreground">Your market</p>
          </div>
        </div>
        <nav aria-label="Market workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
          {nav.map((item) => {
            const Icon = item.icon;
            const current = view === item.view;
            return (
              <button
                key={item.view}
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
                {item.view === "week" && badge > 0 ? (
                  <span className="stall-chip-sm type-nums ml-1 inline-flex min-w-6 justify-center bg-stamp px-1.5 text-sm text-receipt md:ml-auto">{badge}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </aside>
      <main id="market-portal-main" className="min-w-0 px-4 py-6 sm:px-6">
        {view === "week" ? (
          <WeekScreen listing={listing} now={clock} notice={notice} attention={attention} audience={audience} applyOpen={applyOpen} onFix={fix} onEditHours={(id) => setDialog({ kind: "hours", id })} onAddVendor={() => setDialog({ kind: "add", mode: "choose" })} onHours={() => go("hours")} onVendors={() => go("vendors")} onListing={() => go("listing")} />
        ) : null}
        {view === "analytics" ? (
          <>
            <PageHead title="Analytics" lede="Product searches limited to your market." notice={notice} />
            <MarketSearch listing={listing} report={search} />
          </>
        ) : null}
        {view === "hours" ? (
          <HoursScreen listing={listing} notice={notice} onAdd={() => setDialog({ kind: "hours", id: null })} onEdit={(id) => setDialog({ kind: "hours", id })} />
        ) : null}
        {view === "vendors" ? (
          <VendorsScreen listing={listing} openDays={openDays} notice={notice} importPreview={importPreview} onAdd={() => setDialog({ kind: "add", mode: "choose" })} onEdit={(id) => setDialog({ kind: "vendor", id })} />
        ) : null}
        {view === "find" ? (
          <MarketVendorSearch
            marketId={listing.id}
            marketName={listing.name}
            openDays={openDays}
            preview={preview}
            search={search}
            published={listing.status === "published"}
          />
        ) : null}
        {view === "listing" ? <ListingScreen listing={listing} notice={notice} /> : null}
      </main>
      <MarketDialog listing={listing} hours={hours} openDays={openDays} dialog={dialog} notice={notice} onClose={() => setDialog(null)} onSaved={finish} onMode={(mode) => setDialog({ kind: "add", mode })} />
    </div>
    </PreviewSubmit.Provider>
  );
}

function PageHead({ title, lede, action, notice }: { title: string; lede?: string; action?: ReactNode; notice: string | null }) {
  return (
    <header className="mb-6 border-b border-border pb-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 id="market-portal-heading" tabIndex={-1} className="outline-none">{title}</h1>
          {lede ? <p className="type-lede mt-2 text-muted-foreground">{lede}</p> : null}
        </div>
        {action}
      </div>
      {notice ? <p role="status" className="mt-4 text-base text-primary">{notice}</p> : null}
    </header>
  );
}

function PublicPageLink({ slug }: { slug: string }) {
  return (
    <Link href={`/markets/${slug}`} className={cn(buttonVariants({ variant: "outline" }), actionButton)}>
      Public page
    </Link>
  );
}

function MarketAudience({
  listing,
  report,
  applyOpen,
}: {
  listing: MarketPortalListing;
  report?: ListingAudienceReport | null;
  applyOpen: boolean;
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
        directions: marketOpensDirections({ address: listing.address }),
        apply: applyOpen,
      })}
    />
  );
}

function MarketSearch({
  listing,
  report,
}: {
  listing: MarketPortalListing;
  report?: ProductSearchReport | null;
}) {
  if (report === undefined) return null;
  return (
    <ProductSearchPanel report={report} kind="market" published={listing.status === "published"} />
  );
}

function WeekScreen({
  listing,
  now,
  notice,
  attention,
  onFix,
  onEditHours,
  onAddVendor,
  onHours,
  onVendors,
  onListing,
  audience,
  applyOpen,
}: {
  listing: MarketPortalListing;
  now: Date;
  notice: string | null;
  attention: DeskAttention[];
  onFix: (item: DeskAttention) => void;
  onEditHours: (id: string | null) => void;
  onAddVendor: () => void;
  onHours: () => void;
  onVendors: () => void;
  onListing: () => void;
  audience?: ListingAudienceReport | null;
  applyOpen: boolean;
}) {
  const steps = [
    { title: "Hours", body: "Add the days this market is open.", done: listing.schedules.length > 0, go: onHours },
    { title: "Vendors", body: "Add who stands at this market.", done: listing.stalls.length > 0, go: onVendors },
    { title: "Name and contact", body: "The public name, phone, and email.", done: Boolean(listing.name.trim() && (listing.phone || listing.email)), go: onListing },
  ];
  if (listing.schedules.length === 0 && listing.stalls.length === 0) {
    const done = steps.filter((step) => step.done).length;
    return (
      <>
        <PageHead
          title="This week"
          lede={`Welcome, ${listing.name}.`}
          notice={notice}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip label={listing.status === "published" ? portalCopy.published : portalCopy.draft} tone={listing.status === "published" ? "primary" : "neutral"} />
              <PublicPageLink slug={listing.slug} />
            </div>
          }
        />
        {audience !== undefined ? <div className="mb-4"><MarketAudience listing={listing} report={audience} applyOpen={applyOpen} /></div> : null}
        <section className="border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2>Set up this market</h2>
            <p className="text-base text-muted-foreground">{done} of {steps.length} complete</p>
          </div>
          <ul>
            {steps.map((step, index) => (
              <li key={step.title} className={index > 0 ? "border-t border-border" : undefined}>
                <button type="button" onClick={step.go} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-secondary">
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
    );
  }

  const next = nextMarketSession(listing.schedules, now);
  const coming = next ? listing.stalls.filter((stall) => stall.days.includes(next.point.weekday)) : [];
  const days = weekPoints(now);

  return (
    <>
      <PageHead
        title="This week"
        lede="Your next session, and what shoppers will see."
        notice={notice}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip label={listing.status === "published" ? portalCopy.published : portalCopy.draft} tone={listing.status === "published" ? "primary" : "neutral"} />
            <PublicPageLink slug={listing.slug} />
          </div>
        }
      />
      <div className="grid gap-4">
        {audience !== undefined ? <MarketAudience listing={listing} report={audience} applyOpen={applyOpen} /> : null}
        {next ? (
          <section className="bg-primary px-5 py-5 text-primary-foreground">
            <p className="text-base">Next session</p>
            <h2 className="mt-2">{WEEKDAYS[next.point.weekday]}</h2>
            <p className="mt-1">
              <span>{monthName(next.point.month)} </span>
              <span className="type-nums">{next.point.day}</span>
            </p>
            <ul className="mt-3 grid gap-1">
              {next.sessions.map((session) => (
                <li key={session.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                  <span>{session.notes || "Regular hours"}</span>
                  <span className="type-nums whitespace-nowrap">{formatHours(session.opens_at, session.closes_at)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              <span className="type-nums">{coming.length}</span>
              {coming.length === 1 ? " vendor scheduled" : " vendors scheduled"}
            </p>
            {listing.status === "published" ? null : <p className="mt-3">Shoppers can’t see this yet.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className={cn(actionButton, "text-foreground")}
                onClick={() => (next.sessions.length === 1 ? onEditHours(next.sessions[0].id) : onHours())}
              >
                Edit hours
              </Button>
              <Button type="button" variant="outline" className={cn(actionButton, "text-foreground")} onClick={onAddVendor}>
                Add a vendor
              </Button>
            </div>
          </section>
        ) : (
          <section className="border border-border bg-card px-4 py-5">
            <h2>No session in the next two weeks</h2>
            <p className="mt-2 text-base text-muted-foreground">Add hours shoppers can count on.</p>
            <Button type="button" variant="outline" className={cn(actionButton, "mt-4")} onClick={onHours}>Hours</Button>
          </section>
        )}
        <div className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day) => {
            const rows = sessionsOn(listing.schedules, day);
            return (
              <div key={`${day.month}-${day.day}`} className={cn("min-w-0 bg-card px-3 py-3", day.today && "bg-secondary")}>
                <p className="text-sm text-muted-foreground">{day.today ? "Today" : WEEKDAYS[day.weekday].slice(0, 3)}</p>
                <p className="mt-1">
                  <span className="text-sm text-muted-foreground">{monthName(day.month)} </span>
                  <span className="type-nums">{day.day}</span>
                </p>
                {rows.length ? rows.map((session) => (
                  <div key={session.id} className="mt-2">
                    <p className="type-nums whitespace-nowrap">{formatHours(session.opens_at, session.closes_at)}</p>
                    {session.notes ? <p className="text-sm text-muted-foreground">{session.notes}</p> : null}
                  </div>
                )) : <p className="mt-2 text-sm text-muted-foreground">Closed</p>}
              </div>
            );
          })}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Needs attention" icon={BangMark}>
            {attention.length ? (
              <ul>
                {attention.map((item, index) => (
                  <li key={item.id} className={index > 0 ? "border-t border-border" : undefined}>
                    <button type="button" onClick={() => onFix(item)} className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left hover:bg-secondary">
                      <BangMark size="row" className="shrink-0 text-stamp" />
                      <span className="min-w-0">
                        <span className="block text-base font-medium break-words">{item.title}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">{item.body}</span>
                      </span>
                      <CaretRightMark size="row" className="shrink-0 text-primary" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-4 py-4 text-base">The page is current.</p>}
          </Panel>
          <Panel title={next ? `Coming ${WEEKDAYS[next.point.weekday]}` : "Coming up"} icon={StallMark} action={<button type="button" onClick={onVendors} className="text-base font-medium text-primary underline underline-offset-4">All vendors</button>}>
            {next && coming.length ? (
              <ul className="divide-y divide-border">
                {coming.map((stall) => (
                  <VendorLine key={stall.vendor_id} stall={stall} onEdit={() => onFix({ id: stall.vendor_id, title: stall.vendor_name, body: "", view: "vendors", vendorId: stall.vendor_id })} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-base text-muted-foreground">
                {next ? `No vendors scheduled for ${WEEKDAYS[next.point.weekday]} yet.` : "Add hours to see who is coming."}
              </p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

function VendorLine({ stall, onEdit }: { stall: MarketRosterStall; onEdit: () => void }) {
  return (
    <li>
      <button type="button" onClick={onEdit} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left hover:bg-secondary">
        <span className="min-w-0">
          <span className="block text-base font-medium break-words">{stall.vendor_name}</span>
          <span className="mt-1 block text-sm text-muted-foreground">
            {stall.stall?.trim() ? stall.stall : <span className="text-stamp">No vendor label</span>}
            {stall.days.length ? ` · ${daysLabel(stall.days)}` : ""}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">{ownershipCopy(stall)}</span>
        </span>
        <span className="text-base font-medium text-primary underline underline-offset-4">Edit</span>
      </button>
    </li>
  );
}

function HoursScreen({ listing, notice, onAdd, onEdit }: { listing: MarketPortalListing; notice: string | null; onAdd: () => void; onEdit: (id: string) => void }) {
  const full = listing.schedules.length >= MARKET_SCHEDULE_CAP;
  const regular = sortScheduleRows(listing.schedules.filter((session) => !session.season_start));
  const seasonal = sortScheduleRows(listing.schedules.filter((session) => session.season_start));
  return (
    <>
      <PageHead
        title="Hours"
        lede="The days this market is open, and any season around them."
        notice={notice}
        action={<Button type="button" className={actionButton} disabled={full} onClick={onAdd}>Add hours</Button>}
      />
      <div className="grid gap-4">
        {full ? <p className="text-base text-muted-foreground">The hours list is full.</p> : null}
        {regular.length ? (
          <Panel title="Regular hours">
            <SessionList sessions={regular} onEdit={onEdit} />
          </Panel>
        ) : null}
        {seasonal.length ? (
          <Panel title="Seasonal hours">
            <SessionList sessions={seasonal} onEdit={onEdit} />
          </Panel>
        ) : null}
        {listing.schedules.length ? null : (
          <Panel title="Hours"><p className="px-4 py-6 text-base text-muted-foreground">No hours yet.</p></Panel>
        )}
      </div>
    </>
  );
}

function SessionList({ sessions, onEdit }: { sessions: MarketPortalSchedule[]; onEdit: (id: string) => void }) {
  return (
    <ul className="divide-y divide-border">
      {sessions.map((session) => {
        const season = seasonLabel(session.season_start, session.season_end);
        return (
          <li key={session.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-base font-medium">{WEEKDAYS[session.weekday]}</p>
              {season ? <p className="type-nums mt-1 text-sm text-muted-foreground">{season}</p> : null}
              {session.notes ? <p className="mt-1 text-sm text-muted-foreground">{session.notes}</p> : null}
            </div>
            <div className="flex shrink-0 items-start gap-3">
              <span className="type-nums whitespace-nowrap">{formatHours(session.opens_at, session.closes_at)}</span>
              <button type="button" onClick={() => onEdit(session.id)} className="text-base font-medium text-primary underline underline-offset-4">Edit</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function VendorsScreen({
  listing,
  openDays,
  notice,
  importPreview,
  onAdd,
  onEdit,
}: {
  listing: MarketPortalListing;
  openDays: number[];
  notice: string | null;
  importPreview: boolean;
  onAdd: () => void;
  onEdit: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [day, setDay] = useState<number | "all">("all");
  const [who, setWho] = useState<"all" | "vendor" | "market" | "directory">("all");
  const usedDays = [...new Set([...openDays, ...listing.stalls.flatMap((stall) => stall.days)])].sort((left, right) => left - right);
  const needle = query.trim().toLowerCase();
  const rows = listing.stalls.filter((stall) => {
    if (needle && !stall.vendor_name.toLowerCase().includes(needle)) return false;
    if (day !== "all" && !stall.days.includes(day)) return false;
    if (who === "vendor" && !stall.claimed && !(stall.created_here && !stall.editable)) return false;
    if (who === "market" && !(stall.created_here && stall.editable)) return false;
    if (who === "directory" && (stall.claimed || stall.created_here)) return false;
    return true;
  });
  const full = listing.stalls.length >= MARKET_ROSTER_CAP;
  return (
    <>
      <PageHead
        title="Vendors"
        lede="Who stands at this market, and where shoppers find them."
        notice={notice}
        action={
          <div className="flex flex-wrap items-center gap-3">
            {importPreview ? (
              <ImportButton snapshot={marketSnapshot(listing)} writesEnabled={false} label="Check a vendor list" />
            ) : null}
            <Button type="button" className={actionButton} disabled={full} onClick={onAdd}>Add a vendor</Button>
          </div>
        }
      />
      <div className="grid gap-4">
        {full ? <p className="text-base text-muted-foreground">The vendor list is full.</p> : null}
        {listing.created_count >= MARKET_CREATED_CAP ? <p className="text-base text-muted-foreground">This market cannot add more vendors.</p> : null}
        <div className="grid gap-3">
          <SearchField size="panel" value={query} onChange={setQuery} aria-label="Search vendors" placeholder="Search vendors" />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Day">
            <FilterChip pressed={day === "all"} onClick={() => setDay("all")}>All days</FilterChip>
            {usedDays.map((weekday) => (
              <FilterChip key={weekday} pressed={day === weekday} onClick={() => setDay(weekday)}>{WEEKDAYS[weekday]}</FilterChip>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Who runs the listing">
            <FilterChip pressed={who === "all"} onClick={() => setWho("all")}>All</FilterChip>
            <FilterChip pressed={who === "vendor"} onClick={() => setWho("vendor")}>The vendor</FilterChip>
            <FilterChip pressed={who === "market"} onClick={() => setWho("market")}>This market</FilterChip>
            <FilterChip pressed={who === "directory"} onClick={() => setWho("directory")}>Directory</FilterChip>
          </div>
        </div>
        <section className="min-w-0 border border-border bg-card">
          {rows.length ? (
            <ul className="divide-y divide-border">
              {rows.map((stall) => <VendorLine key={stall.vendor_id} stall={stall} onEdit={() => onEdit(stall.vendor_id)} />)}
            </ul>
          ) : (
            <p className="px-4 py-6 text-base text-muted-foreground">{listing.stalls.length ? "No vendors match." : "No vendors at this market yet."}</p>
          )}
        </section>
      </div>
    </>
  );
}

function ListingScreen({ listing, notice }: { listing: MarketPortalListing; notice: string | null }) {
  const blockPreview = usePreviewSubmit();
  const profileKey = [
    listing.name,
    listing.about ?? "",
    listing.address,
    listing.city,
    listing.province,
    listing.postal_code ?? "",
    listing.phone ?? "",
    listing.email ?? "",
    listing.website ?? "",
    listing.instagram ?? "",
    listing.tiktok ?? "",
    listing.facebook ?? "",
    listing.tags.join(","),
  ].join("\n");
  return (
    <>
      <PageHead
        title="Listing"
        lede="The name, contact, and logo shoppers see."
        notice={notice}
        action={<StatusChip label={listing.status === "published" ? portalCopy.published : portalCopy.draft} tone={listing.status === "published" ? "primary" : "neutral"} />}
      />
      <div className="grid gap-4">
        <Panel title="Profile">
          <div className="px-4 py-4">
            <ListingForm key={profileKey} listing={listing} />
          </div>
        </Panel>
        <Panel title="Logo">
          <div className="px-4 py-4">
            <LogoForm listing={listing} />
          </div>
        </Panel>
        <div className="border border-border bg-card px-4 py-4">
          <MaintenanceOptOutForm
            kind="market"
            listingId={listing.id}
            selected={listing.maintenance_opt_outs}
            heading="Automatic updates"
            beforeSubmit={(event) => {
              blockPreview?.(event);
            }}
          />
        </div>
      </div>
    </>
  );
}

function MarketDialog({
  listing,
  hours,
  openDays,
  dialog,
  notice,
  onClose,
  onSaved,
  onMode,
}: {
  listing: MarketPortalListing;
  hours: PortalHours[];
  openDays: number[];
  dialog: DialogRequest | null;
  notice: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onMode: (mode: "choose" | "lookup" | "create") => void;
}) {
  const schedule = dialog?.kind === "hours" && dialog.id ? listing.schedules.find((row) => row.id === dialog.id) : undefined;
  const stall = dialog?.kind === "vendor" ? listing.stalls.find((row) => row.vendor_id === dialog.id) : undefined;
  const rosterFull = listing.stalls.length >= MARKET_ROSTER_CAP;
  const createdFull = listing.created_count >= MARKET_CREATED_CAP;
  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[min(42rem,calc(100%-2rem))] w-full max-w-[min(32rem,calc(100%-2rem))] gap-0 overflow-y-auto rounded-none bg-card p-0 text-base text-card-foreground ring-1 ring-border sm:max-w-lg">
        {dialog?.kind === "hours" ? (
          <DialogFrame notice={notice} title={dialog.id ? "Edit hours" : "Add hours"} label={dialog.id ? "Edit this session." : "Add a session."}>
            {dialog.id && !schedule ? <p className="px-4 py-4">Those hours aren’t here.</p> : (
              <HoursForm marketId={listing.id} schedule={schedule} schedules={listing.schedules} stalls={listing.stalls} onSaved={onSaved} />
            )}
          </DialogFrame>
        ) : null}
        {dialog?.kind === "vendor" ? (
          <DialogFrame notice={notice} title={stall?.vendor_name ?? "Vendor"} label="Edit this vendor at the market.">
            {stall ? (
              <div className="grid gap-4 px-4 py-4">
                <p className="text-base text-muted-foreground">{ownershipCopy(stall)}</p>
                {stall.editable ? null : <p className="text-sm text-muted-foreground">Days and the vendor label stay editable.</p>}
                <StallRosterForm marketId={listing.id} stall={stall} hours={hours} openDays={openDays} onSaved={onSaved} />
                {stall.editable ? <EditableStall marketId={listing.id} stall={stall} onSaved={onSaved} /> : null}
              </div>
            ) : <p className="px-4 py-4">That vendor isn’t here.</p>}
          </DialogFrame>
        ) : null}
        {dialog?.kind === "add" && dialog.mode === "choose" ? (
          <DialogFrame notice={notice} title="Add a vendor" label="Choose how to add a vendor.">
            <div className="grid gap-3 px-4 py-4">
              <p>Find someone already listed, or add a vendor that is not listed yet.</p>
              {rosterFull ? <p className="text-base text-muted-foreground">The vendor list is full.</p> : (
                <>
                  <Button type="button" className={cn(actionButton, "w-fit")} onClick={() => onMode("lookup")}>{marketEditor.addListed}</Button>
                  {createdFull ? <p className="text-sm text-muted-foreground">This market cannot add more vendors.</p> : (
                    <Button type="button" variant="outline" className={cn(actionButton, "w-fit")} onClick={() => onMode("create")}>{marketEditor.addUnlisted}</Button>
                  )}
                </>
              )}
            </div>
          </DialogFrame>
        ) : null}
        {dialog?.kind === "add" && dialog.mode === "lookup" ? (
          <DialogFrame notice={notice} title={marketEditor.addListed} label="Search the directory.">
            <AddExistingStall marketId={listing.id} takenIds={listing.stalls.map((row) => row.vendor_id)} hours={hours} openDays={openDays} onSaved={onSaved} />
          </DialogFrame>
        ) : null}
        {dialog?.kind === "add" && dialog.mode === "create" ? (
          <DialogFrame notice={notice} title={marketEditor.addUnlisted} label="Create a vendor and add attendance.">
            <NewStall marketId={listing.id} hours={hours} openDays={openDays} onSaved={onSaved} />
          </DialogFrame>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
