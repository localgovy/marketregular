import { useId, type ReactNode, type SVGProps } from "react";
import { cham, poly } from "@/components/mark-geometry";
import {
  STENCIL_GLYPHS,
  isGlyphName,
  type GlyphName,
  type Part,
  type StencilGlyph,
} from "@/components/stencil-glyphs";
import { cn } from "@/lib/utils";

/**
 * The site's icon sizes, named for what the icon sits beside. No mark is drawn below `control`.
 * control: carets, close, check. chip: pictures in text-sm chips and buttons.
 * row: panel bars and text-base rows. heading: h2 and h3 headings, menu sections.
 */
export const MARK_SIZE = {
  control: { box: "size-4", px: 16 },
  chip: { box: "size-4.5", px: 18 },
  row: { box: "size-5", px: 20 },
  heading: { box: "size-6", px: 24 },
} as const;

export type MarkSize = keyof typeof MARK_SIZE;

export type MarkProps = SVGProps<SVGSVGElement> & {
  /** Sets the box and the drawing size together. Prefer this to a size class. */
  size?: MarkSize;
  /** CSS pixel size the mark is drawn for. Cuts widen as the mark shrinks. */
  px?: number;
};

function sized({ size, px, className, ...svg }: MarkProps) {
  const spec = size ? MARK_SIZE[size] : undefined;
  return { svg: { ...svg, className: cn(spec?.box, className) }, px: px ?? spec?.px ?? 16 };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Cut width in grid units. Wider at small sizes so cuts never fill in. */
export const stencilGap = (px: number) => round(clamp(1.5 * Math.sqrt(24 / px), 1, 2));

const maskId = (id: string) => `mr${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

function paths(list: Part[] | undefined, base?: number) {
  return list?.map((part, i) => {
    const p = typeof part === "string" ? { d: part } : part;
    return (
      <path
        key={i}
        d={p.d}
        transform={p.t}
        opacity={p.o}
        strokeWidth={base && p.w ? round(base * p.w) : undefined}
      />
    );
  });
}

const CUT = { fill: "none", strokeLinecap: "butt", strokeLinejoin: "miter" } as const;
const BAR = { ...CUT, strokeMiterlimit: 8 } as const;

/** A stencil glyph: solid shapes, with cuts and holes masked out at width `gap`. */
export function StencilShapes({ glyph, gap, id }: { glyph: StencilGlyph; gap: number; id: string }) {
  const bw = glyph.bw ?? 2.2;
  const masked = Boolean(glyph.k?.length || glyph.h?.length);
  return (
    <>
      {masked ? (
        <defs>
          <mask id={id} maskUnits="userSpaceOnUse" x="-12" y="-12" width="48" height="48">
            <rect x="-12" y="-12" width="48" height="48" fill="#fff" />
            <g {...CUT} stroke="#000" strokeWidth={gap}>
              {paths(glyph.k, gap)}
            </g>
            <g fill="#000">{paths(glyph.h)}</g>
          </mask>
        </defs>
      ) : null}
      <g mask={masked ? `url(#${id})` : undefined}>
        <g fillRule="evenodd">{paths(glyph.s)}</g>
        {glyph.b ? (
          <g {...BAR} stroke="currentColor" strokeWidth={bw}>
            {paths(glyph.b, bw)}
          </g>
        ) : null}
      </g>
      {glyph.u ? <g fillRule="evenodd">{paths(glyph.u)}</g> : null}
      {glyph.ub ? (
        <g {...BAR} stroke="currentColor" strokeWidth={bw}>
          {paths(glyph.ub, bw)}
        </g>
      ) : null}
    </>
  );
}

/** Any glyph in the stencil set, by name. */
export function GlyphMark({ glyph, ...props }: MarkProps & { glyph: GlyphName }) {
  const id = maskId(useId());
  const { svg, px } = sized(props);
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
      fill="currentColor"
      overflow="visible"
      {...svg}
    >
      <StencilShapes glyph={STENCIL_GLYPHS[glyph]} gap={stencilGap(px)} id={id} />
    </svg>
  );
}

/** A product category's picture. Unknown categories get the price tag. */
export function CategoryMark({ category, ...props }: MarkProps & { category: string | null | undefined }) {
  return <GlyphMark glyph={isGlyphName(category) ? category : "products"} {...props} />;
}

const PLATE = cham(1, 1, 22, 22, 2.4);
const PLATE_GLYPH_SCALE = 0.66;
const ON_PLATE = `translate(12 12) scale(${PLATE_GLYPH_SCALE}) translate(-12 -12)`;

