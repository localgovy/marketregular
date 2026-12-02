"use client";

import { FAMILIES } from "./kit";
import type { FamilyId } from "./types";

const CRITERIA: { id: string; label: string; ask: string }[] = [
  { id: "original", label: "Originality", ask: "Could only belong to MarketRegular" },
  { id: "clarity", label: "Clarity at 14–16px", ask: "Reads in a chip without squinting" },
  { id: "optical", label: "Optical consistency", ask: "Same weight and size across the set" },
  { id: "recognize", label: "Recognizability", ask: "Named right on first look" },
  { id: "buying", label: "Purchasing efficiency", ask: "Speeds up what, when, where and how to pay" },
];

const SCORES: Record<FamilyId, Record<string, [number, string]>> = {
  stencil: {
    original: [5, "Cut-through stencils come from crates and stall signs. No common icon set draws this way."],
    clarity: [5, "Solid mass survives 14px on green, red and board. Cuts widen as it shrinks so they never fill in."],
    optical: [4, "One weight everywhere. A few silhouettes (wheat, grapes) still read lighter than the rest."],
    recognize: [4, "Strong silhouettes. Cut detail is decoration, so meaning has to live in the outline."],
    buying: [5, "Status, hours, card and pickup jump out of a busy card first."],
  },
  print: {
    original: [3, "The green second colour is ours. At 14–16px the tint sits in register and it reads as a good line set."],
    clarity: [3, "The tint disappears on green and red chips, which leaves a thin line."],
    optical: [5, "Monoline with tuned weights per size. The calmest of the three in long lists."],
    recognize: [5, "Most literal drawings. Easiest to name cold."],
    buying: [3, "Clear, but needs colour or size to stand out in dense rows."],
  },
  plate: {
    original: [4, "Built on the stall plate, so the icon and the brand plate are the same object."],
    clarity: [3, "Strong at 16px and up. Inside a 14px chip the symbol is about 8px across."],
    optical: [5, "Every identity icon has identical area. Rows line up like stall numbers."],
    recognize: [3, "Symbols are reduced to fit the plate, so some need a label the first time."],
    buying: [4, "Best for logo fallbacks and tiles. In a row of chips every plate is the same square, so scanning slows."],
  },
};

function Pips({ score }: { score: number }) {
  return (
    <span className="inline-flex gap-1" aria-label={`${score} out of 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < score ? "size-2.5 bg-foreground" : "size-2.5 bg-foreground/15"} />
      ))}
    </span>
  );
}

export function Scorecard() {
  const totals = FAMILIES.map((family) =>
    CRITERIA.reduce((sum, c) => sum + SCORES[family.id][c.id]![0], 0),
  );
  return (
    <section id="scorecard" className="scroll-mt-28">
      <p className="type-kicker text-muted-foreground">Scorecard</p>
      <h2>How the three compare</h2>
      <div className="mt-6 bg-card ring-1 ring-border">
        <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,1.3fr))] gap-x-4 border-b border-border bg-receipt px-4 py-3">
          <span className="text-sm text-muted-foreground">Criterion</span>
          {FAMILIES.map((family, i) => (
            <span key={family.id} className="flex items-baseline justify-between gap-2">
              <span className="text-base font-medium">
                {family.letter} · {family.name}
              </span>
              <span className="type-nums text-sm text-muted-foreground">{totals[i]}/25</span>
            </span>
          ))}
        </div>
        <ul>
          {CRITERIA.map((criterion, row) => (
            <li
              key={criterion.id}
              className={
                "grid grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,1.3fr))] gap-x-4 px-4 py-3" +
                (row < CRITERIA.length - 1 ? " border-b border-border" : "")
              }
            >
              <span>
                <span className="block text-base font-medium">{criterion.label}</span>
                <span className="block text-sm text-muted-foreground">{criterion.ask}</span>
              </span>
              {FAMILIES.map((family) => {
                const [score, why] = SCORES[family.id][criterion.id]!;
                return (
                  <span key={family.id} className="block">
                    <Pips score={score} />
                    <span className="mt-1 block text-sm text-muted-foreground">{why}</span>
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
