"use client";

import { Hours } from "@/components/hours";
import { siteCopy } from "@/content/site-copy";
import { WEEKDAYS, provinceTz } from "@/lib/constants";
import { formatHours, formatSeasonRange, formatTime, inSeason, sortScheduleRows, zonedParts } from "@/lib/schedule";
import { torontoDate } from "@/lib/selling";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import type { MarketProfilePreview } from "@/lib/market-profile";
import type { MarketSchedule } from "@/types/database";

const copy = siteCopy["/markets/[slug]"];
const MONTH_DAY = /^\d{2}-\d{2}$/;

function splitNote(raw: string | null | undefined): { heading: string | null; extra: string | null } {
  const text = raw?.trim() ?? "";
  if (!text) return { heading: null, extra: null };
  const sentence = text.match(/^(.+?)\.\s+([\s\S]+)$/);
  if (sentence) {
    return { heading: sentence[1].trim(), extra: sentence[2].trim() || null };
  }
  const semi = text.match(/^([^;]+);\s*(.+)$/);
  if (semi) {
    return { heading: semi[1].trim().replace(/\.$/, ""), extra: semi[2].trim() || null };
  }
  return { heading: text.replace(/\.$/, ""), extra: null };
}

function siblingEcho(extra: string | null, hide: boolean) {
  if (!extra || !hide) return extra;
  if (/separate from|north market|saturday farmers/i.test(extra)) return null;
  return extra;
}

function seasonLabel(rows: MarketSchedule[]) {
  const spans = rows.flatMap((row) => {
    const start = row.season_start && MONTH_DAY.test(row.season_start) ? row.season_start : null;
    const end = row.season_end && MONTH_DAY.test(row.season_end) ? row.season_end : null;
    if (!start && !end) return [];
    return [{ start, end }];
  });
  if (!spans.length) return null;
  const labels = new Set(spans.map((span) => formatSeasonRange(span.start, span.end)));
  if (labels.size === 1) return [...labels][0] ?? null;
  if (spans.some((span) => span.start && span.end && span.start > span.end)) return null;
  const starts = spans.flatMap((span) => {
    const bound = span.start ?? span.end;
    return bound ? [bound] : [];
  });
  const ends = spans.flatMap((span) => {
    const bound = span.end ?? span.start;
    return bound ? [bound] : [];
  });
  const min = [...starts].sort()[0];
  const max = [...ends].sort().at(-1);
  if (!min || !max) return null;
  return formatSeasonRange(min, max);
}

type HourSession = {
  id: string;
  weekday: number;
  today: boolean;
  extra: string | null;
  hours: string;
};

type HourGroup = {
  key: string;
  heading: string | null;
  season: string | null;
  sessions: HourSession[];
  hasToday: boolean;
};

function hourGroups(rows: MarketSchedule[], clock: Date, tz: string, hideSibling: boolean): HourGroup[] {
  const weekday = zonedParts(clock, tz).weekday;
  const sorted = sortScheduleRows(rows);
  const order: string[] = [];
  const buckets = new Map<string, MarketSchedule[]>();
  for (const row of sorted) {
    const { heading } = splitNote(row.notes);
    const key = heading
      ? `note:${heading.toLowerCase()}`
      : `season:${row.season_start ?? ""}:${row.season_end ?? ""}`;
    if (!buckets.has(key)) {
      buckets.set(key, []);
      order.push(key);
    }
    buckets.get(key)?.push(row);
  }
  const groups = order.flatMap((key) => {
    const list = buckets.get(key);
    if (!list?.length) return [];
    const { heading } = splitNote(list[0]?.notes);
    const sessions = list.map((row) => ({
      id: row.id,
      weekday: Number(row.weekday),
      today: Number(row.weekday) === weekday && inSeason(clock, row.season_start, row.season_end, tz),
      extra: siblingEcho(splitNote(row.notes).extra, hideSibling),
      hours: formatHours(row.opens_at, row.closes_at),
    }));
    return [{
      key,
      heading,
      season: seasonLabel(list),
      sessions,
      hasToday: sessions.some((session) => session.today),
    }];
  });
  return groups.sort((a, b) => Number(b.hasToday) - Number(a.hasToday));
}

