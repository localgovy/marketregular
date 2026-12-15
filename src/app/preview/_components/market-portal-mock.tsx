"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ChangeEvent, type ComponentType, type FormEvent, type ReactNode } from "react";
import {
  AccountMark,
  BangMark,
  CaretRightMark,
  SignMark,
  StallMark,
  WeekMark,
  type MarkProps,
} from "@/components/marks";
import { StallEmblem } from "@/components/stall-emblem";
import { SearchField } from "@/components/search-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { siteCopy } from "@/content/site-copy";
import {
  AMENITY_TAGS,
  PRODUCT_TAGS,
  RECORD_TAGS,
  SITE_NAME,
  WEEKDAYS,
} from "@/lib/constants";
import { optOutsForUpkeep, sectionsFor, upkeepFromOptOuts } from "@/lib/maintenance-sections";
import { MARKET_SCHEDULE_CAP, portalHours, portalSeason, rosterRemovalMessage } from "@/lib/market-portal";
import { tagLabel } from "@/lib/tag-label";
import { cn } from "@/lib/utils";
import { PORTAL_TAG_CAP, normalizePortalTag, portalListingHref, portalSocialHref } from "@/lib/vendor-portal";
import {
  DIRECTORY,
  PUBLIC_PREVIEW,
  attentionItems,
  createFixture,
  daysLabel,
  defaultView,
  hoursLabel,
  isEntryScene,
  monthName,
  nextSession,
  openWeekdays,
  ownershipCopy,
  parseView,
  removalCode,
  sameSession,
  scheduledVendors,
  seasonLabel,
  sessionsOn,
  weekPoints,
  type Attention,
  type DeskState,
  type Scene,
  type Session,
  type Upkeep,
  type Vendor,
  type View,
} from "@/app/preview/_lib/market-portal-mock-data";

type DirectoryVendor = (typeof DIRECTORY)[number];

type DialogRequest =
  | { kind: "hours"; id: string | null }
  | { kind: "add" }
  | { kind: "lookup" }
  | { kind: "create" }
  | { kind: "vendor"; id: string }
  | { kind: "remove"; id: string };

type Notice = { tone: "ok" | "alert"; text: string };

type PortalContext = {
  scene: Scene;
  view: View;
  state: DeskState;
  notice: Notice | null;
  open: (dialog: DialogRequest) => void;
  close: () => void;
  commit: (update: (current: DeskState) => DeskState) => void;
  go: (view: View) => void;
  goScene: (scene: Scene) => void;
  notify: (notice: Notice | null) => void;
  fix: (item: Attention) => void;
};

const portalCopy = siteCopy["/market"];
const marketEditor = siteCopy["/market/[id]"];
const loginCopy = siteCopy["/login"];
const actionButton = "h-11 px-4";
const MARKET_TAGS = [...PRODUCT_TAGS, ...AMENITY_TAGS, ...RECORD_TAGS];
const selectClass = "h-8 w-full rounded-none border border-input bg-transparent px-2.5 text-base md:text-sm";

const Portal = createContext<PortalContext | null>(null);

function usePortal() {
  const value = useContext(Portal);
  if (!value) throw new Error("Market desk preview is missing its provider.");
  return value;
}