/** The stall plate with a glyph punched through it. Logo fallbacks. */
export function StallPlateMark({ glyph, px = 44, className, ...props }: MarkProps & { glyph: GlyphName }) {
  const id = maskId(useId());
  const g: StencilGlyph = STENCIL_GLYPHS[glyph];
  const gap = stencilGap(px * PLATE_GLYPH_SCALE);
  const bw = g.bw ?? 2.2;
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden
      focusable="false"
      fill="currentColor"
      {...props}
    >
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <g transform={ON_PLATE}>
            <g fill="#000" fillRule="evenodd">
              {paths(g.s)}
            </g>
            {g.b ? (
              <g {...BAR} stroke="#000" strokeWidth={bw}>
                {paths(g.b, bw)}
              </g>
            ) : null}
            <g {...CUT} stroke="#fff" strokeWidth={gap}>
              {paths(g.k, gap)}
            </g>
            <g fill="#fff">{paths(g.h)}</g>
            <g fill="#000" fillRule="evenodd">
              {paths(g.u)}
            </g>
            {g.ub ? (
              <g {...BAR} stroke="#000" strokeWidth={bw}>
                {paths(g.ub, bw)}
              </g>
            ) : null}
          </g>
        </mask>
      </defs>
      <path d={PLATE} mask={`url(#${id})`} />
    </svg>
  );
}

/** Slatted produce crate. Vendors. */
export function CrateMark(props: MarkProps) {
  return <GlyphMark glyph="other" {...props} />;
}

/** Market stall under a scalloped awning. Markets. */
export function StallMark(props: MarkProps) {
  return <GlyphMark glyph="markets" {...props} />;
}

/** Price tag. Products. */
export function TagMark(props: MarkProps) {
  return <GlyphMark glyph="products" {...props} />;
}

/** Week calendar. Dates, later today, upcoming. */
export function WeekMark(props: MarkProps) {
  return <GlyphMark glyph="calendar" {...props} />;
}

/** Folded map with a pin. */
export function MapMark(props: MarkProps) {
  return <GlyphMark glyph="map" {...props} />;
}

/** Location pin. Where a stall sells. */
export function PinMark(props: MarkProps) {
  return <GlyphMark glyph="pin" {...props} />;
}

/** Prize rosette. Regulars' picks. */
export function RosetteMark(props: MarkProps) {
  return <GlyphMark glyph="picks" {...props} />;
}

/** Market basket. Buying and paying. */
export function BasketMark(props: MarkProps) {
  return <GlyphMark glyph="buy" {...props} />;
}

/** Bookmark. Saved. */
export function BookmarkMark(props: MarkProps) {
  return <GlyphMark glyph="saved" {...props} />;
}

/** Easel sign. Field notes and posts. */
export function SignMark(props: MarkProps) {
  return <GlyphMark glyph="blog" {...props} />;
}

/** Head and shoulders. Your name and account. */
export function AccountMark(props: MarkProps) {
  return <GlyphMark glyph="account" {...props} />;
}

/** Key with a tag. Vendor and market portals. */
export function KeyMark(props: MarkProps) {
  return <GlyphMark glyph="portal" {...props} />;
}

/** Five-point star. Reviews and shopper notes. */
export function StarMark(props: MarkProps) {
  return <GlyphMark glyph="rating" {...props} />;
}

/** Pencil. Writing a review or editing a listing. */
export function PencilMark(props: MarkProps) {
  return <GlyphMark glyph="edit" {...props} />;
}

/** Globe. Website links. */
export function GlobeMark(props: MarkProps) {
  return <GlyphMark glyph="website" {...props} />;
}

/** Sprout. Open now and selling today. */
export function SproutMark(props: MarkProps) {
  return <GlyphMark glyph="open" {...props} />;
}

export function SearchMark(props: MarkProps) {
  return <GlyphMark glyph="search" {...props} />;
}

/** Four chalk strokes and the fifth across them. Product search counts. */
export function ChalkTallyMark(props: MarkProps) {
  const { svg } = sized(props);
  return (
    <svg viewBox="0 0 24 24" aria-hidden focusable="false" fill="currentColor" {...svg}>
      <path d={cham(3.4, 3.6, 2.4, 16.8, 0.45)} />
      <path d={cham(7.6, 3.6, 2.4, 16.8, 0.45)} />
      <path d={cham(11.8, 3.6, 2.4, 16.8, 0.45)} />
      <path d={cham(16, 3.6, 2.4, 16.8, 0.45)} />
      <path d={poly(2.5, 17.5, 4.1, 19.4, 21.5, 6.5, 19.9, 4.6)} />
    </svg>
  );
}

export function InfoMark(props: MarkProps) {
  return <GlyphMark glyph="info" {...props} />;
}

