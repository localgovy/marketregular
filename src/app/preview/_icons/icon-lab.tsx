"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Audit, TodayMark } from "./audit";
import { InContext } from "./in-context";
import { GROUPS, ICONS, LABEL, type GroupId } from "./inventory";
import {
  FAMILIES,
  FamilyIcon,
  IconSettingsProvider,
  plateStroke,
  printLine,
  printSlip,
  stencilGap,
  type PlateMode,
  type Tint,
} from "./kit";
import { Scorecard } from "./scorecard";
import type { FamilyId } from "./types";

const SIZES = [16, 24, 32, 48, 64] as const;

const SURFACES = [
  { id: "paper", label: "Paper", className: "bg-background text-foreground" },
  { id: "receipt", label: "Receipt", className: "bg-receipt text-foreground" },
  { id: "board", label: "Board", className: "bg-board text-chalk" },
  { id: "leaf", label: "Leaf", className: "bg-primary text-primary-foreground" },
  { id: "stamp", label: "Stamp", className: "bg-stamp text-chalk" },
] as const;

type SurfaceId = (typeof SURFACES)[number]["id"];

const HERO = [
  "eggs",
  "bread-and-bakery",
  "honey",
  "vegetables",
  "apples-and-fruit",
  "cheese-and-dairy",
  "maple",
  "seafood",
  "coffee-and-tea",
  "indoor",
  "transit",
  "card",
  "farm",
  "buy",
  "pickup",
  "open",
  "pin",
  "search",
];

const n = (v: number) => (Math.round(v * 100) / 100).toString();