function newId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function StatusChip({ label, tone }: { label: string; tone: "stamp" | "primary" | "neutral" }) {
  return (
    <span
      className={cn(
        "stall-chip-sm inline-flex items-center px-2 py-0.5 text-sm font-medium",
        tone === "stamp" && "bg-stamp text-receipt",
        tone === "primary" && "bg-primary text-primary-foreground",
        tone === "neutral" && "bg-secondary text-foreground",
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

function NoticeLine() {
  const { notice } = usePortal();
  if (!notice) return null;
  return (
    <p role={notice.tone === "alert" ? "alert" : "status"} className={cn("mt-4 text-base", notice.tone === "alert" ? "text-destructive" : "text-primary")}>
      {notice.text}
    </p>
  );
}

function PageHead({ title, lede, action }: { title: string; lede?: string; action?: ReactNode }) {
  return (
    <header className="mb-6 border-b border-border pb-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 id="market-portal-heading" tabIndex={-1} className="outline-none">
            {title}
          </h1>
          {lede ? <p className="type-lede mt-2 text-muted-foreground">{lede}</p> : null}
        </div>
        {action}
      </div>
      <NoticeLine />
    </header>
  );
}

function Panel({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: ComponentType<MarkProps>;
  action?: ReactNode;
  children: ReactNode;
}) {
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

function TextAction({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-base font-medium text-primary underline underline-offset-4">
      {children}
    </button>
  );
}

function PublicPageLink() {
  return (
    <Link href={PUBLIC_PREVIEW} className={cn(buttonVariants({ variant: "outline" }), actionButton)}>
      Public page
    </Link>
  );
}

function MarketPlate({ name, logoUrl, tone = "paper" }: { name: string; logoUrl: string | null; tone?: "paper" | "chalk" }) {
  if (logoUrl?.startsWith("blob:")) {
    return (
      // File-picker previews are blob URLs. next/image does not load them.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt="" className="size-11 object-cover ring-1 ring-border" />
    );
  }
  return <StallEmblem src={logoUrl} name={name} kind="market" setup="indoor" size="md" tone={tone} />;
}

function setupSteps(state: DeskState) {
  return [
    { title: "Hours", body: "Add the days this market is open.", done: state.sessions.length > 0, view: "hours" as const },
    { title: "Vendors", body: "Add who stands at this market.", done: state.vendors.length > 0, view: "vendors" as const },
    {
      title: "Name and contact",
      body: "The public name, phone, and email.",
      done: Boolean(state.name.trim() && (state.phone.trim() || state.email.trim())),
      view: "listing" as const,
    },
  ];
}

function isSetup(state: DeskState) {
  return state.sessions.length === 0 && state.vendors.length === 0;
}

function badgeCount(state: DeskState) {
  if (isSetup(state)) return setupSteps(state).filter((step) => !step.done).length;
  return attentionItems(state).length;
}

const NAV: { view: View; label: string; icon: ComponentType<MarkProps> }[] = [
  { view: "week", label: "This week", icon: WeekMark },
  { view: "hours", label: "Hours", icon: SignMark },
  { view: "vendors", label: "Vendors", icon: StallMark },
  { view: "listing", label: "Listing", icon: AccountMark },
];

function Rail() {
  const { state, view, go } = usePortal();
  const count = badgeCount(state);
  return (
    <aside className="border-b border-border md:sticky md:top-[var(--header-offset)] md:max-h-[calc(100vh-var(--header-offset))] md:self-start md:overflow-y-auto md:border-r md:border-b-0">
      <div className="flex items-center gap-3 px-4 py-4 md:pt-6">
        <MarketPlate name={state.name} logoUrl={state.logoUrl} />
        <div className="min-w-0">
          <p className="text-base font-medium break-words">{state.name}</p>
          <p className="text-sm text-muted-foreground">Your market</p>
        </div>
      </div>
      <nav aria-label="Market workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
        {NAV.map((item) => {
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
              {item.view === "week" && count > 0 ? (
                <span className="stall-chip-sm type-nums ml-1 inline-flex min-w-6 justify-center bg-stamp px-1.5 text-sm text-receipt md:ml-auto">
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

function WeekScreen() {
  const { state, go, open } = usePortal();
  const steps = setupSteps(state);
  const done = steps.filter((step) => step.done).length;
  if (isSetup(state)) {
    return (
      <>
        <PageHead
          title="This week"
          lede={`Welcome, ${state.name}.`}
          action={<PublicPageLink />}
        />
        <section className="border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2>Set up this market</h2>
            <p className="text-base text-muted-foreground">
              {done} of {steps.length} complete
            </p>
          </div>
          <ul>
            {steps.map((step, index) => (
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
    );
  }

  const next = nextSession(state.sessions);
  const coming = next ? scheduledVendors(state.vendors, next.point.weekday) : [];
  const attention = attentionItems(state);
  const days = weekPoints();

  function editNext() {
    if (!next) {
      go("hours");
      return;
    }
    if (next.sessions.length === 1) open({ kind: "hours", id: next.sessions[0].id });
    else go("hours");
  }

  return (
    <>
      <PageHead
        title="This week"
        lede="Your next session, and what shoppers will see."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip label={state.published ? "Published" : "Draft"} tone={state.published ? "primary" : "neutral"} />
            <PublicPageLink />
          </div>
        }
      />
      <div className="grid gap-4">
        {next ? (
          <section className="bg-primary px-5 py-5 text-primary-foreground">
            <p className="text-base">Next session</p>
            <h2 className="mt-2">{WEEKDAYS[next.point.weekday]}</h2>
            <p className="mt-1">
              <span className="text-base">{monthName(next.point.month)} </span>
              <span className="type-nums">{next.point.day}</span>
            </p>
            <ul className="mt-3 grid gap-1">
              {next.sessions.map((session) => (
                <li key={session.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                  <span>{session.note || "Regular hours"}</span>
                  <span className="type-nums whitespace-nowrap">{hoursLabel(session.opens, session.closes)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              <span className="type-nums">{coming.length}</span>
              {coming.length === 1 ? " vendor scheduled" : " vendors scheduled"}
            </p>
            {state.published ? null : <p className="mt-3">Shoppers can’t see this yet.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" className={cn(actionButton, "text-foreground")} onClick={editNext}>
                Edit hours
              </Button>
              <Button type="button" variant="outline" className={cn(actionButton, "text-foreground")} onClick={() => open({ kind: "add" })}>
                Add a vendor
              </Button>
            </div>
          </section>
        ) : (
          <section className="border border-border bg-card px-4 py-5">
            <h2>No session in the next two weeks</h2>
            <p className="mt-2 text-base text-muted-foreground">Add hours shoppers can count on.</p>
            <Button type="button" variant="outline" className={cn(actionButton, "mt-4")} onClick={() => go("hours")}>
              Hours
            </Button>
          </section>
        )}

        <div className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day) => {
            const rows = sessionsOn(state.sessions, day);
            return (
              <div key={`${day.month}-${day.day}`} className={cn("min-w-0 bg-card px-3 py-3", day.today && "bg-secondary")}>
                <p className="text-sm text-muted-foreground">{day.today ? "Today" : WEEKDAYS[day.weekday].slice(0, 3)}</p>
                <p className="mt-1">
                  <span className="text-sm text-muted-foreground">{monthName(day.month)} </span>
                  <span className="type-nums">{day.day}</span>
                </p>
                {rows.length ? (
                  rows.map((session) => (
                    <div key={session.id} className="mt-2">
                      <p className="type-nums whitespace-nowrap">{hoursLabel(session.opens, session.closes)}</p>
                      {session.note ? <p className="text-sm text-muted-foreground">{session.note}</p> : null}
                    </div>
                  ))
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">Closed</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Needs attention" icon={BangMark}>
            {attention.length ? (
              <ul>
                {attention.map((item, index) => (
                  <AttentionRow key={item.id} item={item} divided={index > 0} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-base">The page is current.</p>
            )}
          </Panel>
          <Panel
            title={next ? `Coming ${WEEKDAYS[next.point.weekday]}` : "Coming up"}
            icon={StallMark}
            action={next ? <TextAction onClick={() => go("vendors")}>All vendors</TextAction> : undefined}
          >
            {next && coming.length ? (
              <ul className="divide-y divide-border">
                {coming.map((item) => (
                  <VendorLine key={item.id} vendor={item} />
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

function AttentionRow({ item, divided }: { item: Attention; divided: boolean }) {
  const { fix } = usePortal();
  return (
    <li className={divided ? "border-t border-border" : undefined}>
      <button
        type="button"
        onClick={() => fix(item)}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left hover:bg-secondary"
      >
        <BangMark size="row" className="shrink-0 text-stamp" />
        <span className="min-w-0">
          <span className="block text-base font-medium break-words">{item.title}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{item.body}</span>
        </span>
        <CaretRightMark size="row" className="shrink-0 text-primary" />
      </button>
    </li>
  );
}

function VendorLine({ vendor }: { vendor: Vendor }) {
  const { open } = usePortal();
  return (
    <li>
      <button
        type="button"
        onClick={() => open({ kind: "vendor", id: vendor.id })}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left hover:bg-secondary"
      >
        <span className="min-w-0">
          <span className="block text-base font-medium break-words">{vendor.name}</span>
          <span className="mt-1 block text-sm text-muted-foreground">
            {vendor.stall.trim() ? vendor.stall : <span className="text-stamp">No vendor label</span>}
            {" · "}
            {daysLabel(vendor.days)}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">{ownershipCopy(vendor.ownership)}</span>
        </span>
        <span className="text-base font-medium text-primary underline underline-offset-4">Edit</span>
      </button>
    </li>
  );
}

function HoursScreen() {
  const { state, open } = usePortal();
  const full = state.sessions.length >= MARKET_SCHEDULE_CAP;
  const regular = state.sessions.filter((session) => !session.seasonStart).sort(sortSessions);
  const seasonal = state.sessions.filter((session) => session.seasonStart).sort(sortSessions);
  return (
    <>
      <PageHead
        title="Hours"
        lede="The days this market is open, and any season around them."
        action={
          <Button type="button" className={actionButton} disabled={full} onClick={() => open({ kind: "hours", id: null })}>
            Add hours
          </Button>
        }
      />
      <div className="grid gap-4">
        {full ? <p className="text-base text-muted-foreground">The hours list is full.</p> : null}
        {regular.length ? (
          <Panel title="Regular hours">
            <SessionList sessions={regular} />
          </Panel>
        ) : null}
        {seasonal.length ? (
          <Panel title="Seasonal hours">
            <SessionList sessions={seasonal} />
          </Panel>
        ) : null}
        {state.sessions.length ? null : (
          <Panel title="Hours">
            <p className="px-4 py-6 text-base text-muted-foreground">No hours yet.</p>
          </Panel>
        )}
      </div>
    </>
  );
}

function sortSessions(left: Session, right: Session) {
  return left.weekday - right.weekday || left.opens.localeCompare(right.opens);
}

function SessionList({ sessions }: { sessions: Session[] }) {
  const { open } = usePortal();
  return (
    <ul className="divide-y divide-border">
      {sessions.map((session) => {
        const season = seasonLabel(session.seasonStart, session.seasonEnd);
        return (
          <li key={session.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-base font-medium">{WEEKDAYS[session.weekday]}</p>
              {season ? <p className="type-nums mt-1 text-sm text-muted-foreground">{season}</p> : null}
              {session.note ? <p className="mt-1 text-sm text-muted-foreground">{session.note}</p> : null}
            </div>
            <div className="flex shrink-0 items-start gap-3">
              <span className="type-nums whitespace-nowrap">{hoursLabel(session.opens, session.closes)}</span>
              <button
                type="button"
                onClick={() => open({ kind: "hours", id: session.id })}
                className="text-base font-medium text-primary underline underline-offset-4"
              >
                Edit
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function VendorsScreen() {
  const { state, open } = usePortal();
  const [query, setQuery] = useState("");
  const [day, setDay] = useState<number | "all">("all");
  const [who, setWho] = useState<"all" | "vendor" | "market" | "directory">("all");
  const usedDays = [...new Set([...openWeekdays(state.sessions), ...state.vendors.flatMap((item) => item.days)])].sort(
    (left, right) => left - right,
  );
  const needle = query.trim().toLowerCase();
  const rows = state.vendors.filter((item) => {
    if (needle && !item.name.toLowerCase().includes(needle)) return false;
    if (day !== "all" && !item.days.includes(day)) return false;
    if (who === "vendor" && item.ownership !== "claimed" && item.ownership !== "pending") return false;
    if (who === "market" && item.ownership !== "created") return false;
    if (who === "directory" && item.ownership !== "directory") return false;
    return true;
  });

  return (
    <>
      <PageHead
        title="Vendors"
        lede="Who stands at this market, and where shoppers find them."
        action={
          <Button type="button" className={actionButton} onClick={() => open({ kind: "add" })}>
            Add a vendor
          </Button>
        }
      />
      <div className="grid gap-4">
        <div className="grid gap-3">
          <SearchField size="panel" value={query} onChange={setQuery} aria-label="Search vendors" placeholder="Search vendors" />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Day">
            <FilterChip pressed={day === "all"} onClick={() => setDay("all")}>All days</FilterChip>
            {usedDays.map((weekday) => (
              <FilterChip key={weekday} pressed={day === weekday} onClick={() => setDay(weekday)}>
                {WEEKDAYS[weekday]}
              </FilterChip>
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
              {rows.map((item) => (
                <VendorLine key={item.id} vendor={item} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-base text-muted-foreground">
              {state.vendors.length ? "No vendors match." : "No vendors at this market yet."}
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function ListingScreen() {
  const { state } = usePortal();
  return (
    <>
      <PageHead
        title="Listing"
        lede="The name, contact, and logo shoppers see."
        action={<StatusChip label={state.published ? "Published" : "Draft"} tone={state.published ? "primary" : "neutral"} />}
      />
      <div className="grid gap-4">
        <ProfilePanel />
        <LogoPanel />
        <UpkeepPanel />
      </div>
    </>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function phoneOk(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 40) return false;
  if (!/\d/.test(trimmed)) return false;
  return /^[0-9+().\s.-]+$/.test(trimmed);
}

function emailOk(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return trimmed.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function ProfilePanel() {
  const { state, commit, notify } = usePortal();
  const [error, setError] = useState<string | null>(null);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const about = String(data.get("about") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    const website = portalListingHref(String(data.get("website") ?? ""));
    const instagram = portalSocialHref("instagram", String(data.get("instagram") ?? ""));
    const tiktok = portalSocialHref("tiktok", String(data.get("tiktok") ?? ""));
    const facebook = portalSocialHref("facebook", String(data.get("facebook") ?? ""));
    if (!name || name.length > 200) {
      setError("Add a name.");
      return;
    }
    if (about.length > 4000) {
      setError("Keep the about shorter.");
      return;
    }
    if (!phoneOk(phone)) {
      setError("That phone number is not allowed.");
      return;
    }
    if (!emailOk(email)) {
      setError("That email is not allowed.");
      return;
    }
    if (website === "bad" || instagram === "bad" || tiktok === "bad" || facebook === "bad") {
      setError("Use a handle or a full web address.");
      return;
    }
    const tags = data.getAll("tags").map(String);
    commit((current) => ({
      ...current,
      name,
      about,
      phone,
      email,
      website: website ?? "",
      instagram: instagram ?? "",
      tiktok: tiktok ?? "",
      facebook: facebook ?? "",
      tags,
    }));
    setError(null);
    notify({ tone: "ok", text: "Saved." });
  }

  return (
    <Panel title="Profile">
      <form onSubmit={save} className="grid gap-4 px-4 py-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id="listing-name" label={marketEditor.name}>
            <Input id="listing-name" name="name" required maxLength={200} defaultValue={state.name} />
          </Field>
          <p className="mt-1.5 text-sm text-muted-foreground">{`The page address stays /markets/${state.slug}.`}</p>
        </div>
        <div className="sm:col-span-2">
          <Field id="listing-about" label={marketEditor.about}>
            <Textarea id="listing-about" name="about" rows={5} maxLength={4000} defaultValue={state.about} />
          </Field>
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <p className="text-sm font-medium">Address</p>
          <p className="text-base">
            {[state.address, state.city, state.province, state.postal].filter(Boolean).join(", ")}
          </p>
          <p className="text-sm text-muted-foreground">A move is set in admin, with the map pin.</p>
        </div>
        <div className="sm:col-span-2">
          <TagPicker id="listing" tags={state.tags} choices={MARKET_TAGS} />
        </div>
        <Field id="listing-phone" label={marketEditor.phone}>
          <Input id="listing-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={state.phone} />
        </Field>
        <Field id="listing-email" label={marketEditor.email}>
          <Input id="listing-email" name="email" type="email" autoComplete="email" maxLength={120} defaultValue={state.email} />
        </Field>
        <p className="text-sm text-muted-foreground sm:col-span-2">Phone shows on the public page. An email shows there after you save one.</p>
        <Field id="listing-website" label={marketEditor.website}>
          <Input id="listing-website" name="website" defaultValue={state.website} maxLength={2048} />
        </Field>
        <Field id="listing-instagram" label={marketEditor.instagram}>
          <Input id="listing-instagram" name="instagram" defaultValue={state.instagram} maxLength={2048} />
        </Field>
        <Field id="listing-tiktok" label={marketEditor.tiktok}>
          <Input id="listing-tiktok" name="tiktok" defaultValue={state.tiktok} maxLength={2048} />
        </Field>
        <Field id="listing-facebook" label={marketEditor.facebook}>
          <Input id="listing-facebook" name="facebook" defaultValue={state.facebook} maxLength={2048} />
        </Field>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" className={actionButton}>Save</Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
      </form>
    </Panel>
  );
}

function TagPicker({ id, tags, choices }: { id: string; tags: string[]; choices: readonly string[] }) {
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
    <div className="grid gap-3">
      <p className="text-sm font-medium" id={`${id}-tags`}>Tags</p>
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
        <Button type="button" variant="outline" className={actionButton} onClick={addExtra}>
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

function LogoPanel() {
  const { state, commit, notify } = usePortal();
  const [logoError, setLogoError] = useState<string | null>(null);

  function onLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const ok = file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp";
    if (!ok || file.size >= 5 * 1024 * 1024) {
      setLogoError("Use a JPEG, PNG, or WebP under 5 MB.");
      return;
    }
    setLogoError(null);
    commit((current) => ({ ...current, logoUrl: URL.createObjectURL(file) }));
    notify({ tone: "ok", text: "Saved." });
  }

  return (
    <Panel title="Logo">
      <div className="flex flex-wrap items-center gap-4 px-4 py-4">
        {state.logoUrl?.startsWith("blob:") ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={state.logoUrl} alt="" className="h-16 w-24 object-cover ring-1 ring-border" />
        ) : (
          <StallEmblem src={state.logoUrl} name={state.name} kind="market" setup="indoor" size="lg" />
        )}
        <div className="grid gap-2">
          <Label htmlFor="market-logo">Upload a logo</Label>
          <Input id="market-logo" type="file" accept="image/jpeg,image/png,image/webp" onChange={onLogo} />
          <p className="text-sm text-muted-foreground">JPEG, PNG, or WebP, under 5 MB.</p>
          {state.logoUrl ? (
            <Button
              type="button"
              variant="outline"
              className={cn(actionButton, "w-fit")}
              onClick={() => {
                commit((current) => ({ ...current, logoUrl: null }));
                notify({ tone: "ok", text: "Removed." });
              }}
            >
              Remove logo
            </Button>
          ) : null}
          {logoError ? <p role="alert" className="text-sm text-destructive">{logoError}</p> : null}
        </div>
      </div>
    </Panel>
  );
}

function UpkeepPanel() {
  const { state, commit, notify } = usePortal();
  const [choice, setChoice] = useState<Upkeep>(state.upkeep);
  const sections = sectionsFor("market");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const picked = data.getAll("maintenance_opt_outs").map(String);
    const nextSections = optOutsForUpkeep("market", choice, picked);
    const nextUpkeep = upkeepFromOptOuts("market", nextSections);
    setChoice(nextUpkeep);
    commit((current) => ({ ...current, upkeep: nextUpkeep, sections: [...nextSections] }));
    notify({ tone: "ok", text: "Saved." });
  }

  return (
    <Panel title="Who updates this page">
      <form onSubmit={save} className="grid gap-3 px-4 py-4">
        <p className="text-base text-muted-foreground">
          You can leave this page with our team at {SITE_NAME}, keep it up to date yourself, or pick the sections you keep. {SITE_NAME} still updates the ones you leave open.
        </p>
        <fieldset className="grid gap-3">
          <legend className="sr-only">Who updates this page</legend>
          <label className="flex items-baseline gap-2 text-base">
            <input type="radio" name="upkeep" value="marketregular" checked={choice === "marketregular"} onChange={() => setChoice("marketregular")} className="accent-primary" />
            <span>{SITE_NAME} keeps this current</span>
          </label>
          <label className="flex items-baseline gap-2 text-base">
            <input type="radio" name="upkeep" value="manual" checked={choice === "manual"} onChange={() => setChoice("manual")} className="accent-primary" />
            <span>I update this myself</span>
          </label>
          <label className="flex items-baseline gap-2 text-base">
            <input type="radio" name="upkeep" value="sections" checked={choice === "sections"} onChange={() => setChoice("sections")} className="accent-primary" />
            <span>I pick the sections</span>
          </label>
          {choice === "sections" ? (
            <div className="grid gap-2 pl-6">
              {sections.map((section) => (
                <label key={section.key} className="flex items-baseline gap-2 text-base">
                  <input
                    type="checkbox"
                    name="maintenance_opt_outs"
                    value={section.key}
                    defaultChecked={state.sections.includes(section.key)}
                    className="accent-primary"
                  />
                  <span>{section.label}</span>
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
        <Button type="submit" className={cn(actionButton, "w-fit")}>Save</Button>
      </form>
    </Panel>
  );
}

function AccountNav() {
  return (
    <nav aria-label="Account and portals" className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
      <Link href="/account#portals" className="underline underline-offset-4">Account</Link>
      <Link href="/vendor" className="underline underline-offset-4">Vendor portal</Link>
    </nav>
  );
}

function HowItWorks() {
  const steps = [portalCopy.stepAccount, portalCopy.stepWait, portalCopy.stepEdit];
  return (
    <section className="mt-10 border-t border-border pt-8">
      <h2>{portalCopy.how}</h2>
      <ol className="mt-4 grid gap-3">
        {steps.map((step, index) => (
          <li key={step} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-base">
            <span className="type-nums text-muted-foreground">{index + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SignedOutScreen() {
  const { goScene } = usePortal();
  const [error, setError] = useState<string | null>(null);

  function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirm") ?? "");
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Those passwords do not match.");
      return;
    }
    goScene("awaiting");
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <h1>{portalCopy.h1}</h1>
      <p className="type-lede mt-2 text-muted-foreground">
        <a href="#sign-in" className="font-medium underline underline-offset-4">Already have an account?</a>{" "}
        Sign in with it to request access or manage a listing.
      </p>
      <div className="mt-8 grid items-start gap-10 md:grid-cols-2">
        <section>
          <h2>{portalCopy.createAccount}</h2>
          <form onSubmit={createAccount} className="mt-4 grid gap-3">
            <Field id="signup-name" label="Your name">
              <Input id="signup-name" name="display_name" required minLength={2} maxLength={60} autoComplete="name" />
            </Field>
            <Field id="signup-email" label={loginCopy.email}>
              <Input id="signup-email" name="email" type="email" required maxLength={120} autoComplete="email" />
            </Field>
            <p className="-mt-1.5 text-sm text-muted-foreground">The email you use for the organization. A Gmail address is fine.</p>
            <Field id="signup-org" label="Organization">
              <Input id="signup-org" name="organization_name" required maxLength={120} autoComplete="organization" />
            </Field>
            <Field id="signup-password" label={loginCopy.password}>
              <Input id="signup-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
            <Field id="signup-confirm" label="Confirm password">
              <Input id="signup-confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className={cn(actionButton, "w-fit")}>Create account</Button>
          </form>
        </section>
        <section>
          <h2 id="sign-in">{portalCopy.signIn}</h2>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              goScene("listings");
            }}
          >
            <Field id="signin-email" label={loginCopy.email}>
              <Input id="signin-email" name="email" type="email" required autoComplete="email" />
            </Field>
            <Field id="signin-password" label={loginCopy.password}>
              <Input id="signin-password" name="password" type="password" required minLength={8} autoComplete="current-password" />
            </Field>
            <Button type="submit" className={cn(actionButton, "w-fit")}>{loginCopy.submit}</Button>
            <Button type="button" variant="outline" className={cn(actionButton, "w-fit")} onClick={() => goScene("listings")}>
              Continue with Google
            </Button>
          </form>
        </section>
      </div>
      <HowItWorks />
    </div>
  );
}

function ListingsScreen() {
  const { goScene } = usePortal();
  const rows = [
    { name: "St. Lawrence Market", status: portalCopy.published, scene: "week" as const },
    { name: "St. Lawrence Farmers’ Market", status: portalCopy.draft, scene: "draft" as const },
  ];
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>{portalCopy.h1}</h1>
      <AccountNav />
      <p className="type-lede mt-2 mb-8 text-muted-foreground">{portalCopy.ledeHasListings}</p>
      <ul className="divide-y divide-border border border-border bg-card">
        {rows.map((row) => (
          <li key={row.name}>
            <button
              type="button"
              onClick={() => goScene(row.scene)}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-3 py-3 text-left hover:bg-secondary"
            >
              <span className="min-w-0 text-base font-medium">{row.name}</span>
              <span className="text-sm text-muted-foreground">{row.status}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AwaitingScreen() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>{portalCopy.h1}</h1>
      <AccountNav />
      <section className="mt-8 grid gap-3">
        <h2>Awaiting review</h2>
        <p className="text-base text-muted-foreground">
          We received the request for St. Lawrence Farmers’ Market. When it’s approved, the listing will appear here. Then you can edit the hours and the vendor list.
        </p>
      </section>
    </div>
  );
}

function RejectedScreen() {
  const { goScene } = usePortal();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>{portalCopy.h1}</h1>
      <AccountNav />
      <section className="mt-8 grid gap-3">
        <h2>Request turned down</h2>
        <p className="text-base text-muted-foreground">You can send another request below.</p>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            goScene("awaiting");
          }}
        >
          <p className="text-base">
            The request is to edit <span className="font-medium">St. Lawrence Farmers’ Market</span>.
          </p>
          <Button type="submit" className={cn(actionButton, "w-fit")}>Request access</Button>
        </form>
      </section>
    </div>
  );
}

function AccessScreen() {
  const { goScene } = usePortal();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>{portalCopy.h1}</h1>
      <AccountNav />
      <p role="status" className="mt-4 text-base">This account can’t edit that listing. Check your listings and requests below.</p>
      <Button type="button" className={cn(actionButton, "mt-4")} onClick={() => goScene("listings")}>
        Your markets
      </Button>
    </div>
  );
}

function DialogFrame({ title, label, children }: { title: string; label: string; children: ReactNode }) {
  return (
    <>
      <div className="border-b border-border px-4 py-4 pr-14">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{label}</DialogDescription>
      </div>
      {children}
    </>
  );
}

function DayChoices({ selected }: { selected: number[] }) {
  const { state } = usePortal();
  const open = openWeekdays(state.sessions);
  const closed = selected.filter((day) => !open.includes(day));
  if (!open.length) {
    return <p className="text-sm text-muted-foreground">Add hours before choosing days.</p>;
  }
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">Days at this market</legend>
      {open.map((day) => {
        const hours = state.sessions
          .filter((session) => session.weekday === day)
          .map((session) => hoursLabel(session.opens, session.closes))
          .join(", ");
        return (
          <label key={day} className="flex items-baseline gap-2 text-sm">
            <input type="checkbox" name="days" value={day} defaultChecked={selected.includes(day)} className="accent-primary" />
            <span>{WEEKDAYS[day]}</span>
            {hours ? <span className="type-nums text-muted-foreground">{hours}</span> : null}
          </label>
        );
      })}
      {closed.length ? (
        <p className="text-sm text-muted-foreground">
          Those days have no hours and will be left off when you save: {closed.map((day) => WEEKDAYS[day]).join(", ")}.
        </p>
      ) : null}
    </fieldset>
  );
}

function HoursDialog({ id }: { id: string | null }) {
  const { state, commit, close, notify } = usePortal();
  const session = id ? state.sessions.find((item) => item.id === id) : null;
  const [error, setError] = useState<string | null>(null);
  if (id && !session) {
    return (
      <DialogFrame title="Hours" label="That session isn’t here.">
        <p className="px-4 py-4">That session isn’t here.</p>
      </DialogFrame>
    );
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const weekday = Number(data.get("weekday"));
    const clock = portalHours(String(data.get("opens") ?? ""), String(data.get("closes") ?? ""));
    if (clock === "bad") {
      setError("Opening time has to be before closing time.");
      return;
    }
    const season = portalSeason(String(data.get("season_start") ?? ""), String(data.get("season_end") ?? ""));
    if (season === "bad") {
      setError("Season start and season end both need a real month and day.");
      return;
    }
    const note = String(data.get("note") ?? "").trim().slice(0, 500);
    const next = {
      weekday,
      opens: clock.opens,
      closes: clock.closes,
      seasonStart: season.start,
      seasonEnd: season.end,
    };
    if (state.sessions.some((item) => item.id !== id && sameSession(item, next))) {
      setError("That session is already listed.");
      return;
    }
    if (!id && state.sessions.length >= MARKET_SCHEDULE_CAP) {
      setError("The hours list is full.");
      return;
    }
    commit((current) => ({
      ...current,
      sessions: id
        ? current.sessions.map((item) => (item.id === id ? { ...item, ...next, note } : item))
        : [...current.sessions, { id: newId("hours"), ...next, note }],
    }));
    notify({ tone: "ok", text: "Saved." });
    close();
  }

  function remove() {
    if (!session) return;
    const remaining = state.sessions.filter((item) => item.id !== session.id);
    const stillOpen = remaining.some((item) => item.weekday === session.weekday);
    if (!stillOpen) {
      const blocked = state.vendors.filter((item) => item.days.includes(session.weekday));
      if (blocked.length) {
        setError(`These vendors are still scheduled that day: ${blocked.map((item) => item.name).join(", ")}. Change their days first.`);
        return;
      }
    }
    commit((current) => ({ ...current, sessions: current.sessions.filter((item) => item.id !== session.id) }));
    notify({ tone: "ok", text: "Removed." });
    close();
  }

  return (
    <DialogFrame title={session ? "Edit hours" : "Add hours"} label={session ? "Edit this session." : "Add a session."}>
      <form onSubmit={save} className="grid gap-3 px-4 py-4">
        <Field id="hours-day" label={marketEditor.day}>
          <select id="hours-day" name="weekday" defaultValue={session?.weekday ?? 6} className={selectClass}>
            {WEEKDAYS.map((day, index) => (
              <option key={day} value={index}>{day}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="hours-opens" label={marketEditor.opens}>
            <Input id="hours-opens" name="opens" type="time" required defaultValue={session?.opens ?? "08:00"} />
          </Field>
          <Field id="hours-closes" label={marketEditor.closes}>
            <Input id="hours-closes" name="closes" type="time" required defaultValue={session?.closes ?? "13:00"} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field id="hours-season-start" label={marketEditor.seasonStart}>
            <Input id="hours-season-start" name="season_start" placeholder="MM-DD" maxLength={5} defaultValue={session?.seasonStart ?? ""} />
          </Field>
          <Field id="hours-season-end" label={marketEditor.seasonEnd}>
            <Input id="hours-season-end" name="season_end" placeholder="MM-DD" maxLength={5} defaultValue={session?.seasonEnd ?? ""} />
          </Field>
        </div>
        <Field id="hours-note" label={marketEditor.visitorNote}>
          <Textarea id="hours-note" name="note" rows={3} maxLength={500} defaultValue={session?.note ?? ""} />
        </Field>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={actionButton}>Save</Button>
          {session ? (
            <Button type="button" variant="outline" className={actionButton} onClick={remove}>
              Remove hours
            </Button>
          ) : null}
        </div>
      </form>
    </DialogFrame>
  );
}

function contactError(data: FormData) {
  const phone = String(data.get("phone") ?? "");
  const email = String(data.get("email") ?? "");
  const website = portalListingHref(String(data.get("website") ?? ""));
  const instagram = portalSocialHref("instagram", String(data.get("instagram") ?? ""));
  const tiktok = portalSocialHref("tiktok", String(data.get("tiktok") ?? ""));
  const facebook = portalSocialHref("facebook", String(data.get("facebook") ?? ""));
  if (!phoneOk(phone)) return "That phone number is not allowed.";
  if (!emailOk(email)) return "That email is not allowed.";
  if (website === "bad" || instagram === "bad" || tiktok === "bad" || facebook === "bad") {
    return "Use a handle or a full web address.";
  }
  return null;
}

function readContact(data: FormData) {
  const website = portalListingHref(String(data.get("website") ?? ""));
  const instagram = portalSocialHref("instagram", String(data.get("instagram") ?? ""));
  const tiktok = portalSocialHref("tiktok", String(data.get("tiktok") ?? ""));
  const facebook = portalSocialHref("facebook", String(data.get("facebook") ?? ""));
  return {
    phone: String(data.get("phone") ?? "").trim(),
    email: String(data.get("email") ?? "").trim().toLowerCase(),
    website: website && website !== "bad" ? website : "",
    instagram: instagram && instagram !== "bad" ? instagram : "",
    tiktok: tiktok && tiktok !== "bad" ? tiktok : "",
    facebook: facebook && facebook !== "bad" ? facebook : "",
    tags: data.getAll("tags").map(String),
    about: String(data.get("about") ?? "").trim(),
  };
}

function readDays(data: FormData, open: number[]) {
  return data
    .getAll("days")
    .map((value) => Number(value))
    .filter((day) => open.includes(day));
}

function VendorFields({ vendor, created }: { vendor: Vendor | null; created: boolean }) {
  const id = vendor?.id ?? "new-vendor";
  return (
    <>
      {created ? (
        <>
          <Field id={`${id}-name`} label={marketEditor.name}>
            <Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={vendor?.name ?? ""} />
          </Field>
          <Field id={`${id}-about`} label={marketEditor.about}>
            <Textarea id={`${id}-about`} name="about" rows={3} maxLength={4000} defaultValue={vendor?.about ?? ""} />
          </Field>
          <TagPicker id={id} tags={vendor?.tags ?? []} choices={PRODUCT_TAGS} />
          <Field id={`${id}-phone`} label={marketEditor.phone}>
            <Input id={`${id}-phone`} name="phone" type="tel" maxLength={40} defaultValue={vendor?.phone ?? ""} />
          </Field>
          <Field id={`${id}-email`} label={marketEditor.email}>
            <Input id={`${id}-email`} name="email" type="email" maxLength={120} defaultValue={vendor?.email ?? ""} />
          </Field>
          <Field id={`${id}-website`} label={marketEditor.website}>
            <Input id={`${id}-website`} name="website" maxLength={2048} defaultValue={vendor?.website ?? ""} />
          </Field>
          <Field id={`${id}-instagram`} label={marketEditor.instagram}>
            <Input id={`${id}-instagram`} name="instagram" maxLength={2048} defaultValue={vendor?.instagram ?? ""} />
          </Field>
          <Field id={`${id}-tiktok`} label={marketEditor.tiktok}>
            <Input id={`${id}-tiktok`} name="tiktok" maxLength={2048} defaultValue={vendor?.tiktok ?? ""} />
          </Field>
          <Field id={`${id}-facebook`} label={marketEditor.facebook}>
            <Input id={`${id}-facebook`} name="facebook" maxLength={2048} defaultValue={vendor?.facebook ?? ""} />
          </Field>
        </>
      ) : null}
      <Field id={`${id}-stall`} label={marketEditor.stallLabel}>
        <Input id={`${id}-stall`} name="stall" maxLength={80} placeholder="Booth or row" defaultValue={vendor?.stall ?? ""} />
      </Field>
      <DayChoices selected={vendor?.days ?? []} />
    </>
  );
}

function VendorDialog({ id }: { id: string }) {
  const { state, commit, close, notify, open } = usePortal();
  const vendor = state.vendors.find((item) => item.id === id);
  const [error, setError] = useState<string | null>(null);
  if (!vendor) {
    return (
      <DialogFrame title="Vendor" label="That vendor isn’t here.">
        <p className="px-4 py-4">That vendor isn’t here.</p>
      </DialogFrame>
    );
  }
  const created = vendor.ownership === "created";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vendor) return;
    const data = new FormData(event.currentTarget);
    const open = openWeekdays(state.sessions);
    const days = readDays(data, open);
    if (!days.length) {
      setError(open.length ? "Choose at least one day the market is open." : "Add hours before choosing days.");
      return;
    }
    const stall = String(data.get("stall") ?? "").trim();
    let profile = {};
    if (created) {
      const name = String(data.get("name") ?? "").trim();
      if (!name) {
        setError("Add a name.");
        return;
      }
      const invalid = contactError(data);
      if (invalid) {
        setError(invalid);
        return;
      }
      profile = { name, ...readContact(data) };
    }
    commit((current) => ({
      ...current,
      vendors: current.vendors.map((item) => (item.id === vendor.id ? { ...item, ...profile, stall, days } : item)),
    }));
    notify({ tone: "ok", text: "Saved." });
    close();
  }

  return (
    <DialogFrame title={vendor.name} label="Edit this vendor at the market.">
      <form onSubmit={save} className="grid gap-3 px-4 py-4">
        <p className="text-base text-muted-foreground">{ownershipCopy(vendor.ownership)}</p>
        {created ? null : (
          <p className="text-sm text-muted-foreground">Days and the vendor label stay editable.</p>
        )}
        <VendorFields vendor={vendor} created={created} />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={actionButton}>Save</Button>
          <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "remove", id: vendor.id })}>
            Remove vendor
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

function AddDialog() {
  const { open } = usePortal();
  return (
    <DialogFrame title="Add a vendor" label="Choose how to add a vendor.">
      <div className="grid gap-3 px-4 py-4">
        <p className="text-base">Find someone already listed, or add a vendor that is not listed yet.</p>
        <Button type="button" className={cn(actionButton, "w-fit")} onClick={() => open({ kind: "lookup" })}>
          {marketEditor.addListed}
        </Button>
        <Button type="button" variant="outline" className={cn(actionButton, "w-fit")} onClick={() => open({ kind: "create" })}>
          {marketEditor.addUnlisted}
        </Button>
      </div>
    </DialogFrame>
  );
}

function LookupDialog() {
  const { state, commit, close, notify } = usePortal();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<DirectoryVendor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const taken = new Set(state.vendors.map((item) => item.name.toLowerCase()));
  const results = needle.length < 2
    ? []
    : DIRECTORY.filter((item) => item.name.toLowerCase().includes(needle) && !taken.has(item.name.toLowerCase()));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked) return;
    const data = new FormData(event.currentTarget);
    const open = openWeekdays(state.sessions);
    const days = readDays(data, open);
    if (!days.length) {
      setError(open.length ? "Choose at least one day the market is open." : "Add hours before choosing days.");
      return;
    }
    const stall = String(data.get("stall") ?? "").trim();
    const next: Vendor = {
      id: picked.id,
      name: picked.name,
      stall,
      days,
      ownership: "directory",
      about: "",
      tags: [],
      phone: "",
      email: "",
      website: "",
      instagram: "",
      tiktok: "",
      facebook: "",
      keep: picked.keep,
    };
    commit((current) => ({ ...current, vendors: [...current.vendors, next] }));
    notify({ tone: "ok", text: "Added." });
    close();
  }

  return (
    <DialogFrame title={marketEditor.addListed} label="Search the directory.">
      <form onSubmit={save} className="grid gap-3 px-4 py-4">
        <SearchField size="panel" value={query} onChange={setQuery} aria-label={marketEditor.findAStall} placeholder={marketEditor.findAStall} />
        {needle.length < 2 ? <p className="text-sm text-muted-foreground">Type at least two letters.</p> : null}
        {needle.length >= 2 && !picked ? (
          results.length ? (
            <ul className="divide-y divide-border border border-border">
              {results.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => setPicked(item)} className="w-full px-3 py-3 text-left text-base font-medium hover:bg-secondary">
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-base text-muted-foreground">No vendors match that name.</p>
          )
        ) : null}
        {picked ? (
          <>
            <p className="text-base font-medium">{picked.name}</p>
            <p className="text-sm text-muted-foreground">Directory listing. Days and the vendor label stay editable.</p>
            <Field id="lookup-stall" label={marketEditor.stallLabel}>
              <Input id="lookup-stall" name="stall" maxLength={80} placeholder="Booth or row" />
            </Field>
            <DayChoices selected={[]} />
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className={actionButton}>Add</Button>
              <Button type="button" variant="outline" className={actionButton} onClick={() => setPicked(null)}>
                Choose another
              </Button>
            </div>
          </>
        ) : null}
      </form>
    </DialogFrame>
  );
}

function CreateDialog() {
  const { state, commit, close, notify } = usePortal();
  const [error, setError] = useState<string | null>(null);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name) {
      setError("Add a name.");
      return;
    }
    if (state.vendors.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setError("That vendor is already at this market.");
      return;
    }
    const open = openWeekdays(state.sessions);
    const days = readDays(data, open);
    if (!days.length) {
      setError(open.length ? "Choose at least one day the market is open." : "Add hours before choosing days.");
      return;
    }
    const invalid = contactError(data);
    if (invalid) {
      setError(invalid);
      return;
    }
    const next: Vendor = {
      id: newId("vendor"),
      name,
      stall: String(data.get("stall") ?? "").trim(),
      days,
      ownership: "created",
      keep: "deleted",
      ...readContact(data),
    };
    commit((current) => ({ ...current, vendors: [...current.vendors, next] }));
    notify({ tone: "ok", text: "Added." });
    close();
  }

  return (
    <DialogFrame title={marketEditor.addUnlisted} label="Create a vendor and add attendance.">
      <form onSubmit={save} className="grid gap-3 px-4 py-4">
        <VendorFields vendor={null} created />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" className={cn(actionButton, "w-fit")}>Add</Button>
      </form>
    </DialogFrame>
  );
}

function RemoveDialog({ id }: { id: string }) {
  const { state, commit, close, notify } = usePortal();
  const vendor = state.vendors.find((item) => item.id === id);
  if (!vendor) {
    return (
      <DialogFrame title="Remove vendor" label="That vendor isn’t here.">
        <p className="px-4 py-4">That vendor isn’t here.</p>
      </DialogFrame>
    );
  }
  const message = rosterRemovalMessage(removalCode(vendor.keep));
  return (
    <DialogFrame title="Remove vendor" label={message}>
      <div className="grid gap-3 px-4 py-4">
        <p className="text-base font-medium">{vendor.name}</p>
        <p className="text-base">{message}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className={actionButton}
            onClick={() => {
              commit((current) => ({ ...current, vendors: current.vendors.filter((item) => item.id !== vendor.id) }));
              notify({ tone: "ok", text: message });
              close();
            }}
          >
            Remove vendor
          </Button>
          <Button type="button" variant="outline" className={actionButton} onClick={close}>
            Cancel
          </Button>
        </div>
      </div>
    </DialogFrame>
  );
}

function DialogSwitch({ dialog }: { dialog: DialogRequest }) {
  switch (dialog.kind) {
    case "hours":
      return <HoursDialog id={dialog.id} />;
    case "add":
      return <AddDialog />;
    case "lookup":
      return <LookupDialog />;
    case "create":
      return <CreateDialog />;
    case "vendor":
      return <VendorDialog id={dialog.id} />;
    case "remove":
      return <RemoveDialog id={dialog.id} />;
    default: {
      const neverDialog: never = dialog;
      return neverDialog;
    }
  }
}

function PortalDialog({ dialog, close }: { dialog: DialogRequest | null; close: () => void }) {
  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-h-[min(42rem,calc(100%-2rem))] w-full max-w-[min(32rem,calc(100%-2rem))] gap-0 overflow-y-auto rounded-none bg-card p-0 text-base text-card-foreground ring-1 ring-border sm:max-w-lg">
        {dialog ? <DialogSwitch dialog={dialog} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Workspace() {
  const { view, scene } = usePortal();
  const skipFocus = useRef(true);
  useEffect(() => {
    if (isEntryScene(scene)) return;
    if (skipFocus.current) {
      skipFocus.current = false;
      return;
    }
    document.getElementById("market-portal-heading")?.focus();
  }, [view, scene]);

  return (
    <div className="mx-auto w-full max-w-6xl md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start">
      <Rail />
      <main id="market-portal-main" className="min-w-0 px-4 py-6 sm:px-6">
        {view === "week" ? <WeekScreen /> : null}
        {view === "hours" ? <HoursScreen /> : null}
        {view === "vendors" ? <VendorsScreen /> : null}
        {view === "listing" ? <ListingScreen /> : null}
      </main>
    </div>
  );
}

function Entry() {
  const { scene } = usePortal();
  if (scene === "signed-out") return <SignedOutScreen />;
  if (scene === "listings") return <ListingsScreen />;
  if (scene === "awaiting") return <AwaitingScreen />;
  if (scene === "rejected") return <RejectedScreen />;
  return <AccessScreen />;
}

export function MarketPortalMock({ scene }: { scene: Scene }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = parseView(searchParams.get("view")) ?? defaultView(scene);
  const [state, setState] = useState<DeskState>(() => createFixture(scene));
  const [notice, setNotice] = useState<Notice | null>(
    scene === "hours-range" ? { tone: "alert", text: "Opening time has to be before closing time." } : null,
  );
  const [dialog, setDialog] = useState<DialogRequest | null>(null);

  function go(next: View) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("scene", scene);
    params.set("view", next);
    router.replace(`/preview/market-portal?${params.toString()}`, { scroll: false });
  }

  function goScene(next: Scene) {
    router.push(next === "week" ? "/preview/market-portal" : `/preview/market-portal?scene=${next}`);
  }

  const value: PortalContext = {
    scene,
    view,
    state,
    notice,
    open: setDialog,
    close: () => setDialog(null),
    commit: (update) => setState((current) => update(current)),
    go,
    goScene,
    notify: setNotice,
    fix: (item) => {
      go(item.view);
      if (item.vendorId) setDialog({ kind: "vendor", id: item.vendorId });
    },
  };

  return (
    <Portal.Provider value={value}>
      {isEntryScene(scene) ? <Entry /> : <Workspace />}
      <PortalDialog dialog={dialog} close={() => setDialog(null)} />
    </Portal.Provider>
  );
}
