"use client";

import { createContext, useContext, useId, type CSSProperties, type ReactNode } from "react";
import { StencilShapes, stencilGap } from "@/components/marks";
import { PLATE, PLATE_SHAPE } from "./plate";
import { PRINT } from "./print";
import { STENCIL } from "./stencil";
import type { FamilyId, Part, PlateGlyph, PrintGlyph, StencilGlyph } from "./types";

export { stencilGap };

export type Tint = "ink" | "stamp" | "leaf";
export type PlateMode = "auto" | "on" | "off";

export const FAMILIES: { id: FamilyId; letter: "A" | "B" | "C"; name: string; line: string }[] = [
  {
    id: "stencil",
    letter: "A",
    name: "Crate stencil",
    line: "Solid shapes with cut-through detail, like the stencil on a produce crate.",
  },
  {
    id: "print",
    letter: "B",
    name: "Market print",
    line: "A chamfered line over a second colour that slips, like a two-colour market flyer.",
  },
  {
    id: "plate",
    letter: "C",
    name: "Enamel plate",
    line: "Pictograms punched through the stall plate. Controls drop the plate.",
  },
];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

/** B: main line in grid units. Heavier at small sizes, finer when large. */
export const printLine = (px: number) => round(clamp(1.75 * Math.pow(24 / px, 0.55), 1.15, 2.3));
/** B: how far the tint plate slips, in grid units. Registered at 24px and below. */
export const printSlip = (px: number) => (px <= 24 ? 0 : px < 40 ? 0.8 : 1.1);
/** C: punched stroke in grid units. */
export const plateStroke = (px: number) => round(clamp(2 * Math.pow(24 / px, 0.45), 1.5, 2.5));

const FREE_SCALE = 1.35;
const FREE = `translate(12 12) scale(${FREE_SCALE}) translate(-12 -12)`;

const IconSettings = createContext<{ tint: Tint; plates: PlateMode }>({ tint: "ink", plates: "auto" });

export function IconSettingsProvider({
  tint,
  plates,
  children,
}: {
  tint: Tint;
  plates: PlateMode;
  children: ReactNode;
}) {
  return <IconSettings.Provider value={{ tint, plates }}>{children}</IconSettings.Provider>;
}

function parts(list: Part[] | undefined, key: string, base?: number) {
  return list?.map((p, i) => {
    const o = typeof p === "string" ? { d: p } : p;
    return (
      <path
        key={`${key}${i}`}
        d={o.d}
        transform={o.t}
        opacity={o.o}
        strokeWidth={base && o.w ? round(base * o.w) : undefined}
      />
    );
  });
}

const LINE = { fill: "none", stroke: "currentColor", strokeLinecap: "butt", strokeLinejoin: "miter", strokeMiterlimit: 8 } as const;

function MaskFrame({ id, children }: { id: string; children: ReactNode }) {
  return (
    <defs>
      <mask id={id} maskUnits="userSpaceOnUse" x="-12" y="-12" width="48" height="48">
        <rect x="-12" y="-12" width="48" height="48" fill="#fff" />
        {children}
      </mask>
    </defs>
  );
}

function Stencil({ g, px, id }: { g: StencilGlyph; px: number; id: string }) {
  return <StencilShapes glyph={g} gap={stencilGap(px)} id={id} />;
}

const TINT: Record<Tint, { fill: string; opacity: number }> = {
  ink: { fill: "currentColor", opacity: 0.2 },
  stamp: { fill: "var(--stamp)", opacity: 0.55 },
  leaf: { fill: "var(--primary)", opacity: 0.45 },
};

function Print({ g, px, id, tint }: { g: PrintGlyph; px: number; id: string; tint: Tint }) {
  const w1 = printLine(px);
  const w2 = round(w1 * 0.72);
  const wl = round(w1 * 1.4);
  const kw = round(w1 * 2.4);
  const slip = printSlip(px);
  const masked = Boolean(g.k?.length || g.h?.length);
  return (
    <>
      {masked ? (
        <MaskFrame id={id}>
          <g fill="none" stroke="#000" strokeWidth={kw}>
            {parts(g.k, "k", kw)}
          </g>
          <g fill="#000">{parts(g.h, "h")}</g>
        </MaskFrame>
      ) : null}
      {g.t ? (
        <g
          transform={slip ? `translate(${slip} ${slip})` : undefined}
          fill={TINT[tint].fill}
          opacity={TINT[tint].opacity}
        >
          {parts(g.t, "t")}
        </g>
      ) : null}
      <g mask={masked ? `url(#${id})` : undefined}>
        <g {...LINE} strokeWidth={w1}>
          {parts(g.l, "l", w1)}
        </g>
        <g {...LINE} strokeWidth={wl}>
          {parts(g.L, "L", wl)}
        </g>
        <g {...LINE} strokeWidth={w2}>
          {parts(g.d, "d", w2)}
        </g>
        <g>{parts(g.f, "f")}</g>
      </g>
      <g {...LINE} strokeWidth={w1}>
        {parts(g.top, "top", w1)}
      </g>
      <g {...LINE} strokeWidth={w2}>
        {parts(g.topd, "topd", w2)}
      </g>
      <g>{parts(g.topf, "topf")}</g>
    </>
  );
}

