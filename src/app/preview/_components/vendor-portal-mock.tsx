"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { SearchField } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import {
  AccountMark,
  BasketMark,
  CaretDownMark,
  CaretLeftMark,
  CaretRightMark,
  CaretUpMark,
  CheckMark,
  CrateMark,
  FacebookMark,
  GlobeMark,
  GlyphMark,
  InstagramMark,
  KeyMark,
  PinMark,
  StallMark,
  TikTokMark,
  WeekMark,
  type MarkProps,
} from "@/components/marks";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { siteCopy } from "@/content/site-copy";
import { PRODUCT_TAGS, SITE_NAME, WEEKDAYS } from "@/lib/constants";
import { sectionsFor, upkeepFromOptOuts } from "@/lib/maintenance-sections";
import { formatPhone, formatPrice } from "@/lib/format";
import { tagLabel } from "@/lib/tag-label";
import { PORTAL_TAG_CAP } from "@/lib/vendor-portal";
import { formatHours, formatTime, parseHm } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import {
  activelySelling,
  cardSellable,
  ENTRY_SCENES,
  COMMISSION_BPS,
  COMMISSION_FLAT_CENTS,
  countOrders,
  createFixture,
  directoryMarket,
  DIRECTORY,
  filterOrders,
  filterProducts,
  fulfillmentCopy,
  marketDayRows,
  parseView,
  productsBySection,
  sellingBadge,
  sellingBody,
  serviceFeeCents,
  setupComplete,
  orderStatusCopy,
  sortOrders,
  torontoDateLabel,
  writeVendorPreview,
  type DirectoryMarket,
  type MockMarket,
  type MockOrder,
  type MockProduct,
  type MockProfile,
  type MockState,
  type OrderFilter,
  type OrderStatus,
  type ProductFilter,
  type Scene,
  type Upkeep,
  type View,
} from "@/app/preview/_lib/vendor-portal-mock-data";

const portalCopy = siteCopy["/vendor"];
const editorCopy = siteCopy["/vendor/[id]"];
const actionButton = "h-11 px-4";

const NAV: { view: View; label: string; icon: ComponentType<MarkProps> }[] = [
  { view: "today", label: "Today", icon: StallMark },
  { view: "orders", label: "Orders", icon: BasketMark },
  { view: "products", label: "Menu", icon: CrateMark },
  { view: "markets", label: "Markets", icon: WeekMark },
  { view: "profile", label: "About", icon: AccountMark },
  { view: "payments", label: "Payments", icon: KeyMark },
];

const ORDER_FILTERS: { id: OrderFilter; label: string }[] = [
  { id: "all", label: "All orders" },
  { id: "new", label: "Needs confirmation" },
  { id: "confirmed", label: "Confirmed" },
  { id: "ready", label: "Ready" },
  { id: "collected", label: "Picked up" },
  { id: "history", label: "History" },
];

const PRODUCT_FILTERS: { id: ProductFilter; label: string }[] = [
  { id: "all", label: "All items" },
  { id: "sale", label: "For sale" },
  { id: "listing", label: "Not for sale" },
];

type DialogRequest = { focusId: string } & (
  | { kind: "order"; id: string }
  | { kind: "pickup"; id: string }
  | { kind: "decline"; id: string }
  | { kind: "refund"; id: string }
  | { kind: "product"; id: string | null }
  | { kind: "market"; id: string | null }
  | { kind: "pause" }
  | { kind: "stripe" }
  | { kind: "dashboard" }
  | { kind: "shopper"; id: string }
);

type Notice = { tone: "ok" | "alert"; text: string };

type PortalApi = {
  state: MockState;
  notice: Notice | null;
  view: View;
  go: (view: View) => void;
  back: () => void;
  open: (dialog: DialogRequest) => void;
  close: () => void;
  commit: (recipe: (state: MockState) => MockState, notice?: string) => void;
  trackBlob: (url: string | null) => void;
  orderFilter: OrderFilter;
  setOrderFilter: (filter: OrderFilter) => void;
  orderQuery: string;
  setOrderQuery: (query: string) => void;
  productFilter: ProductFilter;
  setProductFilter: (filter: ProductFilter) => void;
  productQuery: string;
  setProductQuery: (query: string) => void;
  openOrders: (filter: OrderFilter) => void;
  setPublished: (published: boolean) => void;
  saveProfile: (profile: MockProfile) => void;
  goScene: (scene: Scene) => void;
};

const PortalContext = createContext<PortalApi | null>(null);

function usePortal() {
  const api = useContext(PortalContext);
  if (!api) throw new Error("Vendor portal mock is missing its context.");
  return api;
}

function restoreFocus(id: string) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (target instanceof HTMLElement) target.focus();
      else document.getElementById("vendor-portal-heading")?.focus();
    });
  });
}

function LocalImage({ src, className }: { src: string; className?: string }) {
  return (
    // File-picker previews are blob URLs. next/image does not load them.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={className} />
  );
}

