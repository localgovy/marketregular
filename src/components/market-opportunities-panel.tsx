"use client";

import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  FEE_CAPS,
  FEE_UNITS,
  FEE_UNIT_LABELS,
  OPEN_OPPORTUNITY_QUERY,
  REQUIREMENT_FLAGS,
  REQUIREMENT_LABELS,
  formatOpportunityDate,
  formatOpportunityMonth,
  formatOrganizerPhone,
  opportunityCategoryLabel,
  organizerPhoneHref,
  selectMarketOpportunities,
  type DeadlineBasis,
  type DeadlineFilter,
  type MarketOpportunity,
  type OpportunityList,
  type OpportunityQuery,
  type OpportunitySort,
} from "@/lib/market-opportunities";

const actionButton = "h-11 px-4";
const chipOff = "stall-chip-sm cursor-pointer bg-card px-2.5 py-1 text-sm font-medium text-foreground ring-1 ring-border hover:bg-secondary";
const chipOn = "stall-chip-sm cursor-pointer bg-primary px-2.5 py-1 text-sm font-medium text-primary-foreground";

const SORTS: { id: OpportunitySort; label: string }[] = [
  { id: "match", label: "Best match" },
  { id: "deadline", label: "Soonest deadline" },
  { id: "deadline-desc", label: "Latest deadline" },
  { id: "fee", label: "Lowest fee" },
  { id: "fee-desc", label: "Highest fee" },
];

const LISTS: { id: OpportunityList; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open calls" },
  { id: "soon", label: "Opening soon" },
];

const DEADLINES: { id: DeadlineFilter; label: string }[] = [
  { id: "any", label: "Any deadline" },
  { id: "organizer", label: "Organizer" },
  { id: "estimate", label: "Estimated" },
];

function filtersAreOpen(query: OpportunityQuery) {
  return (
    query.list === OPEN_OPPORTUNITY_QUERY.list &&
    query.sort === OPEN_OPPORTUNITY_QUERY.sort &&
    query.feeUnit === OPEN_OPPORTUNITY_QUERY.feeUnit &&
    query.maxFeeCents === OPEN_OPPORTUNITY_QUERY.maxFeeCents &&
    query.deadline === OPEN_OPPORTUNITY_QUERY.deadline &&
    query.requirement === OPEN_OPPORTUNITY_QUERY.requirement
  );
}

function FilterChip({ pressed, onPress, children }: { pressed: boolean; onPress: () => void; children: string }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onPress} className={pressed ? chipOn : chipOff}>
      {children}
    </button>
  );
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <p className="type-kicker text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

function DeadlineLine({ closesOn, basis }: { closesOn: string | null; basis: DeadlineBasis | null }) {
  const closes = formatOpportunityDate(closesOn);
  if (!closes) return <span className="text-muted-foreground">No deadline</span>;
  const estimated = basis === "estimate";
  return (
    <>
      Closes <span className="type-nums whitespace-nowrap">{closes}</span>
      {estimated ? <span className="ml-2 font-medium text-ticket">Estimated</span> : null}
    </>
  );
}