function Plate({ g, px, id, plates }: { g: PlateGlyph; px: number; id: string; plates: PlateMode }) {
  const onPlate = plates === "on" || (plates === "auto" && !g.free);
  if (onPlate) {
    const s = plateStroke(px);
    const rw = round(s * 0.7);
    return (
      <>
        <MaskFrame id={id}>
          <g fill="none" stroke="#000" strokeWidth={s} strokeLinecap="butt" strokeLinejoin="miter">
            {parts(g.l, "l", s)}
          </g>
          <g fill="#000">{parts(g.f, "f")}</g>
          <g fill="none" stroke="#fff" strokeWidth={rw} strokeLinecap="butt" strokeLinejoin="miter">
            {parts(g.r, "r", rw)}
          </g>
          <g fill="#fff">{parts(g.rf, "rf")}</g>
          <g fill="none" stroke="#000" strokeWidth={s} strokeLinecap="butt" strokeLinejoin="miter">
            {parts(g.lt, "lt", s)}
          </g>
          <g fill="#000">{parts(g.ft, "ft")}</g>
        </MaskFrame>
        <path d={PLATE_SHAPE} mask={`url(#${id})`} />
      </>
    );
  }
  const local = round((plateStroke(px) * 1.05) / FREE_SCALE);
  const rw = round(local * 0.7);
  const masked = Boolean(g.r?.length || g.rf?.length);
  return (
    <>
      {masked ? (
        <MaskFrame id={id}>
          <g fill="none" stroke="#000" strokeWidth={rw} strokeLinecap="butt" strokeLinejoin="miter">
            {parts(g.r, "r", rw)}
          </g>
          <g fill="#000">{parts(g.rf, "rf")}</g>
        </MaskFrame>
      ) : null}
      <g transform={FREE}>
        <g mask={masked ? `url(#${id})` : undefined}>
          <g {...LINE} strokeWidth={local}>
            {parts(g.l, "l", local)}
          </g>
          <g>{parts(g.f, "f")}</g>
        </g>
        <g {...LINE} strokeWidth={local}>
          {parts(g.lt, "lt", local)}
        </g>
        <g>{parts(g.ft, "ft")}</g>
      </g>
    </>
  );
}

export function hasGlyph(family: FamilyId, name: string) {
  if (family === "stencil") return name in STENCIL;
  if (family === "print") return name in PRINT;
  return name in PLATE;
}

export function FamilyIcon({
  family,
  name,
  size = 24,
  px,
  plates,
  className,
  style,
}: {
  family: FamilyId;
  name: string;
  /** Rendered size in CSS pixels. */
  size?: number;
  /** Optical size to draw for. Defaults to the rendered size. */
  px?: number;
  plates?: PlateMode;
  className?: string;
  style?: CSSProperties;
}) {
  const id = `mr-${family[0]}${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const settings = useContext(IconSettings);
  const optical = px ?? size;

  let body: ReactNode = null;
  if (family === "stencil" && STENCIL[name]) body = <Stencil g={STENCIL[name]} px={optical} id={id} />;
  if (family === "print" && PRINT[name]) body = <Print g={PRINT[name]} px={optical} id={id} tint={settings.tint} />;
  if (family === "plate" && PLATE[name]) {
    body = <Plate g={PLATE[name]} px={optical} id={id} plates={plates ?? settings.plates} />;
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
      focusable="false"
      overflow="visible"
      className={className}
      style={style}
      data-family={family}
      data-icon={name}
    >
      {body ?? <rect x="3" y="3" width="18" height="18" fill="none" stroke="currentColor" strokeDasharray="2 2" />}
    </svg>
  );
}