function VendorPlate({
  name,
  logoUrl,
  size = "md",
  tone = "paper",
}: {
  name: string;
  logoUrl: string | null;
  size?: "sm" | "md" | "lg";
  tone?: "paper" | "chalk" | "board";
}) {
  if (logoUrl) {
    const box = size === "lg" ? "size-14" : size === "sm" ? "size-8" : "size-11";
    return <LocalImage src={logoUrl} className={cn("object-cover", box)} />;
  }
  return <StallEmblem src={null} name={name} category="bread-and-bakery" size={size} tone={tone} />;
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

function PageHead({
  title,
  lede,
  kicker,
  action,
  back,
}: {
  title: string;
  lede?: string;
  kicker?: string;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="mb-6 border-b border-border pb-4">
      {back ? <div className="mb-3">{back}</div> : null}
      {kicker ? <p className="type-kicker mb-2 text-muted-foreground">{kicker}</p> : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 id="vendor-portal-heading" tabIndex={-1} className="outline-none">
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

function BackControl() {
  const { back } = usePortal();
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={back}
      className="-ml-2 inline-flex size-9 items-center justify-center rounded-full text-foreground hover:bg-foreground/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <CaretLeftMark size="row" />
    </button>
  );
}

function TodayDate() {
  return (
    <p className="flex items-center gap-2 text-base text-primary">
      <WeekMark size="row" className="shrink-0" />
      <span className="type-nums">{torontoDateLabel()}</span>
    </p>
  );
}

const shopperPage = "/preview/vendor-portal/shopper";

function StorefrontButton() {
  const { state } = usePortal();
  return (
    <Link
      href={shopperPage}
      className={cn(buttonVariants({ variant: "outline" }), actionButton)}
      onClick={() => writeVendorPreview(state)}
    >
      Preview storefront
    </Link>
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

function OrderRow({ order, cue }: { order: MockOrder; cue?: string }) {
  const { open } = usePortal();
  const status = orderStatusCopy(order.status);
  const focusId = `order-row-${order.id}`;
  return (
    <li>
      <button
        id={focusId}
        type="button"
        aria-label={`Order ${order.id} for ${order.buyer}, ${status.label}`}
        onClick={() => open({ kind: "order", id: order.id, focusId })}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        <span className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary text-primary">
          <BasketMark size="row" />
        </span>
        <span className="min-w-0">
          <span className="block text-base font-medium break-words">{order.buyer}</span>
          <span className="mt-1 block text-sm text-muted-foreground">
            <span className="type-nums">#{order.id}</span>
            {` · ${order.qty} × ${order.item}`}
          </span>
        </span>
        <span className="text-right">
          <StatusChip label={status.label} tone={status.tone} />
          <span className="type-nums mt-1 block text-sm whitespace-nowrap">{order.time || "Choose a time"}</span>
          {cue ? (
            <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary">
              {cue}
              <CaretRightMark size="row" />
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

function listingSentence(state: MockState) {
  if (state.published && state.markets.length === 0 && !state.staysWithoutHall) return "Your page stays hidden until you add a market.";
  if (state.published) return "Published.";
  return "This is a draft. Shoppers can’t see your page yet.";
}


function orderedGroups(sections: string[], items: MockState["products"]) {
  const grouped = new Map(productsBySection(items));
  const names = [...sections];
  for (const name of grouped.keys()) {
    if (!names.includes(name)) names.push(name);
  }
  return names.flatMap((name) => {
    const list = grouped.get(name);
    return list ? [[name, list] as const] : [];
  });
}

function centsFromInput(raw: string): number | null | "bad" {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return "bad";
  const [whole, fraction = ""] = trimmed.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function dollarsInput(cents: number | null) {
  if (cents == null) return "";
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function pickupSlots(market: MockMarket) {
  const directory = directoryMarket(market.name);
  const day = [...market.days].sort((a, b) => a - b)[0];
  const session = directory?.sessions.find((item) => item.weekday === day);
  if (!session) return [];
  const start = parseHm(session.opens) + 30;
  const end = parseHm(session.closes) - 30;
  const slots: string[] = [];
  for (let minute = start; minute <= end; minute += 30) {
    const hour = Math.floor(minute / 60);
    const mins = minute % 60;
    slots.push(formatTime(`${String(hour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`));
  }
  return slots;
}

function readImageFile(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1_000_000) return null;
  return URL.createObjectURL(file);
}

function FeeRows() {
  const rows = [
    ["Item price", "Paid to you."],
    [`${SITE_NAME} fee`, `${COMMISSION_BPS / 100}% of the item price${COMMISSION_FLAT_CENTS ? `, plus ${formatPrice(COMMISSION_FLAT_CENTS)}` : ""}.`],
    ["Shopper service fee", "$0.50 when the order is under $15, or $0.99 when it is $15 or more. The shopper pays this. It is not part of your price."],
    ["Card fee", "Stripe takes this from the money it sends you. Stripe usually keeps it if the order is refunded."],
    ["If you cancel", `If you cancel, ${SITE_NAME} gives its fee back. If the shopper asks for the refund, it does not.`],
  ];
  return (
    <dl>
      {rows.map(([term, detail]) => (
        <div key={term} className="grid gap-1 border-t border-border px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-4">
          <dt className="text-base font-medium">{term}</dt>
          <dd className="text-base text-muted-foreground">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}

function HowItWorks() {
  const steps = [
    portalCopy.stepAccount,
    "Check this portal for your request. Your page appears here when it’s approved.",
    portalCopy.stepEdit,
  ];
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
    goScene("claim");
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <PageHead
        title={portalCopy.h1}
        lede="Already have an account? Sign in to open your page."
      />
      <div className="grid items-start gap-10 md:grid-cols-2">
        <section>
          <h2>{portalCopy.createAccount}</h2>
          <form onSubmit={createAccount} className="mt-4 grid gap-3">
            <p className="text-base">
              This account is for <span className="font-medium">Field & Flour</span>.
            </p>
            <div className="grid gap-1.5">
              <Label htmlFor="signup-name">Your name</Label>
              <Input id="signup-name" name="display_name" required minLength={2} maxLength={60} autoComplete="name" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="signup-email">Email</Label>
              <Input id="signup-email" name="email" type="email" required maxLength={120} autoComplete="email" />
              <p className="text-sm text-muted-foreground">The email you use for the business. A Gmail address is fine.</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="signup-password">Password</Label>
              <Input id="signup-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="signup-confirm">Confirm password</Label>
              <Input id="signup-confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
            </div>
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
            <div className="grid gap-1.5">
              <Label htmlFor="signin-email">Email</Label>
              <Input id="signin-email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="signin-password">Password</Label>
              <Input id="signin-password" name="password" type="password" required minLength={8} autoComplete="current-password" />
            </div>
            <Button type="submit" className={cn(actionButton, "w-fit")}>Sign in</Button>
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
    { name: "Field & Flour", status: "Published", scene: "day" as const },
    { name: "Saturday Seed Co.", status: "Draft", scene: "setup" as const },
  ];
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <PageHead title={portalCopy.h1} lede="Update your name, menu, and the markets you sell at. Changes show on your page." />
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
      <section className="mt-8 grid gap-3">
        <h2>Waiting for approval</h2>
        <p className="text-base text-muted-foreground">
          We received the request for Mill & Rye. When it’s approved, the page will appear here. Then you can add items, add markets, and set up payments.
        </p>
      </section>
    </div>
  );
}

function RejectedScreen() {
  const { state, commit } = usePortal();
  const sent = state.claim === "pending";
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <PageHead title={portalCopy.h1} />
      <section className="grid gap-3">
        <h2>{sent ? "Waiting for approval" : "We couldn’t approve that request"}</h2>
        <p role="status" className="text-base text-muted-foreground">
          {sent
            ? `We received the request for ${state.profile.name}. When it’s approved, the page will appear here. Then you can add items, add markets, and set up payments.`
            : "You can send another request below."}
        </p>
        {sent ? null : (
          <>
            <p className="text-base">
              This account is for <span className="font-medium">{state.profile.name}</span>.
            </p>
            <Button type="button" className={cn(actionButton, "w-fit")} onClick={() => commit((current) => ({ ...current, claim: "pending" }))}>
              Send request
            </Button>
          </>
        )}
      </section>
    </div>
  );
}

function AccessScreen() {
  const { goScene } = usePortal();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <PageHead title={portalCopy.h1} />
      <p role="status" className="text-base">You can’t edit that page. See your pages below.</p>
      <Button type="button" className={cn(actionButton, "mt-4")} onClick={() => goScene("listings")}>
        See your pages
      </Button>
    </div>
  );
}

function UnavailableScreen() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <PageHead title={portalCopy.h1} lede="This page isn’t available yet. Try again in a minute." />
    </div>
  );
}

function keptOff(upkeep: Upkeep, kept: readonly string[]) {
  const sections = sectionsFor("vendor");
  if (upkeep === "manual") return sections.map((section) => section.key);
  if (upkeep === "marketregular") return [];
  return sections.filter((section) => kept.includes(section.key)).map((section) => section.key);
}

function UpkeepForm() {
  const { state, commit } = usePortal();
  const sections = sectionsFor("vendor");
  const [off, setOff] = useState<string[]>(() => keptOff(state.upkeep, state.keptSections));
  const onCount = sections.length - off.length;

  function toggle(key: string) {
    setOff((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  return (
    <section id="who-keeps-this" className="mt-4 border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 id="who-keeps-this-heading" tabIndex={-1} className="outline-none">
          Automatic updates
        </h2>
        <p className="mt-2 text-base text-muted-foreground">
          {SITE_NAME} can keep each section current from public sources. Turn a section off when you want to update it yourself.
        </p>
      </div>
      <form
        className="grid gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          const upkeep = upkeepFromOptOuts("vendor", off);
          commit(
            (current) => ({
              ...current,
              upkeep,
              keptSections: upkeep === "sections" ? off : [],
            }),
            "Saved.",
          );
        }}
      >
        <div className="divide-y divide-border border border-border" role="group" aria-labelledby="who-keeps-this-heading">
          {sections.map((section) => {
            const automatic = !off.includes(section.key);
            const labelId = `who-keeps-${section.key}`;
            return (
              <div key={section.key} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p id={labelId} className="text-base font-medium">{section.label}</p>
                  <p className="text-sm text-muted-foreground">
                    {automatic ? `${SITE_NAME} updates this` : "You update this"}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={automatic}
                  aria-labelledby={labelId}
                  onClick={() => toggle(section.key)}
                  className={cn(
                    "relative flex h-11 w-16 shrink-0 items-center border border-border px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    automatic ? "bg-primary" : "bg-secondary",
                  )}
                >
                  <span className={cn("size-8 bg-card", automatic && "ml-auto")} />
                  <span className="sr-only">{automatic ? "On" : "Off"}</span>
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          {SITE_NAME} updates {onCount} of {sections.length}.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <button type="button" className="text-base font-medium text-primary underline underline-offset-4" onClick={() => setOff([])}>
            {SITE_NAME} updates every section
          </button>
          <button
            type="button"
            className="text-base font-medium text-primary underline underline-offset-4"
            onClick={() => setOff(sections.map((section) => section.key))}
          >
            I’ll update every section
          </button>
        </div>
        <Button type="submit" className={cn(actionButton, "w-fit")}>Save updates</Button>
      </form>
    </section>
  );
}

function ClaimScreen() {
  const { state, commit } = usePortal();
  const pending = state.claim === "pending";
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <PageHead title={portalCopy.h1} />
      <section className="grid gap-3">
        <h2>{pending ? "Waiting for approval" : "Request access"}</h2>
        <p role="status" className="text-base text-muted-foreground">
          {pending
            ? `We received the request for ${state.profile.name}. When it’s approved, the page will appear here. Then you can add items, add markets, and set up payments.`
            : "Send a request for the page you run. You’ll be able to edit it here after we approve it."}
        </p>
        {pending ? null : (
          <>
            <p className="text-base">
              This account is for <span className="font-medium">{state.profile.name}</span>.
            </p>
            <Button
              type="button"
              id="request-access"
              className={cn(actionButton, "w-fit")}
              onClick={() => commit((current) => ({ ...current, claim: "pending" }))}
            >
              Send request
            </Button>
          </>
        )}
      </section>
      <HowItWorks />
    </div>
  );
}

function SetupScreen() {
  const { state, go } = usePortal();
  const aboutReady = Boolean(state.profile.name.trim() && (state.profile.phone.trim() || state.profile.email.trim()));
  const steps: { done: boolean; title: string; body: string; view: View }[] = [
    {
      done: state.markets.length > 0,
      title: "Market",
      body: state.markets.length
        ? marketDayRows(state.markets[0]).map((row) => `${row.label} ${row.hours}`).join(", ")
        : "Add the market you sell at.",
      view: "markets",
    },
    {
      done: state.products.some(cardSellable),
      title: "Something to sell",
      body: "Add a price of at least $1, and pickup or preorder. Alcohol is paid at the stall.",
      view: "products",
    },
    {
      done: state.payment === "active",
      title: "Payments",
      body: state.payment === "checking" ? "Stripe is still checking." : "Stripe checks who you are and where to send the money.",
      view: "payments",
    },
    {
      done: aboutReady,
      title: "About",
      body: aboutReady
        ? "Shoppers can see your name and how to reach you."
        : "Add your name and a phone or email.",
      view: "profile",
    },
  ];
  const done = steps.filter((step) => step.done).length;
  return (
    <>
      <PageHead title="Today" lede={`Welcome, ${state.profile.name}.`} action={<TodayDate />} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2>Before shoppers can order</h2>
            <p className="text-base text-muted-foreground">{done} of 4 complete</p>
          </div>
          <ul>
            {steps.map((step, index) => (
              <li key={step.title} className={index > 0 ? "border-t border-border" : undefined}>
                <button
                  type="button"
                  onClick={() => go(step.view)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-8 shrink-0 items-center justify-center border border-border",
                      step.done ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground",
                    )}
                  >
                    {step.done ? <CheckMark size="row" /> : <span className="type-nums text-sm">{index + 1}</span>}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-base font-medium">{step.title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{step.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <aside className="border border-border bg-card">
          <div className="bg-primary px-4 py-5 text-primary-foreground">
            <VendorPlate name={state.profile.name} logoUrl={state.profile.logoUrl} tone="chalk" size="lg" />
            <h2 className="mt-3">{state.profile.name}</h2>
          </div>
          <div className="grid gap-3 p-4">
            <p className="text-base text-muted-foreground">{state.profile.about}</p>
            <Link
              href={shopperPage}
              className={cn(buttonVariants(), actionButton, "w-fit")}
              onClick={() => writeVendorPreview(state)}
            >
              Preview storefront
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}

function Dashboard() {
  const { state, go, open, openOrders } = usePortal();
  const market = state.markets[0];
  if (!market && !state.staysWithoutHall) return <SetupScreen />;
  const badge = sellingBadge(state);
  const relevant = sortOrders(
    state.orders.filter((order) => order.status === "new" || order.status === "ready" || order.status === "confirmed"),
  ).slice(0, 3);
  const stats: { filter: OrderFilter; label: string; count: number; urgent?: boolean }[] = [
    { filter: "new", label: "Needs confirmation", count: countOrders(state.orders, "new"), urgent: countOrders(state.orders, "new") > 0 },
    { filter: "ready", label: "Ready for pickup", count: countOrders(state.orders, "ready") },
    { filter: "collected", label: "Picked up", count: countOrders(state.orders, "collected") },
  ];
  const sellable = state.products.filter(cardSellable).length;
  return (
    <>
      <PageHead
        title="Today"
        lede="Orders that need you, and the market you’re at."
        action={
          <div className="flex flex-wrap items-center gap-3">
            <TodayDate />
            <StorefrontButton />
          </div>
        }
      />
      <div className="grid gap-4">
        {market ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className="bg-primary px-5 py-5 text-primary-foreground" aria-label="Next market">
            <p className="type-kicker flex items-center gap-2">
              <WeekMark size="row" />
              Next market
            </p>
            <h2 className="mt-2">{market.name}</h2>
            <div className="mt-3 grid gap-1">
              {marketDayRows(market).map((row) => (
                <div key={row.day} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                  <span>{row.label}</span>
                  <span className="type-nums whitespace-nowrap">{row.hours}</span>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Button type="button" variant="outline" className={cn(actionButton, "text-foreground")} onClick={() => go("markets")}>
                Edit market
              </Button>
            </div>
          </section>
          <section className="border border-border bg-card">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
              <PinMark size="heading" className="shrink-0 text-primary" />
              <h2>Pickup at the stall</h2>
            </div>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-4">
              <StallEmblem src={null} name={market.name} kind="market" size="md" />
              <div className="min-w-0">
                <p className="text-base font-medium break-words">{market.booth || "Add where to find you."}</p>
                {market.notes ? <p className="mt-1 text-sm text-muted-foreground">{market.notes}</p> : null}
              </div>
            </div>
          </section>
        </div>
        ) : (
          <section className="border border-border bg-card px-4 py-5">
            <h2>No market yet</h2>
            <p className="mt-2 text-base text-muted-foreground">Your page stays up without a market.</p>
          </section>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Panel title="Orders" icon={BasketMark} action={<TextAction onClick={() => openOrders("all")}>All orders</TextAction>}>
            <div className="grid grid-cols-3 border-b border-border">
              {stats.map((stat, index) => (
                <button
                  key={stat.filter}
                  id={`stat-${stat.filter}`}
                  type="button"
                  onClick={() => openOrders(stat.filter)}
                  className={cn(
                    "grid gap-1 px-3 py-3 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                    index > 0 && "border-l border-border",
                    stat.urgent && "bg-[color-mix(in_srgb,var(--stamp)_12%,var(--card))]",
                  )}
                >
                  <span className={cn("type-census text-2xl leading-none", stat.urgent && "text-stamp")}>{stat.count}</span>
                  <span className="text-sm">{stat.label}</span>
                </button>
              ))}
            </div>
            {relevant.length ? (
              <ul className="divide-y divide-border">
                {relevant.map((order) => (
                  <OrderRow key={order.id} order={order} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-base text-muted-foreground">You’re caught up. New orders show up here.</p>
            )}
          </Panel>
          <Panel title={editorCopy.selling} icon={StallMark} action={<StatusChip label={badge.label} tone={badge.tone} />}>
            <div className="grid gap-3 p-4">
              <p className="text-base text-muted-foreground">{sellingBody(state)}</p>
              {state.salesOpen && state.sellingApproved && (activelySelling(state) || state.paused) ? (
                <Button
                  type="button"
                  id="pause-pickup"
                  variant="outline"
                  className={cn(actionButton, "w-fit")}
                  onClick={() => open({ kind: "pause", focusId: "pause-pickup" })}
                >
                  {state.paused ? "Resume pickup" : "Pause pickup today"}
                </Button>
              ) : null}
            </div>
            <div className="border-t border-border">
              <SideLink
                id="selling-products"
                icon={CrateMark}
                title="Edit the menu"
                detail={`${sellable} ${sellable === 1 ? "item" : "items"} set up to sell`}
                onClick={() => go("products")}
              />
              <SideLink
                id="selling-payments"
                icon={KeyMark}
                title="Payments"
                detail={
                  !state.salesOpen
                    ? "Orders are closed"
                    : !state.sellingApproved
                      ? "Not selling yet"
                      : !state.paymentsAvailable
                        ? "Card payments aren’t open yet"
                        : state.payment === "active" && state.payoutsActive
                          ? "Payments are on"
                          : state.payment === "active"
                            ? "Bank deposits aren’t on yet"
                            : state.payment === "checking"
                              ? "Stripe is still checking"
                              : "Set up payments"
                }
                onClick={() => go("payments")}
              />
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

function SideLink({
  id,
  title,
  detail,
  icon: Icon,
  onClick,
}: {
  id: string;
  title: string;
  detail: string;
  icon: ComponentType<MarkProps>;
  onClick: () => void;
}) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 border-t border-border px-4 py-3 text-left first:border-t-0 hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
    >
      <Icon size="row" className="shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium">{title}</span>
        <span className="mt-1 block text-sm text-muted-foreground">{detail}</span>
      </span>
      <CaretRightMark size="row" className="shrink-0 text-muted-foreground" />
    </button>
  );
}

function TodayScreen() {
  const { state } = usePortal();
  const operating = state.orders.length > 0 || state.staysWithoutHall;
  if (!operating && !setupComplete(state)) return <SetupScreen />;
  return <Dashboard />;
}

function OrdersScreen() {
  const { state, orderFilter, setOrderFilter, orderQuery, setOrderQuery } = usePortal();
  const visible = filterOrders(state.orders, orderFilter, orderQuery);
  const emptyAll = orderFilter === "all" && !orderQuery.trim();
  return (
    <>
      <PageHead
        title="Orders"
        lede="Confirm, get an order ready, and hand it over."
        action={state.paused ? <StatusChip label="Pickup paused" tone="stamp" /> : null}
      />
      <section className="border border-border bg-card" aria-label="Orders">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div role="group" aria-label="Order status" className="flex flex-wrap gap-2">
            {ORDER_FILTERS.map((filter) => (
              <FilterChip key={filter.id} pressed={orderFilter === filter.id} onClick={() => setOrderFilter(filter.id)}>
                {filter.label}
              </FilterChip>
            ))}
          </div>
          <div className="flex w-full sm:w-72">
            <SearchField
              id="order-query"
              size="panel"
              value={orderQuery}
              onChange={setOrderQuery}
              aria-label="Find by order number or shopper"
              placeholder="Find an order"
              className="w-full"
            />
          </div>
        </div>
        {visible.length ? (
          <ul className="divide-y divide-border">
            {visible.map((order) => (
              <OrderRow key={order.id} order={order} />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-base text-muted-foreground">
            {emptyAll ? "No orders yet. New orders show up here." : "No orders match."}
          </p>
        )}
      </section>
    </>
  );
}

function ProductRow({ item }: { item: MockProduct }) {
  const { open } = usePortal();
  const focusId = `product-row-${item.id}`;
  const price = item.priceCents == null ? null : formatPrice(item.priceCents);
  return (
    <li>
      <button
        id={focusId}
        type="button"
        aria-label={`Edit ${item.name}`}
        onClick={() => open({ kind: "product", id: item.id, focusId })}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        {item.photoUrl ? (
          <LocalImage src={item.photoUrl} className="size-10 object-cover" />
        ) : (
          <span className="flex size-10 items-center justify-center border border-border bg-secondary text-primary">
            <GlyphMark glyph="bread-and-bakery" size="row" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-base font-medium break-words">{item.name}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{item.section || "Menu"}</span>
        </span>
        <span className="text-right">
          {price ? <span className="type-nums block whitespace-nowrap">{price}</span> : <span className="block text-sm text-muted-foreground">No price</span>}
          <span className="mt-1 flex justify-end">
            <StatusChip label={item.sale ? "For sale" : "Not for sale"} tone={item.sale ? "primary" : "neutral"} />
          </span>
          <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary">
            Edit
            <CaretRightMark size="row" />
          </span>
        </span>
      </button>
    </li>
  );
}

function MenuSections() {
  const { state, commit } = usePortal();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function rename(index: number, name: string) {
    const previous = state.sections[index];
    const nextName = name.trim();
    if (!nextName || nextName === previous) return;
    if (state.sections.some((section, itemIndex) => itemIndex !== index && section.toLowerCase() === nextName.toLowerCase())) {
      setError(`${nextName} is already a section.`);
      return;
    }
    setError(null);
    commit((current) => ({
      ...current,
      sections: current.sections.map((section, itemIndex) => (itemIndex === index ? nextName : section)),
      products: current.products.map((item) => (item.section === previous ? { ...item, section: nextName } : item)),
    }), "Section renamed. Items in it use the new name.");
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= state.sections.length) return;
    commit((current) => {
      const sections = [...current.sections];
      const [moved] = sections.splice(index, 1);
      sections.splice(target, 0, moved);
      return { ...current, sections };
    }, "Section order saved.");
  }

  function addSection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextName = draft.trim();
    if (!nextName) {
      setError("Enter a section name.");
      return;
    }
    if (state.sections.some((section) => section.toLowerCase() === nextName.toLowerCase())) {
      setError(`${nextName} is already a section.`);
      return;
    }
    setError(null);
    setDraft("");
    commit((current) => ({ ...current, sections: [...current.sections, nextName] }), "Section added. Choose it when you edit an item.");
  }

  return (
    <section className="mb-4 border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2>Menu sections</h2>
        <p className="mt-2 text-base text-muted-foreground">
          Shoppers see these groups in this order. Change a name, then leave the field to save it.
        </p>
      </div>
      {state.sections.length ? (
        <ul>
          {state.sections.map((section, index) => {
            const count = state.products.filter((item) => item.section === section).length;
            const countLabel = count === 0 ? "No items yet" : count === 1 ? "1 item" : `${count} items`;
            return (
              <li key={`${section}-${index}`} className="grid gap-3 border-b border-border px-4 py-4 last:border-b-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-base font-medium">{section}</p>
                  <p className="text-sm text-muted-foreground">{countLabel}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="grid gap-1.5">
                    <Label htmlFor={`section-name-${index}`}>Name</Label>
                    <Input
                      id={`section-name-${index}`}
                      key={section}
                      defaultValue={section}
                      maxLength={60}
                      onBlur={(event) => rename(index, event.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                      className="inline-flex h-11 items-center gap-2 border border-border px-3 text-sm font-medium hover:bg-secondary disabled:opacity-40"
                    >
                      <CaretUpMark size="row" />
                      Move up
                    </button>
                    <button
                      type="button"
                      disabled={index === state.sections.length - 1}
                      onClick={() => move(index, 1)}
                      className="inline-flex h-11 items-center gap-2 border border-border px-3 text-sm font-medium hover:bg-secondary disabled:opacity-40"
                    >
                      <CaretDownMark size="row" />
                      Move down
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-4 text-base text-muted-foreground">No sections yet. Add one, then choose it on an item.</p>
      )}
      <form onSubmit={addSection} className="grid gap-3 border-t border-border px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="new-section">New section</Label>
          <Input
            id="new-section"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={60}
            placeholder="Jam"
          />
        </div>
        <Button type="submit" className={actionButton}>
          Add section
        </Button>
      </form>
      {error ? <p role="alert" className="px-4 pb-4 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}

function ProductsScreen() {
  const { state, open, productFilter, setProductFilter, productQuery, setProductQuery } = usePortal();
  const visible = filterProducts(state.products, productFilter, productQuery);
  const groups = orderedGroups(state.sections, visible);
  return (
    <>
      <PageHead
        title="Menu"
        lede="What you sell, and what shoppers can only look at."
        action={
          state.menuFull ? null : (
            <Button
              type="button"
              id="add-product"
              className={actionButton}
              onClick={() => open({ kind: "product", id: null, focusId: "add-product" })}
            >
              {editorCopy.addItem}
            </Button>
          )
        }
      />
      <MenuSections />
      {state.menuFull ? <p className="mb-4 text-base text-muted-foreground">The menu is full.</p> : null}
      <section className="border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="basis-full text-base text-muted-foreground">Select an item to edit its price, description, and whether it is for sale.</p>
          <div role="group" aria-label="Item filters" className="flex flex-wrap gap-2">
            {PRODUCT_FILTERS.map((filter) => (
              <FilterChip key={filter.id} pressed={productFilter === filter.id} onClick={() => setProductFilter(filter.id)}>
                {filter.label}
              </FilterChip>
            ))}
          </div>
          <div className="flex w-full sm:w-72">
            <SearchField
              id="product-query"
              size="panel"
              value={productQuery}
              onChange={setProductQuery}
              aria-label="Find an item"
              placeholder="Find an item"
              className="w-full"
            />
          </div>
        </div>
        {groups.length ? (
          groups.map(([section, items]) => (
            <div key={section} className="border-b border-border last:border-b-0">
              <h3 className="px-4 pt-4">{section}</h3>
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <ProductRow key={item.id} item={item} />
                ))}
              </ul>
            </div>
          ))
        ) : (
          <div className="grid gap-3 px-4 py-6">
            <p className="text-base text-muted-foreground">
              {state.products.length ? "No items match." : "No items yet. Add one, then select it to edit the details."}
            </p>
          </div>
        )}
      </section>
    </>
  );
}

function MarketsScreen() {
  const { state, open } = usePortal();
  return (
    <>
      <PageHead
        title={editorCopy.markets}
        lede="Where you sell, and how shoppers find the stall."
        action={
          state.marketsFull ? null : (
            <Button
              type="button"
              id="add-market"
              className={actionButton}
              onClick={() => open({ kind: "market", id: null, focusId: "add-market" })}
            >
              {editorCopy.addMarket}
            </Button>
          )
        }
      />
      {state.marketsFull ? <p className="mb-4 text-base text-muted-foreground">You can’t add another market.</p> : null}
      {state.markets.length ? (
        <ul className="grid gap-4">
          {state.markets.map((market) => {
            const focusId = `market-row-${market.id}`;
            return (
              <li key={market.id} className="border border-border bg-card">
                <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                    <StallEmblem src={null} name={market.name} kind="market" size="md" />
                    <div className="min-w-0">
                      <h3 className="break-words">{market.name}</h3>
                      {market.booth ? <p className="mt-1 text-sm text-muted-foreground">{market.booth}</p> : null}
                    </div>
                  </div>
                  <Button
                    type="button"
                    id={focusId}
                    variant="outline"
                    className={actionButton}
                    onClick={() => open({ kind: "market", id: market.id, focusId })}
                  >
                    Edit
                  </Button>
                </div>
                <div className="border-t border-border">
                  {marketDayRows(market).map((row) => (
                    <div key={row.day} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-2">
                      <span>{row.label}</span>
                      <span className="type-nums whitespace-nowrap">{row.hours}</span>
                    </div>
                  ))}
                </div>
                {market.notes ? <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{market.notes}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="border border-border bg-card px-4 py-6">
          <p className="text-base font-medium">{state.staysWithoutHall ? "No market yet" : "Add your first market"}</p>
          <p className="mt-1 text-base text-muted-foreground">
            {state.staysWithoutHall
              ? "Your page stays up without a market."
              : "Your page stays hidden until you add a market."}
          </p>
        </div>
      )}
    </>
  );
}

function PaymentsScreen() {
  const { state, open, go } = usePortal();
  const ready = state.salesOpen && state.sellingApproved && state.paymentsAvailable;
  const cardOn = ready && state.payment === "active";
  const disputed = state.orders.filter((order) => order.status === "disputed");
  const headline = !state.salesOpen
    ? "Orders are closed"
    : !state.sellingApproved
      ? "You’re not selling yet"
      : !state.paymentsAvailable
        ? "Card payments aren’t open yet"
        : state.payment === "none"
          ? "Set up card payments"
          : state.payment === "checking"
            ? "Stripe is still checking"
            : state.payoutsActive
              ? "You are getting paid"
              : "Shoppers can pay you";
  const detail = !state.salesOpen
    ? "Shoppers can’t pay you right now."
    : !state.sellingApproved
      ? `You can still edit the menu. Card payments stay off until ${SITE_NAME} turns selling on.`
      : !state.paymentsAvailable
        ? `When payments open, Stripe asks for your identity and bank account. ${SITE_NAME} does not see them.`
        : state.payment === "none"
          ? `Shoppers pay you by card. Stripe asks for your identity and bank account so it can pay you. ${SITE_NAME} does not see either one.`
          : state.payment === "checking"
            ? "Card payments and bank deposits stay off until Stripe finishes. You can keep editing the menu."
            : state.payoutsActive
              ? "Shoppers can pay on your page. Stripe sends the money to your bank each day, 7 days after the charge."
              : "Card payments are on. Bank deposits aren’t on yet. Once they are, Stripe sends the money to your bank each day, 7 days after the charge.";

  return (
    <>
      <PageHead title="Payments" lede="Shoppers pay you by card. The money goes to your bank." />
      {state.feeNote === "cancelled" ? (
        <p className="mb-4 border border-border border-l-4 border-l-stamp bg-card px-4 py-3 text-base">Stripe setup was not finished. You can start it again.</p>
      ) : null}
      {state.feeNote === "paid" ? (
        <p className="mb-4 border border-border border-l-4 border-l-primary bg-card px-4 py-3 text-base">The {SITE_NAME} fee comes out of each paid order.</p>
      ) : null}
      <section className="bg-primary px-5 py-5 text-primary-foreground">
        <p className="type-kicker flex items-center gap-2">
          <KeyMark size="row" />
          Getting paid
        </p>
        <h2 className="mt-2">{headline}</h2>
        <p className="mt-3 max-w-prose text-base">{detail}</p>
        <dl className="mt-4 grid gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
            <dt>Card payments</dt>
            <dd className="font-medium whitespace-nowrap">{cardOn ? "On" : "Off"}</dd>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
            <dt>Bank deposits</dt>
            <dd className="font-medium whitespace-nowrap">{cardOn && state.payoutsActive ? "On" : "Off"}</dd>
          </div>
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          {ready && state.payment === "none" ? (
            <Button
              type="button"
              id="set-up-payments"
              variant="outline"
              className={cn(actionButton, "text-foreground")}
              onClick={() => open({ kind: "stripe", focusId: "set-up-payments" })}
            >
              Set up payments
            </Button>
          ) : null}
          {cardOn ? (
            <Button
              type="button"
              id="open-dashboard"
              variant="outline"
              className={cn(actionButton, "text-foreground")}
              onClick={() => open({ kind: "dashboard", focusId: "open-dashboard" })}
            >
              Open Stripe
            </Button>
          ) : null}
          <Button type="button" variant="outline" className={cn(actionButton, "text-foreground")} onClick={() => go("orders")}>
            See orders
          </Button>
        </div>
      </section>
      {ready ? (
        <section className="mt-4 border border-border bg-card">
          <div className="px-4 py-3">
            <h2>What comes out of a sale</h2>
          </div>
          <FeeRows />
        </section>
      ) : null}
      {disputed.length ? (
        <section className="mt-4 border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h2>A payment under review</h2>
            <p className="mt-2 text-base text-muted-foreground">Open the order to see the shopper. Answer the bank in Stripe.</p>
          </div>
          <ul className="divide-y divide-border">
            {disputed.map((order) => (
              <OrderRow key={order.id} order={order} cue="Open" />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function TagField({ initial, onChange }: { initial: string[]; onChange: (tags: string[]) => void }) {
  const [selected, setSelected] = useState(() => new Set(initial.filter((tag) => (PRODUCT_TAGS as readonly string[]).includes(tag))));
  const [extras, setExtras] = useState(() => initial.filter((tag) => !(PRODUCT_TAGS as readonly string[]).includes(tag)));
  const [draft, setDraft] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const all = [...PRODUCT_TAGS.filter((tag) => selected.has(tag)), ...extras];

  function publish(nextSelected: Set<string>, nextExtras: string[]) {
    onChange([...PRODUCT_TAGS.filter((tag) => nextSelected.has(tag)), ...nextExtras]);
  }

  function toggle(tag: string) {
    const next = new Set(selected);
    if (next.has(tag)) next.delete(tag);
    else if (next.size + extras.length >= PORTAL_TAG_CAP) {
      setTagError("Too many tags.");
      return;
    } else next.add(tag);
    setTagError(null);
    setSelected(next);
    publish(next, extras);
  }

  function addExtra() {
    const cleaned = draft.trim().toLowerCase().replace(/\s+/g, "-");
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleaned)) {
      setTagError("That tag is not allowed.");
      return;
    }
    if (selected.size + extras.length >= PORTAL_TAG_CAP) {
      setTagError("Too many tags.");
      return;
    }
    if ((PRODUCT_TAGS as readonly string[]).includes(cleaned)) {
      toggle(cleaned);
      setDraft("");
      return;
    }
    if (extras.includes(cleaned)) {
      setDraft("");
      return;
    }
    const nextExtras = [...extras, cleaned];
    setExtras(nextExtras);
    setDraft("");
    setTagError(null);
    publish(selected, nextExtras);
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm font-medium" id="profile-tags">Tags</p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="profile-tags">
        {PRODUCT_TAGS.map((tag) => (
          <button
            key={tag}
            type="button"
            aria-pressed={selected.has(tag)}
            onClick={() => toggle(tag)}
            className={cn(
              "stall-chip-sm inline-flex h-9 items-center px-3 text-sm font-medium",
              selected.has(tag) ? "bg-stamp text-receipt" : "border border-input bg-card hover:bg-secondary",
            )}
          >
            {tagLabel(tag)}
          </button>
        ))}
      </div>
      {extras.length ? (
        <ul className="flex flex-wrap gap-2">
          {extras.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                onClick={() => {
                  const nextExtras = extras.filter((item) => item !== tag);
                  setExtras(nextExtras);
                  publish(selected, nextExtras);
                }}
                className="stall-chip-sm inline-flex h-9 items-center gap-2 border border-input bg-card px-3 text-sm font-medium hover:bg-secondary"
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
          <Label htmlFor="profile-extra-tag">{editorCopy.anotherTag}</Label>
          <Input
            id="profile-extra-tag"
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
        <Button type="button" variant="outline" className={actionButton} onClick={addExtra}>
          Add tag
        </Button>
      </div>
      {tagError ? <p role="alert" className="text-sm text-destructive">{tagError}</p> : null}
      <p className="sr-only">{all.join(", ")}</p>
    </div>
  );
}

function ProfileScreen() {
  const { state, saveProfile, trackBlob } = usePortal();
  const { profile } = state;
  const [logo, setLogo] = useState(profile.logoUrl);
  const [tags, setTags] = useState(profile.tags);
  const [error, setError] = useState<string | null>(null);

  function onFile(file: File | undefined) {
    if (!file || file.size === 0) return;
    const url = readImageFile(file);
    if (!url) {
      setError("Choose a JPG, PNG, or WebP image up to 1 MB.");
      return;
    }
    trackBlob(url);
    setLogo(url);
    setError(null);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const website = String(data.get("website") ?? "").trim();
    if (!name) {
      setError("Enter a business name.");
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Enter an email address.");
      return;
    }
    if (website && !/^https?:\/\//i.test(website)) {
      setError("Enter a website starting with https://.");
      return;
    }
    const handle = (key: string) => String(data.get(key) ?? "").trim().replace(/^@/, "");
    setError(null);
    saveProfile({
      name,
      about: String(data.get("about") ?? "").trim(),
      phone: String(data.get("phone") ?? "").trim(),
      email,
      website,
      instagram: handle("instagram"),
      tiktok: handle("tiktok"),
      facebook: handle("facebook"),
      logoUrl: logo,
      tags,
      slug: profile.slug,
    });
  }

  return (
    <>
      <PageHead title="About" lede="Your name, photo, and how shoppers reach you." action={<StorefrontButton />} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h2>Business details</h2>
          </div>
          <form onSubmit={onSubmit} className="grid gap-4 p-4">
            <div className="grid gap-1.5">
              <Label htmlFor="profile-name">{editorCopy.name}</Label>
              <Input id="profile-name" name="name" required maxLength={90} defaultValue={profile.name} autoComplete="organization" />
              <p className="text-sm text-muted-foreground">The page address stays /vendors/{profile.slug}.</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-about">{editorCopy.about}</Label>
              <Textarea id="profile-about" name="about" maxLength={4000} rows={4} defaultValue={profile.about} />
            </div>
            <TagField initial={profile.tags} onChange={setTags} />
            <div className="grid gap-1.5">
              <Label htmlFor="profile-logo">{editorCopy.logo}</Label>
              <div className="flex flex-wrap items-center gap-3">
                <VendorPlate name={profile.name} logoUrl={logo} />
                <Input
                  id="profile-logo"
                  name="logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => onFile(event.target.files?.[0])}
                  className="max-w-full"
                />
              </div>
              {logo ? (
                <button type="button" className="w-fit text-sm font-medium text-primary underline underline-offset-4" onClick={() => setLogo(null)}>
                  Remove logo
                </button>
              ) : null}
              <p className="text-sm text-muted-foreground">Optional. JPG, PNG, or WebP up to 1 MB.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="profile-phone">{editorCopy.phone}</Label>
                <Input id="profile-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={profile.phone} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="profile-email">{editorCopy.email}</Label>
                <Input id="profile-email" name="email" type="email" autoComplete="email" maxLength={120} defaultValue={profile.email} />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">Shoppers see your phone and email.</p>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-website">{editorCopy.website}</Label>
              <Input id="profile-website" name="website" type="url" autoComplete="url" maxLength={200} defaultValue={profile.website} placeholder="https://" />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor="profile-instagram">{editorCopy.instagram}</Label>
                <Input id="profile-instagram" name="instagram" maxLength={80} defaultValue={profile.instagram} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="profile-tiktok">{editorCopy.tiktok}</Label>
                <Input id="profile-tiktok" name="tiktok" maxLength={80} defaultValue={profile.tiktok} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="profile-facebook">{editorCopy.facebook}</Label>
                <Input id="profile-facebook" name="facebook" maxLength={80} defaultValue={profile.facebook} />
              </div>
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className={cn(actionButton, "w-fit")}>
              Save
            </Button>
          </form>
        </section>
        <section className="border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2>What shoppers see</h2>
            <StatusChip label={state.published ? "Published" : "Draft"} tone={state.published ? "primary" : "neutral"} />
          </div>
          <div className="grid gap-3 p-4">
            <p className="text-base text-muted-foreground">{listingSentence(state)}</p>
            <p className="text-base text-muted-foreground">See your name, menu, and markets the way shoppers do.</p>
            <StorefrontButton />
          </div>
        </section>
      </div>
      <UpkeepForm />
    </>
  );
}

function SocialLine({ icon: Icon, children }: { icon: ComponentType<MarkProps>; children: string }) {
  return (
    <li className="flex items-center gap-2">
      <Icon size="row" className="shrink-0 text-primary" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

function StorefrontScreen() {
  const { state, go, open } = usePortal();
  const { profile } = state;
  const groups = orderedGroups(state.sections, state.products);
  const phone = profile.phone ? formatPhone(profile.phone) : "";
  const contact = [phone, profile.email, profile.website, profile.instagram, profile.tiktok, profile.facebook].some(Boolean);
  const badge = sellingBadge(state);
  return (
    <>
      <div className="mb-6">
        <BackControl />
        <p className="type-kicker mt-3 text-muted-foreground">Storefront preview</p>
        <p className="mt-2 text-base">{listingSentence(state)}</p>
        <section className="mt-4 bg-primary px-5 py-5 text-primary-foreground">
          <p className="type-kicker flex items-center gap-2">
            <GlyphMark glyph="bread-and-bakery" size="row" />
            Bread and bakery · Market vendor
          </p>
          <div className="mt-3 flex items-center gap-3">
            <VendorPlate name={profile.name} logoUrl={profile.logoUrl} tone="chalk" size="lg" />
            <h1 id="vendor-portal-heading" tabIndex={-1} className="outline-none break-words">
              {profile.name}
            </h1>
          </div>
          <p className="mt-3 max-w-prose text-base">{profile.about}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {state.markets[0] ? (
              <span className="stall-chip-sm inline-flex items-center bg-chalk px-2 py-0.5 text-sm font-medium text-board">
                {state.markets[0].name}
              </span>
            ) : null}
            <span className="stall-chip-sm inline-flex items-center bg-chalk px-2 py-0.5 text-sm font-medium text-board">
              {badge.label}
            </span>
          </div>
        </section>
        <NoticeLine />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2>Menu</h2>
        <TextAction onClick={() => go("products")}>Edit the menu</TextAction>
      </div>
      {groups.length ? (
        groups.map(([section, items]) => (
          <section key={section} className="mt-6">
            <h3>{section}</h3>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2">
              {items.map((item) => {
                const offered = item.sale && (item.pickup || item.preorder);
                return (
                  <li key={item.id} className="flex flex-col border border-border bg-card">
                    {item.photoUrl ? (
                      <LocalImage src={item.photoUrl} className="aspect-[4/3] w-full object-cover" />
                    ) : (
                      <span className="flex aspect-[4/3] items-center justify-center bg-secondary">
                        <StallEmblem src={null} name={item.name} category="bread-and-bakery" size="lg" />
                      </span>
                    )}
                    <div className="flex flex-1 flex-col gap-2 p-4">
                      <h3 className="break-words">{item.name}</h3>
                      <p className="type-nums">{item.priceCents == null ? "No price" : formatPrice(item.priceCents)}</p>
                      {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
                      {item.season || item.dietary.length ? (
                        <p className="text-sm text-muted-foreground">
                          {[item.season, item.dietary.map(tagLabel).join(", ")].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                      {offered ? (
                        <Button
                          type="button"
                          id={`shopper-${item.id}`}
                          variant="outline"
                          className={cn(actionButton, "mt-auto w-fit")}
                          onClick={() => open({ kind: "shopper", id: item.id, focusId: `shopper-${item.id}` })}
                        >
                          Preview pickup
                        </Button>
                      ) : (
                        <StatusChip label="Not for sale" tone="neutral" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        <div className="mt-4 border border-border bg-card px-4 py-6">
          <p className="text-base text-muted-foreground">No items yet. Add the first thing you sell.</p>
          <Button type="button" className={cn(actionButton, "mt-3")} onClick={() => go("products")}>
            {editorCopy.addItem}
          </Button>
        </div>
      )}
      <h2 className="mt-10">{editorCopy.markets}</h2>
      {state.markets.length ? (
        <ul className="mt-4 grid gap-4">
          {state.markets.map((market) => (
            <li key={market.id} className="border border-border bg-card">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-4">
                <StallEmblem src={null} name={market.name} kind="market" size="md" />
                <div className="min-w-0">
                  <h3 className="break-words">{market.name}</h3>
                  {market.booth ? <p className="mt-1 text-sm text-muted-foreground">{market.booth}</p> : null}
                </div>
              </div>
              <div className="border-t border-border">
                {marketDayRows(market).map((row) => (
                  <div key={row.day} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-2">
                    <span>{row.label}</span>
                    <span className="type-nums whitespace-nowrap">{row.hours}</span>
                  </div>
                ))}
              </div>
              {market.notes ? <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{market.notes}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-base text-muted-foreground">No market yet.</p>
      )}
      {contact ? (
        <>
          <h2 className="mt-10">Contact</h2>
          <ul className="mt-3 grid gap-2 text-base">
            {phone ? <li>{phone}</li> : null}
            {profile.email ? <li className="break-all">{profile.email}</li> : null}
            {profile.website ? (
              <SocialLine icon={GlobeMark}>{profile.website}</SocialLine>
            ) : null}
            {profile.instagram ? <SocialLine icon={InstagramMark}>{profile.instagram}</SocialLine> : null}
            {profile.tiktok ? <SocialLine icon={TikTokMark}>{profile.tiktok}</SocialLine> : null}
            {profile.facebook ? <SocialLine icon={FacebookMark}>{profile.facebook}</SocialLine> : null}
          </ul>
        </>
      ) : null}
    </>
  );
}

function Rail() {
  const { state, view, go } = usePortal();
  const fresh = countOrders(state.orders, "new");
  return (
    <aside className="border-b border-border md:sticky md:top-[var(--header-offset)] md:max-h-[calc(100vh-var(--header-offset))] md:self-start md:overflow-y-auto md:border-r md:border-b-0">
      <div className="flex items-center gap-3 px-4 py-4 md:pt-6">
        <VendorPlate name={state.profile.name} logoUrl={state.profile.logoUrl} />
        <div className="min-w-0">
          <p className="text-base font-medium break-words">{state.profile.name}</p>
          <p className="text-sm text-muted-foreground">Your page</p>
        </div>
      </div>
      <nav aria-label="Vendor workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
        {NAV.map((item) => {
          const Icon = item.icon;
          const current = item.view === "profile" ? view === "profile" || view === "updates" : view === item.view;
          return (
            <button
              key={item.view}
              id={`nav-${item.view}`}
              type="button"
              aria-current={current ? "page" : undefined}
              onClick={() => go(item.view)}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-2 px-3 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:w-full",
                current
                  ? "bg-secondary shadow-[inset_0_-3px_0_0_var(--primary)] md:shadow-[inset_3px_0_0_0_var(--primary)]"
                  : "hover:bg-secondary",
              )}
            >
              <Icon size="row" className="shrink-0 text-primary" />
              {item.label}
              {item.view === "orders" && fresh > 0 ? (
                <span className="stall-chip-sm type-nums ml-1 inline-flex min-w-6 justify-center bg-stamp px-1.5 text-sm text-receipt md:ml-auto">
                  {fresh}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

function Workspace() {
  const { view } = usePortal();
  const skipFocus = useRef(true);
  useEffect(() => {
    if (skipFocus.current) {
      skipFocus.current = false;
      if (view === "updates") document.getElementById("who-keeps-this")?.scrollIntoView({ block: "start" });
      return;
    }
    const target = view === "updates" ? "who-keeps-this-heading" : "vendor-portal-heading";
    document.getElementById(target)?.focus();
  }, [view]);
  return (
    <div className="mx-auto w-full max-w-6xl md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start">
      <Rail />
      <main id="vendor-portal-main" className="min-w-0 px-4 py-6 sm:px-6">
        {view === "today" ? <TodayScreen /> : null}
        {view === "orders" ? <OrdersScreen /> : null}
        {view === "products" ? <ProductsScreen /> : null}
        {view === "markets" ? <MarketsScreen /> : null}
        {view === "payments" ? <PaymentsScreen /> : null}
        {view === "profile" || view === "updates" ? <ProfileScreen /> : null}
        {view === "storefront" ? <StorefrontScreen /> : null}
      </main>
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

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3">
      <dt className="text-sm text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-base">{children}</dd>
    </div>
  );
}

function OrderDialog({ id }: { id: string }) {
  const { state, open, close, commit, go } = usePortal();
  const order = state.orders.find((item) => item.id === id);
  if (!order) {
    return (
      <DialogFrame title="Order" label="That order isn’t here.">
        <div className="px-4 py-4">
          <p>That order isn’t here.</p>
        </div>
      </DialogFrame>
    );
  }
  const status = orderStatusCopy(order.status);
  const market = state.markets[0];
  const fee = serviceFeeCents(order.totalCents);
  const needsTime = order.status === "new" && order.method === "preorder" && !order.time;
  const focusId = `order-row-${order.id}`;

  function setStatus(next: OrderStatus, message: string) {
    commit(
      (current) => ({
        ...current,
        orders: current.orders.map((item) => (item.id === id ? { ...item, status: next } : item)),
      }),
      message,
    );
    close();
  }

  return (
    <DialogFrame title={`Order #${order.id}`} label={`${order.buyer}, ${status.label}`}>
      <div className="grid gap-4 px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3>{order.buyer}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {order.qty} × {order.item}
            </p>
          </div>
          <StatusChip label={status.label} tone={status.tone} />
        </div>
        {order.status === "new" && order.deadline ? (
          <div className="border border-border border-l-4 border-l-stamp px-3 py-3">
            <p className="text-base font-medium">Confirm by {order.deadline}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              If you don’t confirm within 24 hours, the order is cancelled and the shopper gets a full refund.
            </p>
          </div>
        ) : null}
        {order.email ? (
          <p className="text-sm text-muted-foreground">{order.email}</p>
        ) : null}
        {order.note ? (
          <div className="border border-border border-l-4 border-l-primary px-3 py-3">
            <p className="text-base font-medium">Shopper note</p>
            <p className="mt-1 text-sm text-muted-foreground">{order.note}</p>
          </div>
        ) : null}
        <dl className="grid gap-3">
          <Fact term="Market">{market?.name ?? "No market yet"}</Fact>
          <Fact term="Order">{fulfillmentCopy(order.method)}</Fact>
          <Fact term="Pickup time">
            <span className="type-nums">{order.time || "Choose a time"}</span>
          </Fact>
          <Fact term="Subtotal">
            <span className="type-nums">{formatPrice(order.totalCents)}</span>
          </Fact>
          <Fact term="Service fee">
            <span className="type-nums">{formatPrice(fee)}</span>
          </Fact>
          <Fact term="Total">
            <span className="type-nums">{formatPrice(order.totalCents + fee)}</span>
          </Fact>
        </dl>
        <p className="text-sm text-muted-foreground">Toronto time.</p>
        {needsTime ? (
          <p className="text-sm text-muted-foreground">Choose a pickup time during market hours before you confirm.</p>
        ) : null}
        {order.status === "confirmed" || order.status === "ready" ? (
          <p className="text-sm text-muted-foreground">If it’s still here at closing, it counts as picked up.</p>
        ) : null}
        {order.status === "refund" ? <p className="text-sm text-muted-foreground">The refund is on its way.</p> : null}
        {order.status === "refunded" ? <p className="text-sm text-muted-foreground">The refund is done.</p> : null}
        {order.status === "cancelled" ? <p className="text-sm text-muted-foreground">This order was cancelled.</p> : null}
        {order.status === "collected" ? <p className="text-sm text-muted-foreground">They picked this up.</p> : null}
        {order.status === "disputed" ? (
          <p className="text-sm text-muted-foreground">This payment is under review. Answer it on Payments.</p>
        ) : null}
        {order.status === "reserved" ? (
          <p className="text-sm text-muted-foreground">Alcohol is reserved. The shopper pays at the stall and shows ID.</p>
        ) : null}
        {order.status === "partial" ? <p className="text-sm text-muted-foreground">Part of this order has been refunded.</p> : null}
        {order.status === "pending" ? <p className="text-sm text-muted-foreground">Waiting for payment.</p> : null}
        {order.status === "expired" ? <p className="text-sm text-muted-foreground">This order was not paid.</p> : null}
        <div className="flex flex-wrap gap-2">
          {needsTime ? (
            <Button type="button" className={actionButton} onClick={() => open({ kind: "pickup", id, focusId })}>
              Choose pickup time
            </Button>
          ) : null}
          {order.status === "new" && !needsTime ? (
            <Button type="button" className={actionButton} onClick={() => setStatus("confirmed", "Order confirmed.")}>
              Confirm
            </Button>
          ) : null}
          {order.status === "new" ? (
            <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "decline", id, focusId })}>
              Decline
            </Button>
          ) : null}
          {order.status === "confirmed" ? (
            <Button type="button" className={actionButton} onClick={() => setStatus("ready", "Marked ready for pickup.")}>
              Mark ready
            </Button>
          ) : null}
          {order.status === "ready" ? (
            <Button type="button" className={actionButton} onClick={() => setStatus("collected", "Marked as picked up.")}>
              Mark picked up
            </Button>
          ) : null}
          {order.status === "confirmed" || order.status === "ready" || order.status === "collected" || order.status === "partial" ? (
            <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "refund", id, focusId })}>
              Refund options
            </Button>
          ) : null}
          {order.status === "reserved" ? (
            <Button type="button" variant="outline" className={actionButton} onClick={() => setStatus("cancelled", "Reservation cancelled.")}>
              Cancel reservation
            </Button>
          ) : null}
          {order.status === "disputed" ? (
            <Button
              type="button"
              variant="outline"
              className={actionButton}
              onClick={() => {
                go("payments");
                close();
              }}
            >
              Go to Payments
            </Button>
          ) : null}
        </div>
      </div>
    </DialogFrame>
  );
}

function PickupDialog({ id }: { id: string }) {
  const { state, open, commit } = usePortal();
  const market = state.markets[0];
  const slots = market ? pickupSlots(market) : [];
  const [error, setError] = useState<string | null>(null);
  const focusId = `order-row-${id}`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const time = new FormData(event.currentTarget).get("time");
    if (typeof time !== "string" || !slots.includes(time)) {
      setError("Choose a pickup time during this market’s hours.");
      return;
    }
    commit(
      (current) => ({
        ...current,
        orders: current.orders.map((order) => (order.id === id ? { ...order, time } : order)),
      }),
      "Pickup time saved.",
    );
    open({ kind: "order", id, focusId });
  }

  return (
    <DialogFrame title="Choose a pickup time" label="Pickup time during market hours">
      <form onSubmit={onSubmit} className="grid gap-4 px-4 py-4">
        <p className="text-base">{market ? market.name : "Add a market before choosing a time."}</p>
        <fieldset className="grid gap-2" disabled={!slots.length}>
          <legend className="text-sm font-medium">Pickup time</legend>
          {slots.map((slot) => (
            <label key={slot} className="flex items-baseline gap-2 text-base">
              <input type="radio" name="time" value={slot} required className="accent-primary" />
              <span className="type-nums">{slot}</span>
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-muted-foreground">Toronto time.</p>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={actionButton} disabled={!slots.length}>
            Save pickup time
          </Button>
          <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "order", id, focusId })}>
            Back to order
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

function DeclineDialog({ id }: { id: string }) {
  const { state, open, commit, close } = usePortal();
  const order = state.orders.find((item) => item.id === id);
  const focusId = `order-row-${id}`;
  if (!order) return null;
  return (
    <DialogFrame title={`Decline order #${order.id}`} label="Decline this order">
      <div className="grid gap-4 px-4 py-4">
        <p>The shopper receives a refund and this order closes.</p>
        <p className="text-base font-medium">
          {order.buyer} · <span className="type-nums">{formatPrice(order.totalCents)}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className={actionButton}
            onClick={() => {
              commit(
                (current) => ({
                  ...current,
                  orders: current.orders.map((item) => (item.id === id ? { ...item, status: "cancelled" } : item)),
                }),
                "Order declined.",
              );
              close();
            }}
          >
            Decline
          </Button>
          <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "order", id, focusId })}>
            Back to order
          </Button>
        </div>
      </div>
    </DialogFrame>
  );
}

function RefundDialog({ id }: { id: string }) {
  const { state, open, commit, close } = usePortal();
  const order = state.orders.find((item) => item.id === id);
  const [error, setError] = useState<string | null>(null);
  const focusId = `order-row-${id}`;
  if (!order) return null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    if (reason !== "shopper" && reason !== "vendor") {
      setError("Choose a reason.");
      return;
    }
    commit(
      (current) => ({
        ...current,
        orders: current.orders.map((item) => (item.id === id ? { ...item, status: "refund" } : item)),
      }),
      reason === "vendor"
        ? `Refund requested. The ${SITE_NAME} fee comes back to you.`
        : `Refund requested. The ${SITE_NAME} fee stays.`,
    );
    close();
  }

  return (
    <DialogFrame title={`Refund order #${order.id}`} label="Choose why this order is being refunded">
      <form onSubmit={onSubmit} className="grid gap-4 px-4 py-4">
        <p className="text-base font-medium">
          {order.buyer} · <span className="type-nums">{formatPrice(order.totalCents)}</span>
        </p>
        <fieldset className="grid gap-3">
          <legend className="text-sm font-medium">Why is this order being refunded?</legend>
          <label className="flex items-baseline gap-2 text-sm">
            <input type="radio" name="reason" value="shopper" required className="accent-primary" />
            <span>
              The shopper asked for this
              <span className="block text-muted-foreground">The {SITE_NAME} fee stays.</span>
            </span>
          </label>
          <label className="flex items-baseline gap-2 text-sm">
            <input type="radio" name="reason" value="vendor" className="accent-primary" />
            <span>
              I’m cancelling this order
              <span className="block text-muted-foreground">The {SITE_NAME} fee comes back to you.</span>
            </span>
          </label>
        </fieldset>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" className={actionButton}>
            Request the refund
          </Button>
          <Button type="button" variant="outline" className={actionButton} onClick={() => open({ kind: "order", id, focusId })}>
            Back to order
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

function ProductDialog({ id }: { id: string | null }) {
  const { state, commit, close, trackBlob } = usePortal();
  const existing = id ? state.products.find((item) => item.id === id) : undefined;
  const [photo, setPhoto] = useState(existing?.photoUrl ?? null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const sections = [...new Set(state.products.map((item) => item.section.trim()).filter(Boolean))];

  function onFile(file: File | undefined) {
    if (!file || file.size === 0) return;
    const url = readImageFile(file);
    if (!url) {
      setError("Choose a JPG, PNG, or WebP image up to 1 MB.");
      return;
    }
    trackBlob(url);
    setPhoto(url);
    setError(null);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name) {
      setError("Enter an item name.");
      return;
    }
    const sale = data.get("sale") === "on";
    const pickup = data.get("pickup") === "on";
    const preorder = data.get("preorder") === "on";
    const price = centsFromInput(String(data.get("price") ?? ""));
    if (price === "bad") {
      setError("Enter a price in dollars, such as 10.00.");
      return;
    }
    if (sale && (price == null || price < 100 || (!pickup && !preorder))) {
      setError("Set a price of at least $1.00 and choose pickup or preorder to offer this item for sale.");
      return;
    }
    const next: MockProduct = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      priceCents: price,
      section: String(data.get("section") ?? "").trim(),
      sale,
      pickup,
      preorder,
      alcohol: data.get("alcohol") === "on",
      description: String(data.get("description") ?? "").trim(),
      terms: String(data.get("terms") ?? "").trim(),
      season: String(data.get("season") ?? "").trim(),
      dietary: String(data.get("dietary") ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      photoUrl: photo,
    };
    commit(
      (current) => ({
        ...current,
        products: existing
          ? current.products.map((item) => (item.id === existing.id ? next : item))
          : [...current.products, next],
      }),
      existing ? "Item saved." : "Item added.",
    );
    close();
  }

  return (
    <DialogFrame title={existing ? "Edit item" : "Add item"} label="Item name, price, and pickup">
      {removing && existing ? (
        <div className="grid gap-4 px-4 py-4">
          <p>Remove {existing.name} from the menu?</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className={actionButton}
              onClick={() => {
                commit(
                  (current) => ({ ...current, products: current.products.filter((item) => item.id !== existing.id) }),
                  "Item removed.",
                );
                close();
              }}
            >
              Remove item
            </Button>
            <Button type="button" variant="outline" className={actionButton} onClick={() => setRemoving(false)}>
              Keep item
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4 px-4 py-4">
          <div className="grid gap-1.5">
            <Label htmlFor="product-name">{editorCopy.item}</Label>
            <Input id="product-name" name="name" required maxLength={120} defaultValue={existing?.name ?? ""} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="product-price">{editorCopy.price}</Label>
              <Input
                id="product-price"
                name="price"
                inputMode="decimal"
                defaultValue={dollarsInput(existing?.priceCents ?? null)}
                placeholder="10.00"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="product-season">{editorCopy.season}</Label>
              <Input id="product-season" name="season" maxLength={120} defaultValue={existing?.season ?? ""} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="product-section">Menu section</Label>
              <Input id="product-section" name="section" maxLength={60} defaultValue={existing?.section ?? ""} list="product-sections" placeholder="Bread" />
              <datalist id="product-sections">
                {sections.map((section) => (
                  <option key={section} value={section} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="product-dietary">{editorCopy.dietary}</Label>
            <Input
              id="product-dietary"
              name="dietary"
              placeholder="vegan, gluten-free"
              defaultValue={existing?.dietary.join(", ") ?? ""}
            />
            <p className="text-sm text-muted-foreground">Shoppers see these on your page. Use tags that match the food.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="product-description">{editorCopy.descriptionField}</Label>
            <Textarea id="product-description" name="description" maxLength={4000} rows={3} defaultValue={existing?.description ?? ""} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="product-photo">Photo</Label>
            {photo ? <LocalImage src={photo} className="size-16 object-cover" /> : null}
            <Input id="product-photo" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => onFile(event.target.files?.[0])} />
            <p className="text-sm text-muted-foreground">Optional. JPG, PNG, or WebP up to 1 MB.</p>
          </div>
          <fieldset className="grid gap-3">
            <legend className="text-sm font-medium">Selling</legend>
            <label className="flex items-baseline gap-2 text-sm">
              <input type="checkbox" name="sale" defaultChecked={existing?.sale ?? false} className="accent-primary" />
              <span>Offer this item for sale</span>
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-baseline gap-2 text-sm">
                <input type="checkbox" name="pickup" defaultChecked={existing?.pickup ?? false} className="accent-primary" />
                <span>Pickup</span>
              </label>
              <label className="flex items-baseline gap-2 text-sm">
                <input type="checkbox" name="preorder" defaultChecked={existing?.preorder ?? false} className="accent-primary" />
                <span>Preorder</span>
              </label>
            </div>
            <label className="flex items-baseline gap-2 text-sm">
              <input type="checkbox" name="alcohol" defaultChecked={existing?.alcohol ?? false} className="accent-primary" />
              <span>Contains alcohol. Shoppers reserve it, pay you at the stall, and show ID.</span>
            </label>
            <p className="text-sm text-muted-foreground">A sale needs a price of at least $1.00, and pickup or preorder. Shoppers pay you.</p>
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor="product-terms">{editorCopy.terms}</Label>
            <Textarea id="product-terms" name="terms" maxLength={4000} rows={3} defaultValue={existing?.terms ?? ""} />
            <p className="text-sm text-muted-foreground">Shoppers see this before they pay.</p>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className={actionButton}>
              Save item
            </Button>
            {existing ? (
              <Button type="button" variant="outline" className={actionButton} onClick={() => setRemoving(true)}>
                Remove item
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </DialogFrame>
  );
}

function MarketDialog({ id }: { id: string | null }) {
  const { state, commit, close } = usePortal();
  const existing = id ? state.markets.find((market) => market.id === id) : undefined;
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(existing?.name ?? "");
  const [days, setDays] = useState<number[]>(existing?.days ?? []);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const directory = directoryMarket(selected);
  const taken = new Set(state.markets.filter((market) => market.id !== existing?.id).map((market) => market.name));
  const needle = query.trim().toLowerCase();
  const matches = DIRECTORY.filter((market) => market.name.toLowerCase().includes(needle));

  function choose(market: DirectoryMarket) {
    setSelected(market.name);
    setDays([]);
    setError(null);
  }

  function toggleDay(day: number) {
    setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!directory) {
      setError("Choose a market.");
      return;
    }
    if (!days.length) {
      setError("Choose at least one day.");
      return;
    }
    if (taken.has(directory.name)) {
      setError("That market is already on your list.");
      return;
    }
    const data = new FormData(event.currentTarget);
    const next: MockMarket = {
      id: existing?.id ?? crypto.randomUUID(),
      name: directory.name,
      days: [...days].sort((a, b) => a - b),
      booth: String(data.get("booth") ?? "").trim(),
      notes: String(data.get("notes") ?? "").trim(),
    };
    commit(
      (current) => ({
        ...current,
        markets: existing
          ? current.markets.map((market) => (market.id === existing.id ? next : market))
          : [...current.markets, next],
      }),
      existing ? "Market saved." : "Market added.",
    );
    close();
  }

  if (removing && existing) {
    return (
      <DialogFrame title="Remove market" label={`Remove ${existing.name}`}>
        <div className="grid gap-4 px-4 py-4">
          <p>Remove {existing.name} from your page?</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className={actionButton}
              onClick={() => {
                commit(
                  (current) => ({
                    ...current,
                    markets: current.markets.filter((market) => market.id !== existing.id),
                  }),
                  state.markets.length === 1 && !state.staysWithoutHall
                    ? "Market removed. Your page stays hidden until you add one."
                    : "Market removed.",
                );
                close();
              }}
            >
              Remove market
            </Button>
            <Button type="button" variant="outline" className={actionButton} onClick={() => setRemoving(false)}>
              Keep market
            </Button>
          </div>
        </div>
      </DialogFrame>
    );
  }

  return (
    <DialogFrame title={existing ? "Edit market" : "Add a market"} label="Choose a market and the days you attend">
      <form onSubmit={onSubmit} className="grid gap-4 px-4 py-4">
        {existing ? (
          <p className="text-base font-medium">{existing.name}</p>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="market-search">Find a market</Label>
            <Input id="market-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Wychwood, Withrow, St. Lawrence…" />
            <ul className="divide-y divide-border border border-border">
              {matches.map((market) => {
                const disabled = taken.has(market.name);
                return (
                  <li key={market.name}>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected === market.name}
                      onClick={() => choose(market)}
                      className={cn(
                        "w-full px-3 py-2 text-left text-base hover:bg-secondary disabled:text-muted-foreground",
                        selected === market.name && "bg-secondary",
                      )}
                    >
                      {market.name}
                      {disabled ? <span className="mt-1 block text-sm text-muted-foreground">Already added</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {directory ? (
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Days at this market</legend>
            {directory.sessions.map((session) => (
              <label key={session.weekday} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 text-base">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={days.includes(session.weekday)}
                  onChange={() => toggleDay(session.weekday)}
                />
                <span>{WEEKDAYS[session.weekday]}</span>
                <span className="type-nums whitespace-nowrap">{formatHours(session.opens, session.closes)}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <div className="grid gap-1.5">
          <Label htmlFor="market-booth">Stall or pickup location</Label>
          <Input id="market-booth" name="booth" maxLength={100} defaultValue={existing?.booth ?? ""} placeholder="Stall 14, inside the main barn" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="market-notes">Pickup directions</Label>
          <Textarea id="market-notes" name="notes" maxLength={400} rows={3} defaultValue={existing?.notes ?? ""} />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={actionButton}>
            Save market
          </Button>
          {existing ? (
            <Button type="button" variant="outline" className={actionButton} onClick={() => setRemoving(true)}>
              Remove market
            </Button>
          ) : null}
        </div>
      </form>
    </DialogFrame>
  );
}

function PauseDialog() {
  const { state, commit, close } = usePortal();
  const paused = state.paused;
  return (
    <DialogFrame title={paused ? "Resume online pickup?" : "Pause online pickup today?"} label="Pickup for today">
      <div className="grid gap-4 px-4 py-4">
        <p>
          {paused
            ? "Shoppers can place new pickup orders again."
            : "Shoppers will see that pickup is paused for today. Orders you already have stay here."}
        </p>
        <Button
          type="button"
          className={cn(actionButton, "w-fit")}
          onClick={() => {
            commit((current) => ({ ...current, paused: !paused }), paused ? "Pickup resumed." : "Pickup paused for today.");
            close();
          }}
        >
          {paused ? "Resume pickup" : "Pause pickup today"}
        </Button>
      </div>
    </DialogFrame>
  );
}

function StripeDialog() {
  const { commit, close } = usePortal();
  return (
    <DialogFrame title="Set up payments" label="Stripe asks for identity and a bank account">
      <div className="grid gap-4 px-4 py-4">
        <p>
          Stripe, not {SITE_NAME}, asks for your identity and bank account. You’ll come back here while Stripe checks them. {SITE_NAME} does not see the bank account number or the identity document.
        </p>
        <Button
          type="button"
          className={cn(actionButton, "w-fit")}
          onClick={() => {
            commit((current) => ({ ...current, payment: "checking" }), "Stripe is still checking.");
            close();
          }}
        >
          Continue to Stripe
        </Button>
      </div>
    </DialogFrame>
  );
}

function DashboardDialog() {
  const { state, close } = usePortal();
  return (
    <DialogFrame title="Your Stripe account" label="When the money arrives">
      <div className="grid gap-4 px-4 py-4">
        <p>
          {state.payoutsActive
            ? "Bank deposits are on. Stripe sends the money to your bank each day, 7 days after the charge."
            : "Bank deposits aren’t on yet. Once they are, Stripe sends the money to your bank each day, 7 days after the charge."}
        </p>
        <p className="text-sm text-muted-foreground">Card payments are on. A dispute shows on the order and on Payments.</p>
        <Button type="button" variant="outline" className={cn(actionButton, "w-fit")} onClick={close}>
          Back to Payments
        </Button>
      </div>
    </DialogFrame>
  );
}

function ShopperDialog({ id }: { id: string }) {
  const { state } = usePortal();
  const item = state.products.find((product) => product.id === id);
  const market = state.markets[0];
  if (!item) return null;
  const options = [item.pickup ? "Pickup" : null, item.preorder ? "Preorder" : null].filter(Boolean).join(" or ");
  return (
    <DialogFrame title="What a shopper sees" label={item.name}>
      <div className="grid gap-4 px-4 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="break-words">{item.name}</h3>
          <p className="type-nums">{item.priceCents == null ? "No price" : formatPrice(item.priceCents)}</p>
        </div>
        <p className="text-sm text-muted-foreground">{state.profile.name}</p>
        <dl className="grid gap-3">
          <Fact term="Market">{market?.name ?? "No market yet"}</Fact>
          <Fact term="Options">{options || "None"}</Fact>
          <Fact term="At the stall">{market?.booth || "Add where to find you."}</Fact>
        </dl>
        {item.alcohol ? (
          <p className="text-sm text-muted-foreground">Alcohol is reserved. The shopper pays at the stall and shows ID.</p>
        ) : (
          <p className="text-sm text-muted-foreground">A shopper chooses a pickup option and sees the full total before payment.</p>
        )}
        {item.terms ? <p>{item.terms}</p> : null}
      </div>
    </DialogFrame>
  );
}

function DialogSwitch({ dialog }: { dialog: DialogRequest }) {
  const key = "id" in dialog ? `${dialog.kind}-${dialog.id ?? "new"}` : dialog.kind;
  switch (dialog.kind) {
    case "order":
      return <OrderDialog key={key} id={dialog.id} />;
    case "pickup":
      return <PickupDialog key={key} id={dialog.id} />;
    case "decline":
      return <DeclineDialog key={key} id={dialog.id} />;
    case "refund":
      return <RefundDialog key={key} id={dialog.id} />;
    case "product":
      return <ProductDialog key={key} id={dialog.id} />;
    case "market":
      return <MarketDialog key={key} id={dialog.id} />;
    case "pause":
      return <PauseDialog key={key} />;
    case "stripe":
      return <StripeDialog key={key} />;
    case "dashboard":
      return <DashboardDialog key={key} />;
    case "shopper":
      return <ShopperDialog key={key} id={dialog.id} />;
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

export function VendorPortalMock({ scene }: { scene: Scene }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = parseView(searchParams.get("view"));
  const [state, setState] = useState<MockState>(() => createFixture(scene));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [orderQuery, setOrderQuery] = useState("");
  const [productFilter, setProductFilter] = useState<ProductFilter>("all");
  const [productQuery, setProductQuery] = useState("");
  const dialogRef = useRef<DialogRequest | null>(null);
  const returnView = useRef<View>("today");
  const blobs = useRef<Set<string>>(new Set());

  useEffect(() => {
    dialogRef.current = dialog;
  }, [dialog]);

  useEffect(() => {
    writeVendorPreview(state);
  }, [state]);

  useEffect(() => {
    const urls = blobs.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);

  function trackBlob(url: string | null) {
    if (url?.startsWith("blob:")) blobs.current.add(url);
  }

  function close() {
    const current = dialogRef.current;
    if (!current) return;
    dialogRef.current = null;
    setDialog(null);
    restoreFocus(current.focusId);
  }

  function open(next: DialogRequest) {
    dialogRef.current = next;
    setDialog(next);
  }

  function goScene(next: Scene) {
    router.push(next === "day" ? "/preview/vendor-portal" : `/preview/vendor-portal?scene=${next}`);
  }

  function go(next: View) {
    if (next === "storefront" && view !== "storefront") returnView.current = view;
    const params = new URLSearchParams(searchParams.toString());
    if (scene !== "day") params.set("scene", scene);
    else params.delete("scene");
    if (next === "today") params.delete("view");
    else params.set("view", next);
    const query = params.toString();
    router.replace(query ? `/preview/vendor-portal?${query}` : "/preview/vendor-portal", { scroll: false });
    setNotice(null);
    if (dialogRef.current) {
      dialogRef.current = null;
      setDialog(null);
    }
  }

  function back() {
    go(returnView.current === "storefront" ? "today" : returnView.current);
  }

  function commit(recipe: (current: MockState) => MockState, message?: string) {
    setState(recipe);
    if (message) setNotice({ tone: "ok", text: message });
  }

  function setPublished(published: boolean) {
    if (published && state.markets.length === 0 && !state.staysWithoutHall) {
      setNotice({ tone: "alert", text: "Add a market before your page can go on the site." });
      return;
    }
    commit((current) => ({ ...current, published }), published ? "Your page is on the site." : "This is a draft. Shoppers can’t see your page yet.");
  }

  function saveProfile(profile: MockProfile) {
    commit((current) => ({ ...current, profile }), "Saved.");
  }

  function openOrders(filter: OrderFilter) {
    setOrderFilter(filter);
    setOrderQuery("");
    go("orders");
  }

  const api: PortalApi = {
    state,
    notice,
    view,
    go,
    back,
    open,
    close,
    commit,
    trackBlob,
    orderFilter,
    setOrderFilter,
    orderQuery,
    setOrderQuery,
    productFilter,
    setProductFilter,
    productQuery,
    setProductQuery,
    openOrders,
    setPublished,
    saveProfile,
    goScene,
  };

  return (
    <PortalContext.Provider value={api}>
      {scene === "signed-out" ? <SignedOutScreen /> : null}
      {scene === "listings" ? <ListingsScreen /> : null}
      {scene === "rejected" ? <RejectedScreen /> : null}
      {scene === "access" ? <AccessScreen /> : null}
      {scene === "unavailable" ? <UnavailableScreen /> : null}
      {scene === "claim" ? <ClaimScreen /> : null}
      {ENTRY_SCENES.includes(scene) ? null : <Workspace />}
      <PortalDialog dialog={dialog} close={close} />
    </PortalContext.Provider>
  );
}