function OpportunityRow({ opening, soon }: { opening: MarketOpportunity; soon: boolean }) {
  const labels = opening.categories.map((category) => opportunityCategoryLabel(category));
  const opens = formatOpportunityDate(opening.opensOn);
  const month = formatOpportunityMonth(opening.opensMonth);
  const eventStart = formatOpportunityDate(opening.eventStartsOn);
  const eventEndDate = formatOpportunityDate(opening.eventEndsOn);
  const eventEnd =
    eventStart && eventEndDate && eventEndDate !== eventStart && opening.eventEndsOn && opening.eventStartsOn && opening.eventEndsOn >= opening.eventStartsOn
      ? eventEndDate
      : eventStart
        ? null
        : eventEndDate;
  const place = opening.eventVenue;
  const phoneHref = opening.organizerPhone ? organizerPhoneHref(opening.organizerPhone) : null;
  const estimated = opening.deadlineBasis === "estimate";
  return (
    <li className={cn("px-4 py-4", estimated ? "border-l-4 border-l-ticket bg-ticket/10" : null)}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <a href={`/markets/${opening.marketSlug}`} className="text-base font-medium text-primary">
          {opening.marketName}
        </a>
        {soon ? (
          <p className="text-base">
            {month ? (
              <>
                Applications open <span className="type-nums whitespace-nowrap">{month}</span>
              </>
            ) : (
              <span className="font-medium text-ticket">Opening soon</span>
            )}
          </p>
        ) : (
          <p className="text-base">
            <DeadlineLine closesOn={opening.closesOn} basis={opening.deadlineBasis} />
          </p>
        )}
      </div>
      <h3 className="mt-1">{opening.title}</h3>
      {eventStart || eventEnd || place ? (
        <p className="mt-2 text-base">
          {eventStart || eventEnd ? (
            <>
              Market on <span className="type-nums whitespace-nowrap">{eventStart ?? eventEnd}</span>
              {eventStart && eventEnd ? (
                <>
                  –<span className="type-nums whitespace-nowrap">{eventEnd}</span>
                </>
              ) : null}
            </>
          ) : (
            "Market"
          )}
          {place ? <> at {place}</> : null}
        </p>
      ) : null}
      <p className="mt-2 text-base">{opening.summary}</p>
      {soon && opening.closesOn ? (
        <p className="mt-2 text-base">
          <DeadlineLine closesOn={opening.closesOn} basis={opening.deadlineBasis} />
        </p>
      ) : null}
      {estimated ? (
        <p className="mt-2 text-base font-medium text-ticket">Counted as the day before the market.</p>
      ) : null}
      {opening.feeLabel ? (
        <p className="mt-2 text-base">
          <span className="text-muted-foreground">Booth fee </span>
          <span className="type-nums">{opening.feeLabel}</span>
        </p>
      ) : null}
      {opening.requirements ? <p className="mt-2 text-base">{opening.requirements}</p> : null}
      {opening.requirementFlags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {opening.requirementFlags.map((flag) => (
            <li key={flag} className="stall-chip-sm bg-secondary px-2.5 py-1 text-sm font-medium">
              {REQUIREMENT_LABELS[flag]}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-base">
        <span className="text-muted-foreground">Looking for </span>
        {labels.length > 0 ? labels.join(", ") : "any vendor"}
      </p>
      {opening.applyUrl || opens || opening.organizerEmail || phoneHref ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          {opening.applyUrl ? (
            <a
              href={opening.applyUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Apply at ${opening.marketName}`}
              className={cn("inline-flex items-center bg-primary text-primary-foreground hover:bg-primary/90", actionButton)}
            >
              Apply
            </a>
          ) : null}
          {opens ? (
            <p className="text-base">
              Opens <span className="type-nums whitespace-nowrap">{opens}</span>
            </p>
          ) : null}
          {opening.organizerEmail || phoneHref ? (
            <p className="text-base">
              <span className="text-muted-foreground">Organizer </span>
              {opening.organizerEmail ? (
                <a href={`mailto:${opening.organizerEmail}`} className="text-primary">
                  {opening.organizerEmail}
                </a>
              ) : null}
              {opening.organizerEmail && phoneHref ? <span className="text-muted-foreground"> · </span> : null}
              {phoneHref && opening.organizerPhone ? (
                <a href={phoneHref} className="type-nums whitespace-nowrap text-primary">
                  {formatOrganizerPhone(opening.organizerPhone)}
                </a>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function OpportunitySection({
  title,
  lede,
  rows,
  soon,
}: {
  title: string;
  lede?: string;
  rows: MarketOpportunity[];
  soon: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="flex flex-wrap items-baseline gap-x-2">
          {title}
          <span className="type-nums text-base">{rows.length}</span>
        </h2>
        {lede ? <p className="mt-1 text-base text-muted-foreground">{lede}</p> : null}
      </div>
      <ul className="divide-y divide-border">
        {rows.map((opening) => (
          <OpportunityRow key={opening.id} opening={opening} soon={soon} />
        ))}
      </ul>
    </section>
  );
}

export function MarketOpportunitiesPanel({ opportunities }: { opportunities: MarketOpportunity[] }) {
  const [query, setQuery] = useState<OpportunityQuery>(OPEN_OPPORTUNITY_QUERY);
  const selected = useMemo(() => selectMarketOpportunities(opportunities, query), [opportunities, query]);
  if (opportunities.length === 0) {
    return (
      <section className="border border-border bg-card px-4 py-5">
        <h2>No openings right now</h2>
        <p className="mt-2 text-base text-muted-foreground">When a market posts a call for vendors, it shows up here.</p>
      </section>
    );
  }
  function choose<K extends keyof OpportunityQuery>(key: K, value: OpportunityQuery[K]) {
    setQuery((current) => ({ ...current, [key]: value }));
  }
  const empty = selected.open.length === 0 && selected.soon.length === 0;
  return (
    <div className="grid gap-4">
      <section className="border border-border bg-card px-4 py-4">
        <div className="grid gap-4">
          <FilterGroup label="Show">
            {LISTS.map((item) => (
              <FilterChip key={item.id} pressed={query.list === item.id} onPress={() => choose("list", item.id)}>
                {item.label}
              </FilterChip>
            ))}
          </FilterGroup>
          <FilterGroup label="Sort">
            {SORTS.map((item) => (
              <FilterChip key={item.id} pressed={query.sort === item.id} onPress={() => choose("sort", item.id)}>
                {item.label}
              </FilterChip>
            ))}
          </FilterGroup>
          {query.sort === "fee" || query.sort === "fee-desc" ? (
            <p className="text-sm text-muted-foreground">Sorted by the published amount. A range stays at the end.</p>
          ) : null}
          <FilterGroup label="Fee unit">
            <FilterChip pressed={query.feeUnit === "any"} onPress={() => choose("feeUnit", "any")}>
              Any unit
            </FilterChip>
            {FEE_UNITS.map((unit) => (
              <FilterChip key={unit} pressed={query.feeUnit === unit} onPress={() => choose("feeUnit", unit)}>
                {FEE_UNIT_LABELS[unit]}
              </FilterChip>
            ))}
          </FilterGroup>
          <FilterGroup label="Fee amount">
            <FilterChip pressed={query.maxFeeCents == null} onPress={() => choose("maxFeeCents", null)}>
              Any amount
            </FilterChip>
            {FEE_CAPS.map((cap) => (
              <FilterChip
                key={cap.cents}
                pressed={query.maxFeeCents === cap.cents}
                onPress={() => choose("maxFeeCents", cap.cents)}
              >
                {cap.label}
              </FilterChip>
            ))}
          </FilterGroup>
          <FilterGroup label="Deadline">
            {DEADLINES.map((item) => (
              <FilterChip key={item.id} pressed={query.deadline === item.id} onPress={() => choose("deadline", item.id)}>
                {item.label}
              </FilterChip>
            ))}
          </FilterGroup>
          <FilterGroup label="Requirements">
            <FilterChip pressed={query.requirement === "any"} onPress={() => choose("requirement", "any")}>
              Any requirement
            </FilterChip>
            {REQUIREMENT_FLAGS.map((flag) => (
              <FilterChip
                key={flag}
                pressed={query.requirement === flag}
                onPress={() => choose("requirement", flag)}
              >
                {REQUIREMENT_LABELS[flag]}
              </FilterChip>
            ))}
          </FilterGroup>
          {filtersAreOpen(query) ? null : (
            <button
              type="button"
              onClick={() => setQuery(OPEN_OPPORTUNITY_QUERY)}
              className="justify-self-start text-sm font-medium text-primary"
            >
              Clear filters
            </button>
          )}
        </div>
      </section>
      {empty ? (
        <section className="border border-border bg-card px-4 py-5">
          <h2>No openings match</h2>
          <p className="mt-2 text-base text-muted-foreground">Clear a filter to see the other calls.</p>
        </section>
      ) : (
        <>
          <OpportunitySection title="Open calls" rows={selected.open} soon={false} />
          <OpportunitySection
            title="Opening soon"
            lede="The organizer named a month."
            rows={selected.soon}
            soon
          />
        </>
      )}
    </div>
  );
}
