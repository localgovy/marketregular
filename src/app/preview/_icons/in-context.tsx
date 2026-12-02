"use client";

import type { ReactNode } from "react";
import { SiteWordmark } from "@/components/site-mark";
import { cn } from "@/lib/utils";
import { FAMILIES, FamilyIcon, type PlateMode } from "./kit";
import { LABEL } from "./inventory";
import type { FamilyId } from "./types";

function I({
  f,
  n,
  s = 16,
  plates,
  className,
}: {
  f: FamilyId;
  n: string;
  s?: number;
  plates?: PlateMode;
  className?: string;
}) {
  return <FamilyIcon family={f} name={n} size={s} plates={plates} className={cn("shrink-0", className)} />;
}

/** One surface, drawn once per family. */
function Row({ title, note, children }: { title: string; note: string; children: (f: FamilyId) => ReactNode }) {
  return (
    <div className="border-t border-border pt-6">
      <h3>{title}</h3>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{note}</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {FAMILIES.map((family) => (
          <div key={family.id} className="min-w-0">
            <p className="mb-2 text-sm font-medium text-muted-foreground">
              {family.letter} · {family.name}
            </p>
            {children(family.id)}
          </div>
        ))}
      </div>
    </div>
  );
}

function HeaderSlab({ f }: { f: FamilyId }) {
  const nav: [string, string][] = [
    ["calendar", "Calendar"],
    ["markets", "Markets"],
    ["products", "Products"],
    ["blog", "Blog"],
    ["save", "Saved"],
  ];
  return (
    <div className="bg-board px-4 py-3 text-chalk">
      <div className="flex items-center justify-between gap-3">
        <SiteWordmark />
        <span className="inline-flex items-center gap-1.5 text-sm font-medium">
          <I f={f} n="account" />
          Account
        </span>
      </div>
      <nav className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
        {nav.map(([key, label]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <I f={f} n={key} />
            {label}
          </span>
        ))}
      </nav>
      <div className="mt-3 flex h-10 items-center gap-2 rounded-md bg-card px-3 text-muted-foreground">
        <I f={f} n="search" s={18} className="text-foreground" />
        <span className="text-sm">Search eggs, bread or a market</span>
      </div>
    </div>
  );
}

function VendorTop({ f }: { f: FamilyId }) {
  return (
    <div className="bg-background py-1">
      <div className="flex items-center gap-2">
        <span className="-ml-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-foreground/[0.06]">
          <I f={f} n="back" s={20} />
        </span>
        <div className="min-w-0">
          <p className="type-kicker text-muted-foreground">Vendor</p>
          <h3>Fieldstone Bakehouse</h3>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <span className="stall-chip-sm inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
          <I f={f} n="bread-and-bakery" s={14} className="text-primary-foreground" />
          Bread and bakery
        </span>
        <span className="stall-chip-sm inline-flex items-center gap-1.5 bg-card px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-border">
          <I f={f} n="pies-and-sweets" s={14} className="text-primary" />
          Pies and sweets
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-card px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-border">
          <I f={f} n="markets" s={14} className="text-primary" />
          Wychwood Barns
        </span>
        <span className="stall-chip-sm inline-flex items-center gap-1.5 bg-stamp px-3 py-1 text-sm font-medium text-chalk">
          <I f={f} n="open" s={14} className="text-chalk" />
          Selling today
        </span>
      </div>
    </div>
  );
}

const BREADS: [string, string][] = [
  ["Country sourdough", "$9"],
  ["Seeded rye", "$10"],
  ["Butter croissant", "$4.50"],
];
const PIES: [string, string][] = [
  ["Butter tarts, box of 6", "$15"],
  ["Apple pie", "$24"],
];

