import type { Part } from "@/components/stencil-glyphs";

export type { Part, StencilGlyph } from "@/components/stencil-glyphs";

export type FamilyId = "stencil" | "print" | "plate";

/** B: line drawing over a flat tint plate that slips out of register at larger sizes. */
export type PrintGlyph = {
  /** Main line. */
  l?: Part[];
  /** Heavy line for the one stroke that should lead. */
  L?: Part[];
  /** Detail line, lighter than the main line. */
  d?: Part[];
  /** Small solids such as dots and eyes. */
  f?: Part[];
  /** Tint plate shapes. */
  t?: Part[];
  /** Hidden-line knockouts so a front shape can cover a back one. */
  k?: Part[];
  h?: Part[];
  /** Drawn after the knockouts. */
  top?: Part[];
  topd?: Part[];
  topf?: Part[];
};

/** C: symbol punched through a cut-corner plate; controls drop the plate. */
export type PlateGlyph = {
  l?: Part[];
  f?: Part[];
  /** Plate-colour strokes and fills drawn back over the symbol. */
  r?: Part[];
  rf?: Part[];
  /** Symbol strokes and fills drawn after the restore layer. */
  lt?: Part[];
  ft?: Part[];
  /** Controls render without the plate unless plates are forced on. */
  free?: boolean;
};