/** Warning diamond. */
export function BangMark(props: MarkProps) {
  return <GlyphMark glyph="warning" {...props} />;
}

/** Octagon with a cross. Errors, not dismiss. */
export function ErrorMark(props: MarkProps) {
  return <GlyphMark glyph="error" {...props} />;
}

/** Eight fading bars. Spin it with `animate-spin`. */
export function SpinnerMark(props: MarkProps) {
  return <GlyphMark glyph="loading" {...props} />;
}

export function CaretLeftMark(props: MarkProps) {
  return <GlyphMark glyph="back" {...props} />;
}

export function CaretRightMark(props: MarkProps) {
  return <GlyphMark glyph="next" {...props} />;
}

export function CaretUpMark(props: MarkProps) {
  return <GlyphMark glyph="collapse" {...props} />;
}

export function CaretDownMark(props: MarkProps) {
  return <GlyphMark glyph="expand" {...props} />;
}

/** Cross. Dismiss and clear. */
export function CloseMark(props: MarkProps) {
  return <GlyphMark glyph="close" {...props} />;
}

export function CheckMark(props: MarkProps) {
  return <GlyphMark glyph="check" {...props} />;
}

export function PlusMark(props: MarkProps) {
  return <GlyphMark glyph="add" {...props} />;
}

/** Scalloped seal with a check. Claimed listings. */
export function VerifiedMark(props: MarkProps) {
  return <GlyphMark glyph="verified" {...props} />;
}

/** @deprecated Draws a market stall. Use `StallMark`. */
export const PlateMark = StallMark;
/** @deprecated Draws a market stall. Use `StallMark`. */
export const RulesMark = StallMark;
/** @deprecated Draws a map. Use `MapMark`. */
export const BlocksMark = MapMark;
/** @deprecated Draws a rosette. Use `RosetteMark`. */
export const TallyMark = RosetteMark;
/** @deprecated Draws a basket. Use `BasketMark` to buy or `BookmarkMark` for saved. */
export const TicketMark = BasketMark;
/** @deprecated Draws a pin. Use `PinMark`. */
export const SlatsMark = PinMark;
/** @deprecated Draws a star. Use `StarMark`. */
export const AsteriskMark = StarMark;

/** National Flag of Canada — 2:1, red–white–red, 11-point maple. Red follows `currentColor`. */
export function MapleMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 9600 4800"
      className={className}
      aria-hidden
      focusable="false"
      {...props}
    >
      <path
        d="m0 0h2400l99 99h4602l99-99h2400v4800h-2400l-99-99h-4602l-99 99H0z"
        style={{ fill: "currentColor" }}
      />
      <path
        d="m2400 0h4800v4800h-4800zm2490 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z"
        style={{ fill: "#fff" }}
      />
    </svg>
  );
}

/** Platform logos keep their official shapes, inset to the same 20-unit box as the stencils. */
function LogoMark({ children, ...props }: MarkProps & { children: ReactNode }) {
  const { svg } = sized(props);
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
      fill="currentColor"
      {...svg}
    >
      <g transform="translate(2 2) scale(0.8333)">{children}</g>
    </svg>
  );
}

/** Instagram glyph for outbound listing links. */
export function InstagramMark(props: MarkProps) {
  return (
    <LogoMark {...props}>
      <path
        fillRule="evenodd"
        d="M12 0C8.74 0 8.333.015 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.74 0 12s.014 3.667.072 4.948c.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.74 24 12 24s3.667-.014 4.948-.072c4.354-.2 6.782-2.618 6.979-6.98.059-1.281.073-1.689.073-4.948s-.014-3.667-.072-4.947c-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 3.252.148 4.771 1.691 4.919 4.919.055 1.265.069 1.645.069 4.849 0 3.205-.016 3.585-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.055-1.646.069-4.85.069-3.204 0-3.585-.016-4.849-.069-3.26-.149-4.771-1.699-4.919-4.92-.055-1.265-.069-1.645-.069-4.849 0-3.204.014-3.585.069-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM5.838 12a6.162 6.162 0 1 1 12.324 0 6.162 6.162 0 0 1-12.324 0zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm4.965-10.405a1.44 1.44 0 1 1 2.881.001 1.44 1.44 0 0 1-2.881-.001z"
      />
    </LogoMark>
  );
}

/** Facebook glyph for outbound listing links. */
export function FacebookMark(props: MarkProps) {
  return (
    <LogoMark {...props}>
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </LogoMark>
  );
}

/** TikTok glyph for outbound listing links. */
export function TikTokMark(props: MarkProps) {
  return (
    <LogoMark {...props}>
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </LogoMark>
  );
}
