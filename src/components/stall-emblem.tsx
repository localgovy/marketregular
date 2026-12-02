"use client";

import { useState } from "react";
import { StallPlateMark } from "@/components/marks";
import { isGlyphName, type GlyphName } from "@/components/stencil-glyphs";
import { listingMarkSrc } from "@/lib/format";
import { directPublicImageSrc, formatCensus } from "@/lib/stall-plate";
import { cn } from "@/lib/utils";

export { directPublicImageSrc, formatCensus };

const SIZE_SPEC = {
  xs: { box: "size-6", pad: "p-0.5", px: 24 },
  sm: { box: "size-8", pad: "p-1", px: 32 },
  md: { box: "size-11", pad: "p-1", px: 44 },
  lg: { box: "size-14", pad: "p-1.5", px: 56 },
} as const;

/** Plate colour for the surface the emblem sits on. Board marks a listing that is open now. */
const PLATE_TONE = {
  paper: "text-board",
  chalk: "text-primary-foreground",
  board: "text-primary",
} as const;

function fallbackGlyph(kind: "vendor" | "market", category?: string | null, setup?: string | null): GlyphName {
  if (kind === "market") {
    const where = setup?.toLowerCase();
    return where === "indoor" || where === "outdoor" ? where : "markets";
  }
  return isGlyphName(category) ? category : "other";
}

/** Listing plate: logo, or the stall plate with the listing's glyph punched through when the logo is missing. */
export function StallEmblem({
  src,
  name,
  kind = "vendor",
  category,
  setup,
  size = "md",
  tone = "paper",
  className,
}: {
  src: string | null | undefined;
  name: string;
  kind?: "vendor" | "market";
  /** Vendor's main product category. Picks the fallback glyph. */
  category?: string | null;
  /** Market's indoor or outdoor setup. Picks the fallback glyph. */
  setup?: string | null;
  size?: keyof typeof SIZE_SPEC;
  tone?: keyof typeof PLATE_TONE;
  className?: string;
}) {
  const url = directPublicImageSrc(listingMarkSrc(src));
  const [failed, setFailed] = useState(false);
  const showLogo = Boolean(url && !failed);
  const sizeSpec = SIZE_SPEC[size];

  return (
    <span
      aria-hidden
      title={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center select-none",
        sizeSpec.box,
        showLogo
          ? cn("stall-chip-sm overflow-hidden bg-primary-foreground ring-1 ring-border", sizeSpec.pad)
          : PLATE_TONE[tone],
        className,
      )}
    >
      {showLogo && url ? (
        <img
          src={url}
          alt=""
          width={sizeSpec.px}
          height={sizeSpec.px}
          loading="lazy"
          decoding="async"
          className="block max-h-full max-w-full object-contain object-center"
          onError={() => setFailed(true)}
        />
      ) : (
        <StallPlateMark glyph={fallbackGlyph(kind, category, setup)} px={sizeSpec.px} className="size-full" />
      )}
    </span>
  );
}
