"use client";

import type { ComponentType, SVGProps } from "react";
import {
  AsteriskMark,
  BangMark,
  BlocksMark,
  CaretDownMark,
  CaretLeftMark,
  CaretRightMark,
  CaretUpMark,
  CheckMark,
  CloseMark,
  CrateMark,
  FacebookMark,
  InstagramMark,
  MapleMark,
  PlateMark,
  PlusMark,
  RulesMark,
  SearchMark,
  SignMark,
  SlatsMark,
  TagMark,
  TallyMark,
  TicketMark,
  TikTokMark,
  VerifiedMark,
  WeekMark,
} from "./legacy-marks";
import { COVERAGE, CURRENT_MARKS, FINDINGS, FLAG_LABEL, GROUPS, REMAP, type MarkName } from "./inventory";
import { FAMILIES, FamilyIcon } from "./kit";

const MARKS: Record<MarkName, ComponentType<SVGProps<SVGSVGElement>>> = {
  AsteriskMark,
  BangMark,
  BlocksMark,
  CaretDownMark,
  CaretLeftMark,
  CaretRightMark,
  CaretUpMark,
  CheckMark,
  CloseMark,
  CrateMark,
  FacebookMark,
  InstagramMark,
  MapleMark,
  PlateMark,
  PlusMark,
  RulesMark,
  SearchMark,
  SignMark,
  SlatsMark,
  TagMark,
  TallyMark,
  TicketMark,
  TikTokMark,
  VerifiedMark,
  WeekMark,
};

/** A production mark at a given size. MapleMark keeps its 2:1 box. */
export function TodayMark({ name, size, className }: { name: MarkName; size: number; className?: string }) {
  const Mark = MARKS[name];
  const style = name === "MapleMark" ? { width: size, height: size / 2 } : { width: size, height: size };
  return <Mark style={style} className={className} />;
}

const groupLabel = (id: string) => GROUPS.find((g) => g.id === id)?.label ?? id;

export function Audit() {
  const totalUses = CURRENT_MARKS.reduce((sum, mark) => sum + mark.uses, 0);
  return (
    <section id="audit" className="scroll-mt-28">
      <p className="type-kicker text-muted-foreground">Audit</p>
      <h2>What the site drew before</h2>
      <p className="mt-2 max-w-3xl text-base text-muted-foreground">
        <span className="type-nums text-foreground">{CURRENT_MARKS.length}</span> marks in the old{" "}
        <code className="text-sm">marks.tsx</code>, rendered in{" "}
        <span className="type-nums text-foreground">{totalUses}</span> places across{" "}
        <span className="type-nums text-foreground">38</span> files. Most of the site&apos;s meaning is carried by
        five of them.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {COVERAGE.map((row) => (
          <div key={row.group} className="bg-card p-4 ring-1 ring-border">
            <h3 className="text-base font-medium">{groupLabel(row.group)}</h3>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="type-nums text-2xl text-foreground">{row.today}</span>
              <span className="text-sm text-muted-foreground">
                drawn of <span className="type-nums">{row.needed}</span> needed
              </span>
            </p>
            <div className="mt-2 h-1.5 bg-secondary" aria-hidden>
              <div
                className={row.today === 0 ? "h-full bg-stamp" : "h-full bg-primary"}
                style={{ width: `${Math.max(4, (row.today / row.needed) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{row.note}</p>
          </div>
        ))}
      </div>

      <h3 className="mt-10">The old set</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Rendered from a copy of the old components at 16, 24 and 48px.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CURRENT_MARKS.map((mark) => (
          <li key={mark.name} className="flex gap-4 bg-card p-4 ring-1 ring-border">
            <div className="flex shrink-0 items-end gap-2.5 text-foreground">
              <TodayMark name={mark.name} size={16} />
              <TodayMark name={mark.name} size={24} />
              <TodayMark name={mark.name} size={48} />
            </div>
            <div className="min-w-0">
              <p className="text-base font-medium">{mark.name}</p>
              <p className="text-sm text-muted-foreground">Draws: {mark.draws}</p>
              <p className="text-sm">Stands for: {mark.standsFor}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="type-nums text-foreground">{mark.uses}</span>{" "}
                {mark.uses === 1 ? "place" : "places"} in <span className="type-nums text-foreground">{mark.files}</span>{" "}
                {mark.files === 1 ? "file" : "files"}
              </p>
              {mark.flags.length ? (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {mark.flags.map((flag) => (
                    <li
                      key={flag}
                      className={
                        flag === "official"
                          ? "rounded-sm bg-secondary px-1.5 py-0.5 text-sm text-muted-foreground"
                          : "rounded-sm bg-stamp/10 px-1.5 py-0.5 text-sm text-stamp"
                      }
                    >
                      {FLAG_LABEL[flag]}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-10">Findings</h3>
      <ol className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2">
        {FINDINGS.map((finding, i) => (
          <li key={finding.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2">
            <span className="type-nums text-lg text-stamp">{i + 1}</span>
            <div>
              <p className="text-base font-medium">{finding.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{finding.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <h3 className="mt-10">Fix the meaning first</h3>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        These swaps shipped with A. The first six are the vendor-page icons that started this audit.
      </p>
      <div className="mt-4 bg-card ring-1 ring-border">
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-x-4 border-b border-border bg-receipt px-4 py-2 text-sm text-muted-foreground">
          <span>Where</span>
          <span>Before</span>
          <span>Now</span>
          <span className="flex gap-3">
            {FAMILIES.map((family) => (
              <span key={family.id} className="w-6 text-center">
                {family.letter}
              </span>
            ))}
          </span>
        </div>
        <ul>
          {REMAP.map((row, i) => (
            <li
              key={row.where}
              className={
                "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 text-sm" +
                (i < REMAP.length - 1 ? " border-b border-border" : "") +
                (i < 6 ? " bg-primary/[0.04]" : "")
              }
            >
              <span className="font-medium">{row.where}</span>
              <span className="text-muted-foreground">{row.today}</span>
              <span>{row.next}</span>
              <span className="flex gap-3 text-primary">
                {FAMILIES.map((family) => (
                  <span key={family.id} className="flex w-6 justify-center">
                    <FamilyIcon family={family.id} name={row.key} size={18} />
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