const SPECS: Record<FamilyId, { label: string; body: string }[]> = {
  stencil: [
    {
      label: "Construction",
      body: "Filled silhouettes on the 24 grid, live area 2–22. Detail is cut through, never drawn on. Corners are cut at 45°, like the stall plate.",
    },
    {
      label: "Small sizes",
      body: `Cuts widen as the icon shrinks: ${n(stencilGap(16))} units at 16px, ${n(stencilGap(24))} at 24, ${n(stencilGap(64))} at 64.`,
    },
    { label: "Colour", body: "One colour, taken from the text." },
    { label: "Best at", body: "Chips, status, logo fallbacks and anything at 14–20px." },
    { label: "Watch", body: "Heavy in long lists. One icon per row is plenty." },
  ],
  print: [
    {
      label: "Construction",
      body: "A chamfered line with square ends, detail in a lighter line, and a flat tint plate underneath.",
    },
    {
      label: "Small sizes",
      body: `Line ${n(printLine(16))} units at 16px, ${n(printLine(24))} at 24, ${n(printLine(64))} at 64. The tint sits in register up to 24px and slips ${n(printSlip(48))} units at 48px.`,
    },
    { label: "Colour", body: "Line in the text colour. Tint in leaf green, with stamp red or ink at 20% as options." },
    { label: "Best at", body: "Category tiles, empty states and editorial pages at 24–64px." },
    { label: "Watch", body: "At 14px it is the plainest of the three." },
  ],
  plate: [
    {
      label: "Construction",
      body: "Symbols on a 45° and 90° grid inside a 14-unit field, punched through the cut-corner plate. Controls drop the plate and keep the same stroke.",
    },
    {
      label: "Small sizes",
      body: `Punch ${n(plateStroke(16))} units at 16px, ${n(plateStroke(24))} at 24, ${n(plateStroke(64))} at 64.`,
    },
    { label: "Colour", body: "The plate takes the text colour. The symbol shows whatever is behind it." },
    { label: "Best at", body: "Directories, filters, logo fallbacks and category lists." },
    { label: "Watch", body: "Inside a chip or tile it drops its plate, or it stacks plate on plate." },
  ],
};

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={String(option.id)}
            type="button"
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn(
              "stall-chip-sm px-2.5 py-1 text-sm font-medium transition-colors",
              value === option.id ? "bg-foreground text-receipt" : "bg-card text-foreground ring-1 ring-border hover:bg-secondary",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Keylines() {
  const lines = Array.from({ length: 25 }, (_, i) => i);
  return (
    <svg viewBox="0 0 24 24" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
      {lines.map((i) => (
        <g key={i} stroke="var(--stamp)" strokeOpacity={i % 4 === 0 ? 0.35 : 0.14} strokeWidth={0.04}>
          <line x1={i} y1={0} x2={i} y2={24} />
          <line x1={0} y1={i} x2={24} y2={i} />
        </g>
      ))}
      <g fill="none" stroke="var(--primary)" strokeOpacity={0.6} strokeWidth={0.07}>
        <rect x={2} y={2} width={20} height={20} />
        <circle cx={12} cy={12} r={10} />
        <rect x={3} y={5} width={18} height={14} />
        <rect x={5} y={3} width={14} height={18} />
        <rect x={5} y={5} width={14} height={14} strokeDasharray="0.3 0.3" />
      </g>
    </svg>
  );
}

function Loupe({ selected, px, keylines }: { selected: string; px: number; keylines: boolean }) {
  const def = ICONS.find((icon) => icon.key === selected);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <figure className="bg-card p-3 ring-1 ring-border">
        <figcaption className="text-sm font-medium">Before</figcaption>
        <div className="relative mx-auto mt-2 flex size-[208px] items-center justify-center text-foreground">
          {def?.today ? (
            <TodayMark name={def.today} size={208} />
          ) : (
            <span className="text-sm text-muted-foreground">No icon before</span>
          )}
          {keylines && def?.today ? <Keylines /> : null}
        </div>
        <p className="mt-2 text-center text-sm text-muted-foreground">{def?.today ?? "Text only"}</p>
      </figure>
      {FAMILIES.map((family) => (
        <figure key={family.id} className="bg-card p-3 ring-1 ring-border">
          <figcaption className="text-sm font-medium">
            {family.letter} · {family.name}
          </figcaption>
          <div className="relative mx-auto mt-2 size-[208px] text-foreground">
            <FamilyIcon family={family.id} name={selected} size={208} px={px} />
            {keylines ? <Keylines /> : null}
          </div>
          <div className="mt-2 flex items-end justify-center gap-3">
            <span className="flex items-end gap-2 px-1.5 py-1 text-foreground">
              <FamilyIcon family={family.id} name={selected} size={16} />
              <FamilyIcon family={family.id} name={selected} size={24} />
            </span>
            <span className="flex items-end gap-2 bg-board px-1.5 py-1 text-chalk">
              <FamilyIcon family={family.id} name={selected} size={16} />
              <FamilyIcon family={family.id} name={selected} size={24} />
            </span>
            <span className="stall-chip-sm inline-flex items-center gap-1 bg-primary px-2 py-1 text-sm text-primary-foreground">
              <FamilyIcon family={family.id} name={selected} size={14} />
              {LABEL[selected]?.split(" ")[0]}
            </span>
          </div>
        </figure>
      ))}
    </div>
  );
}

const ROW = "grid grid-cols-[10.5rem_5rem_repeat(3,max-content)] items-end gap-x-8";

function SizeSlots({ children }: { children: (size: number) => ReactNode }) {
  return (
    <span className="flex items-end gap-3">
      {SIZES.map((size) => (
        <span key={size} className="flex justify-center" style={{ width: size }}>
          {children(size)}
        </span>
      ))}
    </span>
  );
}