function MenuSection({ f, icon, title, rows }: { f: FamilyId; icon: string; title: string; rows: [string, string][] }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <I f={f} n={icon} className="text-primary" />
          <h3 className="text-base">{title}</h3>
        </div>
        <span className="type-nums text-sm text-muted-foreground">{rows.length} items</span>
      </div>
      <ul className="mt-2.5 bg-receipt shadow-[inset_3px_0_0_var(--primary)] ring-1 ring-border">
        {rows.map(([name, price], i) => (
          <li
            key={name}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-2 text-sm",
              i < rows.length - 1 && "border-b border-border",
            )}
          >
            <span>{name}</span>
            <span className="type-nums whitespace-nowrap">{price}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VendorPanels({ f }: { f: FamilyId }) {
  return (
    <div className="space-y-3">
      <div className="bg-card ring-1 ring-border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-receipt px-4 py-3">
          <div className="flex items-center gap-2">
            <I f={f} n="products" className="text-primary" />
            <p className="type-kicker font-medium text-foreground">Products and markets</p>
          </div>
          <span className="stall-chip-sm bg-stamp px-2.5 py-0.5 text-sm font-medium text-chalk">Updated today</span>
        </div>
        <div className="space-y-4 px-4 py-4">
          <MenuSection f={f} icon="bread-and-bakery" title="Breads" rows={BREADS} />
          <MenuSection f={f} icon="pies-and-sweets" title="Pies and tarts" rows={PIES} />
        </div>
      </div>
      <div className="bg-card ring-1 ring-border">
        <div className="flex items-center justify-between gap-2 border-b border-black/15 bg-primary px-4 py-3.5 text-primary-foreground">
          <div className="flex items-center gap-2">
            <I f={f} n="pin" className="text-primary-foreground" />
            <h2 className="text-xl text-primary-foreground">Where</h2>
          </div>
          <span className="stall-chip-sm type-nums bg-board/80 px-2.5 py-0.5 text-sm font-medium text-chalk">3 markets</span>
        </div>
        <ul>
          {[
            ["Wychwood Barns", "Sat", "8 AM–12:30 PM"],
            ["Evergreen Brick Works", "Sat", "8 AM–1 PM"],
            ["Dufferin Grove", "Thu", "3–7 PM"],
          ].map(([name, day, hours], i) => (
            <li
              key={name}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-sm",
                i < 2 && "border-b border-border",
              )}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <I f={f} n="markets" className="text-primary" />
                {name}
              </span>
              <span className="type-nums whitespace-nowrap text-muted-foreground">
                {day} {hours}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Emblem({ f, n, size = 44 }: { f: FamilyId; n: string; size?: number }) {
  if (f === "plate") {
    return <I f={f} n={n} s={size} plates="on" className="text-board" />;
  }
  return (
    <span
      className="stall-chip-sm flex shrink-0 items-center justify-center bg-board text-chalk"
      style={{ width: size, height: size }}
    >
      <I f={f} n={n} s={Math.round(size * 0.55)} />
    </span>
  );
}

function MarketCard({ f }: { f: FamilyId }) {
  const amenities = ["indoor", "year-round", "transit", "accessible", "card", "cash"];
  return (
    <article className="bg-card p-4 ring-1 ring-border">
      <div className="flex items-start gap-3">
        <Emblem f={f} n="indoor" />
        <div className="min-w-0 flex-1">
          <h3 className="type-column">Wychwood Barns</h3>
          <p className="text-sm text-muted-foreground">Christie Pits · Saturdays</p>
        </div>
        <span className="stall-chip-sm relative inline-flex h-8 shrink-0 items-center gap-1.5 bg-foreground/45 px-2.5 text-sm font-medium text-muted-foreground">
          <span aria-hidden className="stall-chip-fill" />
          <I f={f} n="save" s={14} className="relative text-foreground" />
          <span className="relative">Save</span>
        </span>
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <I f={f} n="clock" className="text-primary" />
          Today
        </span>
        <span className="type-nums whitespace-nowrap">8 AM–12:30 PM</span>
        <span className="inline-flex items-center gap-1.5">
          <I f={f} n="pin" className="text-primary" />
          601 Christie St
        </span>
        <span className="type-nums whitespace-nowrap text-muted-foreground">1.2 km</span>
      </div>
      <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-stamp">
        <I f={f} n="open" />
        Open now
      </p>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {amenities.map((key) => (
          <li key={key} className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-sm">
            <I f={f} n={key} s={14} />
            {LABEL[key]}
          </li>
        ))}
      </ul>
    </article>
  );
}

const TILE_CATEGORIES: [string, number][] = [
  ["eggs", 41],
  ["bread-and-bakery", 63],
  ["vegetables", 88],
  ["cheese-and-dairy", 29],
  ["meat-and-turkey", 34],
  ["honey", 22],
];

const CHIP_CATEGORIES = [
  "apples-and-fruit",
  "maple",
  "pies-and-sweets",
  "prepared-foods",
  "preserves-and-sauces",
  "coffee-and-tea",
  "alcohol",
  "seafood",
  "flour-and-grains",
  "nuts-and-snacks",
  "beverages",
  "spices-and-seasonings",
  "oils-and-vinegars",
  "plants-and-flowers",
  "candles-and-crafts",
  "body-care",
];

function CategoryTiles({ f }: { f: FamilyId }) {
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {TILE_CATEGORIES.map(([key, count]) => (
          <span key={key} className="flex flex-col items-start gap-2 bg-card p-3 ring-1 ring-border hover:bg-secondary">
            <I f={f} n={key} s={32} className="text-primary" />
            <span className="text-sm font-medium leading-tight">{LABEL[key]}</span>
            <span className="type-nums text-sm text-muted-foreground">{count} vendors</span>
          </span>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {CHIP_CATEGORIES.map((key) => (
          <li
            key={key}
            className="stall-chip-sm inline-flex items-center gap-1.5 bg-card px-2.5 py-1.5 text-sm font-medium ring-1 ring-border"
          >
            <I f={f} n={key} s={14} className="text-primary" />
            {LABEL[key]}
          </li>
        ))}
      </ul>
    </div>
  );
}

const VENDOR_ROWS: [string, string, string][] = [
  ["Kawartha Roots", "farm", "Vegetables and eggs"],
  ["Fieldstone Bakehouse", "bread-and-bakery", "Bread and pies"],
  ["Two Rivers Cider", "brewery", "Cider and beer"],
  ["Forest Floor", "mushrooms", "Mushrooms"],
  ["Little Fern Kitchen", "kitchen", "Prepared foods"],
];

function VendorRows({ f }: { f: FamilyId }) {
  return (
    <ul className="bg-card ring-1 ring-border">
      {VENDOR_ROWS.map(([name, key, note], i) => (
        <li
          key={name}
          className={cn("flex items-center gap-3 px-3 py-2.5", i < VENDOR_ROWS.length - 1 && "border-b border-border")}
        >
          <Emblem f={f} n={key} size={40} />
          <div className="min-w-0 flex-1">
            <p className="text-base font-medium">{name}</p>
            <p className="text-sm text-muted-foreground">{note}</p>
          </div>
          <I f={f} n="next" className="text-muted-foreground" />
        </li>
      ))}
    </ul>
  );
}

function BuyFlow({ f }: { f: FamilyId }) {
  const options: [string, string, string][] = [
    ["pickup", "Pickup", "Sat at market"],
    ["reserve", "Reserve", "Pay at the stall"],
    ["delivery", "Delivery", "Not offered"],
  ];
  return (
    <div className="bg-card p-4 ring-1 ring-border">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
        <h3 className="type-column">Butter tarts, box of 6</h3>
        <span className="type-nums text-lg">$15</span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Fieldstone Bakehouse at Wychwood Barns</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {options.map(([key, label, note], i) => (
          <span
            key={key}
            className={cn(
              "flex flex-col items-center gap-1 px-2 py-2.5 text-center text-sm",
              i === 0 ? "bg-primary/[0.08] ring-2 ring-primary" : "bg-background ring-1 ring-border",
              i === 2 && "text-muted-foreground",
            )}
          >
            <I f={f} n={key} s={24} className={i === 0 ? "text-primary" : undefined} />
            <span className="font-medium">{label}</span>
            <span className="text-muted-foreground">{note}</span>
          </span>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <I f={f} n="card" />
          Card
        </span>
        <span className="inline-flex items-center gap-1.5">
          <I f={f} n="cash" />
          Cash at the stall
        </span>
      </div>
      <span className="stall-chip mt-4 flex h-12 w-full items-center justify-center gap-2 bg-primary text-base font-medium text-primary-foreground">
        <I f={f} n="buy" s={20} />
        Pay the vendor
      </span>
      <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <I f={f} n="receipt" />
        Receipt by email
      </p>
    </div>
  );
}

function Toasts({ f }: { f: FamilyId }) {
  const rows: [string, string, string?][] = [
    ["check", "Saved to your list", "text-primary"],
    ["info", "Hours change on Sunday"],
    ["warning", "Selling out early today", "text-stamp"],
    ["error", "Payment did not go through", "text-stamp"],
    ["loading", "Saving"],
  ];
  return (
    <div className="space-y-2">
      {rows.map(([key, message, tone]) => (
        <div key={key} className="flex items-center gap-2.5 bg-card px-3 py-2.5 text-sm shadow-sm ring-1 ring-border">
          <I f={f} n={key} className={cn(tone, key === "loading" && "animate-spin")} />
          {message}
        </div>
      ))}
    </div>
  );
}

function ContactAndPanels({ f }: { f: FamilyId }) {
  const contact: [string, string][] = [
    ["website", "Website"],
    ["phone", "Call"],
    ["email", "Email"],
    ["pin", "Directions"],
  ];
  const panels: [string, string, string, string][] = [
    ["calendar", "This week", "Upcoming markets", "bg-board text-chalk"],
    ["picks", "Regulars' picks", "Top five this week", "bg-stamp text-chalk"],
    ["map", "Neighbourhoods", "Markets near you", "bg-primary text-chalk"],
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {contact.map(([key, label]) => (
          <span
            key={key}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium"
          >
            <I f={f} n={key} s={20} />
            {label}
          </span>
        ))}
      </div>
      <div className="space-y-3">
        {panels.map(([key, kicker, title, tone]) => (
          <div key={key} className="flex items-center gap-3">
            <span
              className={cn(
                "stall-chip-sm flex size-9 shrink-0 items-center justify-center shadow-[2px_2px_0_0_rgba(28,25,22,0.25)]",
                tone,
              )}
            >
              <I f={f} n={key} s={20} plates="off" />
            </span>
            <div>
              <p className="type-kicker text-muted-foreground">{kicker}</p>
              <h3 className="text-base">{title}</h3>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function InContext() {
  return (
    <section id="context" className="scroll-mt-28">
      <p className="type-kicker text-muted-foreground">In context</p>
      <h2>Inside MarketRegular screens</h2>
      <p className="mt-2 max-w-3xl text-base text-muted-foreground">
        The same parts, classes and sizes as production: 14px in chips, 16px in panel bars and rows, 20px in buttons
        and panel tiles, 24px in choices, 32px in tiles, 40–44px as logo fallbacks.
      </p>
      <div className="mt-6 space-y-10">
        <Row
          title="Vendor page: chips and status"
          note="The icons you pointed at. Category chips get their own picture, the market link gets the market sign, and Selling today gets the sprout instead of a calendar."
        >
          {(f) => <VendorTop f={f} />}
        </Row>
        <Row
          title="Vendor page: menu and Where"
          note="The receipt bar, each menu section header and the green Where rail, with section icons that match what is in the section."
        >
          {(f) => <VendorPanels f={f} />}
        </Row>
        <Row
          title="Header on the board"
          note="Nav links stay text-only in production. Icons are shown here to test weight on the dark board at 16px."
        >
          {(f) => <HeaderSlab f={f} />}
        </Row>
        <Row
          title="Market card"
          note="Market logo fallback, Save, hours, location, open now and amenities. Hours keep their own column."
        >
          {(f) => <MarketCard f={f} />}
        </Row>
        <Row title="Find a category" note="Category tiles at 32px, then the long tail as 14px chips. Scan for honey, then oils.">
          {(f) => <CategoryTiles f={f} />}
        </Row>
        <Row title="Vendors without a logo" note="Before, every one of these got the same crate. Each plate now shows the vendor's category.">
          {(f) => <VendorRows f={f} />}
        </Row>
        <Row title="Buying" note="Fulfilment choice, payment methods, the pay button and the receipt line.">
          {(f) => <BuyFlow f={f} />}
        </Row>
        <Row title="Toasts" note="Success, info, warning, error and loading, each with its own shape.">
          {(f) => <Toasts f={f} />}
        </Row>
        <Row
          title="Contact links and home panels"
          note="Outline buttons at 20px. Panel tiles already have a plate, so family C drops its own plate inside them."
        >
          {(f) => <ContactAndPanels f={f} />}
        </Row>
      </div>
    </section>
  );
}