function SessionGroup({ group }: { group: HourGroup }) {
  const title = [group.heading, group.season].filter(Boolean).join(" · ");
  return (
    <div>
      {title ? <p className="text-sm text-muted-foreground">{title}</p> : null}
      <ul className={title ? "mt-1" : undefined}>
        {group.sessions.map((session) => (
          <li
            key={session.id}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1",
              session.today && "-mx-2 bg-secondary px-2",
            )}
          >
            <p className="min-w-0 text-sm">
              <span className={cn("font-medium", session.today && "text-primary")}>
                {WEEKDAYS[session.weekday] ?? "Day"}
                {session.today ? " · Today" : ""}
              </span>
              {session.extra ? <span className="text-muted-foreground"> · {session.extra}</span> : null}
            </p>
            <Hours value={session.hours} className="text-sm font-medium text-foreground" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function specialHoursLabel(opensAt: string | null, closesAt: string | null) {
  if (!opensAt || !closesAt) return "closed";
  return `${formatTime(opensAt)} to ${formatTime(closesAt)}`;
}

export function HoursCard({
  data,
  nowMs,
  compact = false,
}: {
  data: MarketProfilePreview;
  nowMs: number;
  compact?: boolean;
}) {
  const now = useNow(nowMs);
  const clock = new Date(now);
  const hideSibling = Boolean(data.siblingNote);
  const blocks = data.showSeasons
    ? data.seasonPlaces.map((place) => ({
        id: place.label,
        title: `${place.label} · ${place.place}`,
        rows: place.schedules,
        tz: provinceTz(place.province),
      }))
    : [{
        id: data.market.id,
        title: null as string | null,
        rows: data.schedules,
        tz: provinceTz(data.market.province),
      }];
  const hasRows = blocks.some((block) => block.rows.length > 0);

  return (
    <div className="bg-card p-5 ring-1 ring-board">
      <h2>{copy.hours}</h2>
      {hasRows ? (
        <div className="mt-3 flex flex-col gap-4">
          {blocks.map((block) => {
            const groups = hourGroups(block.rows, clock, block.tz, hideSibling);
            if (!groups.length) return null;
            const shown = compact
              ? groups.map((group) => ({
                  ...group,
                  sessions: group.sessions.filter((session) => session.today).slice(0, 2),
                })).filter((group) => group.sessions.length)
              : groups;
            if (!shown.length && compact) {
              const first = groups[0];
              if (!first) return null;
              return (
                <div key={block.id}>
                  {block.title ? <p className="text-sm font-medium">{block.title}</p> : null}
                  <SessionGroup group={{ ...first, sessions: first.sessions.slice(0, 1) }} />
                </div>
              );
            }
            return (
              <div key={block.id} className="flex flex-col gap-3">
                {block.title ? <p className="text-sm font-medium">{block.title}</p> : null}
                {shown.map((group) => (
                  <SessionGroup key={group.key} group={group} />
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Schedule coming soon.</p>
      )}
      {data.overrides.some((row) => row.date >= torontoDate(clock)) ? (
        <ul className="mt-3 grid gap-1">
          {data.overrides.filter((row) => row.date >= torontoDate(clock)).map((row) => {
            const label = new Intl.DateTimeFormat("en-CA", {
              timeZone: "America/Toronto",
              weekday: "short",
              month: "short",
              day: "numeric",
            }).format(new Date(`${row.date}T12:00:00`));
            return (
              <li key={row.date} className="text-sm">
                {label}, {row.closed ? "closed" : specialHoursLabel(row.opensAt, row.closesAt)}
                {row.date === torontoDate(clock) ? ", today" : ""}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