export function IconLab() {
  const [group, setGroup] = useState<GroupId | "all">("all");
  const [surface, setSurface] = useState<SurfaceId>("paper");
  const [tint, setTint] = useState<Tint>("leaf");
  const [plates, setPlates] = useState<PlateMode>("auto");
  const [squint, setSquint] = useState(false);
  const [keylines, setKeylines] = useState(true);
  const [loupePx, setLoupePx] = useState<number>(24);
  const [selected, setSelected] = useState("eggs");

  const surfaceClass = SURFACES.find((s) => s.id === surface)!.className;
  const groups = group === "all" ? GROUPS : GROUPS.filter((g) => g.id === group);

  return (
    <IconSettingsProvider tint={tint} plates={plates}>
      <div className="mx-auto max-w-7xl px-4 pb-24 pt-8 sm:px-6">
        <p className="type-kicker text-muted-foreground">Internal preview, not linked from the site</p>
        <h1>Icon systems</h1>
        <p className="type-lede mt-2 max-w-3xl text-muted-foreground">
          An audit of the old marks and the three directions drawn to replace them. A · Crate stencil shipped, with
          C&apos;s stall plate for vendor and market logo fallbacks.
        </p>
        <nav className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
          {[
            ["#audit", "Audit"],
            ["#directions", "Three directions"],
            ["#specimen", "Specimen"],
            ["#context", "In context"],
            ["#scorecard", "Scorecard"],
            ["#recommendation", "Recommendation"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
              {label}
            </a>
          ))}
        </nav>

        <div className="mt-10 space-y-16">
          <Audit />

          <section id="directions" className="scroll-mt-28">
            <p className="type-kicker text-muted-foreground">Three directions</p>
            <h2>Same brand, three ways to draw it</h2>
            <p className="mt-2 max-w-3xl text-base text-muted-foreground">
              All three keep the cut corner, the 24 grid, the ink, leaf, board and stamp colours, and the type. Each is
              drawn from scratch with its own rules and its own optical sizes.
            </p>
            <div className="mt-6 grid gap-4 lg:grid-cols-3">
              {FAMILIES.map((family) => (
                <article key={family.id} className="flex flex-col bg-card ring-1 ring-border">
                  <div className="px-4 pt-4">
                    <p className="type-nums text-sm text-stamp">{family.letter}</p>
                    <h3>{family.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{family.line}</p>
                  </div>
                  <div className="mt-4 grid grid-cols-6 gap-x-2 gap-y-3 px-4 text-foreground">
                    {HERO.map((key) => (
                      <span key={key} className="flex justify-center">
                        <FamilyIcon family={family.id} name={key} size={32} />
                      </span>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap justify-center gap-3 bg-board px-4 py-3 text-chalk">
                    {HERO.slice(0, 9).map((key) => (
                      <FamilyIcon key={key} family={family.id} name={key} size={20} />
                    ))}
                  </div>
                  <dl className="space-y-2 px-4 py-4 text-sm">
                    {SPECS[family.id].map((spec) => (
                      <div key={spec.label}>
                        <dt className="font-medium">{spec.label}</dt>
                        <dd className="text-muted-foreground">{spec.body}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          </section>

          <section id="specimen" className="scroll-mt-28">
            <p className="type-kicker text-muted-foreground">Specimen</p>
            <h2>Every icon at 16, 24, 32, 48 and 64px</h2>
            <p className="mt-2 max-w-3xl text-base text-muted-foreground">
              Each size is drawn for that size, not scaled. Pick a row to open it in the loupe. The loupe can blow up the
              16px drawing to show how the cuts and lines change.
            </p>

            <div className="mt-5 space-y-3">
              <Segmented
                label="Group"
                value={group}
                onChange={setGroup}
                options={[{ id: "all", label: "All" }, ...GROUPS.map((g) => ({ id: g.id, label: g.label }))]}
              />
              <Segmented
                label="Surface"
                value={surface}
                onChange={setSurface}
                options={SURFACES.map((s) => ({ id: s.id, label: s.label }))}
              />
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Segmented
                  label="B tint"
                  value={tint}
                  onChange={setTint}
                  options={[
                    { id: "ink", label: "Ink" },
                    { id: "stamp", label: "Stamp red" },
                    { id: "leaf", label: "Leaf green" },
                  ]}
                />
                <Segmented
                  label="C plates"
                  value={plates}
                  onChange={setPlates}
                  options={[
                    { id: "auto", label: "Identity only" },
                    { id: "on", label: "All" },
                    { id: "off", label: "None" },
                  ]}
                />
                <Segmented
                  label="Squint"
                  value={squint ? "on" : "off"}
                  onChange={(v) => setSquint(v === "on")}
                  options={[
                    { id: "off", label: "Off" },
                    { id: "on", label: "Blur" },
                  ]}
                />
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Segmented
                  label="Loupe draws the"
                  value={loupePx}
                  onChange={setLoupePx}
                  options={SIZES.map((s) => ({ id: s, label: `${s}px` }))}
                />
                <Segmented
                  label="Keylines"
                  value={keylines ? "on" : "off"}
                  onChange={(v) => setKeylines(v === "on")}
                  options={[
                    { id: "on", label: "On" },
                    { id: "off", label: "Off" },
                  ]}
                />
              </div>
            </div>

            <div className="mt-5">
              <p className="mb-2 text-base font-medium">
                {LABEL[selected]} <span className="text-sm font-normal text-muted-foreground">({selected})</span>
              </p>
              <Loupe selected={selected} px={loupePx} keylines={keylines} />
            </div>

            <div className="mt-6 overflow-x-auto ring-1 ring-border">
              <div
                className={cn("min-w-max px-4 pb-4", surfaceClass)}
                style={{ filter: squint ? "blur(1.6px)" : undefined }}
              >
                <div className={cn(ROW, "border-b border-current/20 pb-2 pt-4 text-sm opacity-80")}>
                  <span>Icon</span>
                  <span>Before</span>
                  {FAMILIES.map((family) => (
                    <span key={family.id} className="block">
                      <span className="block font-medium">
                        {family.letter} · {family.name}
                      </span>
                      <SizeSlots>{(size) => <span className="type-nums">{size}</span>}</SizeSlots>
                    </span>
                  ))}
                </div>
                {groups.map((g) => (
                  <div key={g.id}>
                    <div className="pb-1 pt-6">
                      <h3 className="text-lg">{g.label}</h3>
                      <p className="text-sm opacity-70">{g.note}</p>
                    </div>
                    {ICONS.filter((icon) => icon.group === g.id).map((icon) => (
                      <button
                        key={icon.key}
                        type="button"
                        onClick={() => setSelected(icon.key)}
                        aria-pressed={selected === icon.key}
                        className={cn(
                          ROW,
                          "w-full border-b border-current/10 py-3 text-left transition-colors hover:bg-current/[0.04]",
                          selected === icon.key && "bg-current/[0.07]",
                        )}
                      >
                        <span className="self-center">
                          <span className="block text-base font-medium">{icon.label}</span>
                          <span className="block text-sm opacity-60">{icon.key}</span>
                        </span>
                        <span className="flex items-end gap-2 self-end">
                          {icon.today ? (
                            <>
                              <TodayMark name={icon.today} size={16} />
                              <TodayMark name={icon.today} size={24} />
                            </>
                          ) : (
                            <span className="text-sm opacity-50">None</span>
                          )}
                        </span>
                        {FAMILIES.map((family) => (
                          <SizeSlots key={family.id}>
                            {(size) => <FamilyIcon family={family.id} name={icon.key} size={size} />}
                          </SizeSlots>
                        ))}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <InContext />

          <Scorecard />

          <section id="recommendation" className="scroll-mt-28">
            <p className="type-kicker text-muted-foreground">Recommendation</p>
            <h2>What I would ship</h2>
            <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="space-y-3 text-base">
                <p>
                  Lead with <strong className="font-medium">A · Crate stencil</strong>. It is the only direction that
                  holds up at the sizes the site actually uses most (14px chips, 16px bars, 20px tiles) on every
                  surface, including green and red. It also looks like nothing else: the cuts come from produce crates
                  and stall signs, which is where the brand already lives.
                </p>
                <p>
                  Borrow two rules from C. Logo fallbacks for vendors and markets sit on the stall plate, and every
                  identity icon gets the same visual area so rows line up. Keep B&apos;s slipped tint for one place
                  only: large category art on empty states and editorial pages.
                </p>
              </div>
              <div className="bg-card p-4 ring-1 ring-border">
                <h3 className="text-base">Rules the shipped set follows</h3>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>One meaning per icon, one icon per meaning.</li>
                  <li>Draw three optical sizes, 16, 24 and 48, and pick by rendered size.</li>
                  <li>Category icons come from one map keyed by category slug. Chips, tiles, menu sections and logo fallbacks all read it.</li>
                  <li>Saved is a bookmark. The basket means Buy.</li>
                  <li>The sprout means open now or selling today. Organic is a leaf, so the two never share a picture.</li>
                  <li>Black-owned, Indigenous and campus stay as words. No pictograms for identity.</li>
                  <li>Platform logos keep their official shapes, sized to the same 20-unit box.</li>
                </ol>
              </div>
            </div>
          </section>
        </div>
      </div>
    </IconSettingsProvider>
  );
}
