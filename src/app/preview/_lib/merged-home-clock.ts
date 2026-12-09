import { WEEKDAYS, provinceTz } from "@/lib/constants";
import { formatStallNote } from "@/lib/stall-note";
import { LAUNCH_TZ } from "@/lib/launch";
import {
  civilDateAtOffset,
  formatMonthDay,
  formatTime,
  inSeason,
  nextOpenSlot,
  parseHm,
  sessionToday,
  zonedParts,
  type NextOpenSlot,
} from "@/lib/schedule";
import type { StallRef } from "@/types/database";
import type { MergedChipKind, MergedMarketCard } from "@/app/preview/_lib/merged-home-data";

const MONTH_DAY = /^\d{2}-\d{2}$/;

function hoursPhrase(opens: string, closes: string) {
  return `${formatTime(opens)} to ${formatTime(closes)}`;
}

const phraseFormats = new Map<string, Intl.DateTimeFormat>();

function phraseFormat(kind: "month-day" | "year" | "weekday" | "today" | "ymd", tz: string) {
  const key = `${kind}:${tz}`;
  const cached = phraseFormats.get(key);
  if (cached) return cached;
  const formatter =
    kind === "month-day"
      ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, month: "2-digit", day: "2-digit" })
      : kind === "year"
        ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric" })
        : kind === "weekday"
          ? new Intl.DateTimeFormat("en-US", {
              timeZone: tz,
              weekday: "short",
              month: "short",
              day: "numeric",
            })
          : kind === "today"
            ? new Intl.DateTimeFormat("en-US", {
                timeZone: tz,
                weekday: "long",
                month: "short",
                day: "numeric",
              })
            : new Intl.DateTimeFormat("en-CA", {
                timeZone: tz,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              });
  phraseFormats.set(key, formatter);
  return formatter;
}

function monthDayNow(now: Date, tz: string) {
  const parts = phraseFormat("month-day", tz).formatToParts(now);
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${month}-${day}`;
}

function yearIfLater(when: Date, now: Date, tz: string) {
  const format = phraseFormat("year", tz);
  const year = format.format(when);
  return year !== format.format(now) ? year : null;
}

function datePhrase(offset: number, province: string, now: Date) {
  const tz = provinceTz(province);
  const when = civilDateAtOffset(now, offset, tz);
  const parts = phraseFormat("weekday", tz).formatToParts(when);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  const label = `${weekday}, ${month} ${day}`;
  const year = yearIfLater(when, now, tz);
  return year ? `${label}, ${year}` : label;
}

function backPhrase(schedules: HomeClockSchedule[], province: string, now: Date, weekday: number) {
  const rows = schedules.filter((row) => Number(row.weekday) === weekday);
  const slot = nextOpenSlot(rows, province, now);
  if (!slot) return null;
  const tz = provinceTz(province);
  const when = civilDateAtOffset(now, slot.offset, tz);
  const parts = phraseFormat("month-day", tz).formatToParts(when);
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!month || !day) return null;
  const label = formatMonthDay(`${month}-${day}`);
  const year = yearIfLater(when, now, tz);
  return year ? `${label}, ${year}` : label;
}

function sessionOnOffset(schedules: HomeClockSchedule[], offset: number, province: string, now: Date) {
  const tz = provinceTz(province);
  const { weekday } = zonedParts(now, tz);
  const day = (((weekday + offset) % 7) + 7) % 7;
  const when = civilDateAtOffset(now, offset, tz);
  return (
    schedules.find(
      (row) => Number(row.weekday) === day && inSeason(when, row.season_start, row.season_end, tz),
    ) ?? null
  );
}

function weekendOffsets(now: Date, tz: string) {
  const { weekday } = zonedParts(now, tz);
  if (weekday === 0) return { saturday: -1, sunday: 0 };
  if (weekday === 6) return { saturday: 0, sunday: 1 };
  const saturday = 6 - weekday;
  return { saturday, sunday: saturday + 1 };
}

function todaySession(schedules: HomeClockSchedule[], province: string, now: Date) {
  const tz = provinceTz(province);
  const { weekday, minutes } = zonedParts(now, tz);
  const rows = schedules.filter(
    (row) => Number(row.weekday) === weekday && inSeason(now, row.season_start, row.season_end, tz),
  );
  const open = rows.find((row) => minutes >= parseHm(row.opens_at) && minutes <= parseHm(row.closes_at));
  if (open) return open;
  const later = rows
    .filter((row) => parseHm(row.opens_at) > minutes)
    .sort((a, b) => parseHm(a.opens_at) - parseHm(b.opens_at))[0];
  if (later) return later;
  return rows.sort((a, b) => parseHm(b.closes_at) - parseHm(a.closes_at))[0] ?? null;
}

function seasonEndsToday(row: HomeClockSchedule, province: string, now: Date) {
  const end = row.season_end;
  if (!end || !MONTH_DAY.test(end)) return false;
  return end === monthDayNow(now, provinceTz(province));
}

export function compareMarkets(a: MergedMarketCard, b: MergedMarketCard) {
  const logo = Number(!a.logoUrl) - Number(!b.logoUrl);
  if (logo !== 0) return logo;
  const rank: Record<MergedChipKind, number> = { open: 0, later: 1, next: 2, done: 3 };
  const status = rank[a.chipKind] - rank[b.chipKind];
  if (status !== 0) return status;
  return a.name.localeCompare(b.name);
}

function marketCard(
  market: HomeClockMarket,
  chip: string,
  chipKind: MergedChipKind,
  when: string,
): MergedMarketCard {
  return {
    id: market.id,
    name: market.name,
    city: market.city,
    href: `/markets/${market.slug}`,
    logoUrl: market.logo_url,
    lat: market.lat,
    lng: market.lng,
    chip,
    chipKind,
    when,
  };
}

export function describeMarket(market: HomeClockMarket, schedules: HomeClockSchedule[], now: Date): {
  open: MergedMarketCard | null;
  later: MergedMarketCard | null;
  weekend: { card: MergedMarketCard; offset: number } | null;
} | null {
  if (!schedules.length) return null;
  const today = sessionToday(schedules, market.province, now);
  const tz = provinceTz(market.province);
  const offsets = weekendOffsets(now, tz);
  const saturday = sessionOnOffset(schedules, offsets.saturday, market.province, now);
  const sunday = sessionOnOffset(schedules, offsets.sunday, market.province, now);
  const row = todaySession(schedules, market.province, now);

  let open: MergedMarketCard | null = null;
  let later: MergedMarketCard | null = null;
  if ((today === "open" || today === "later") && row) {
    const hours = hoursPhrase(row.opens_at, row.closes_at);
    if (today === "open") {
      open = marketCard(
        market,
        seasonEndsToday(row, market.province, now) ? "Last day" : "Open now",
        "open",
        `Today · ${hours}`,
      );
    } else {
      later = marketCard(
        market,
        `Opens ${formatTime(row.opens_at)}`,
        "later",
        `Today · ${hours}`,
      );
    }
  }

  const candidates = [
    saturday ? { row: saturday, offset: offsets.saturday, day: WEEKDAYS[6] } : null,
    sunday ? { row: sunday, offset: offsets.sunday, day: WEEKDAYS[0] } : null,
  ].flatMap((item) => (item ? [item] : []));
  const upcoming = candidates
    .filter((item) => item.offset > 0 || (item.offset === 0 && today !== "done"))
    .sort((a, b) => a.offset - b.offset)[0];
  const shown = upcoming ?? [...candidates].sort((a, b) => b.offset - a.offset)[0];
  let weekend: { card: MergedMarketCard; offset: number } | null = null;
  if (shown) {
    const hoursRow = shown.offset === 0 && row ? row : shown.row;
    const hours = hoursPhrase(hoursRow.opens_at, hoursRow.closes_at);
    const past = shown.offset < 0 || (shown.offset === 0 && today === "done");
    const label = shown.offset === 0 ? "Today" : datePhrase(shown.offset, market.province, now);
    const back = past ? backPhrase(schedules, market.province, now, Number(hoursRow.weekday)) : null;
    const last = !past && shown.offset === 0 && seasonEndsToday(hoursRow, market.province, now);
    const when = past
      ? back
        ? `${hours}, back ${back}`
        : `${hours}, last one this season`
      : shown.offset === 0
        ? last
          ? `Today, last day · ${hours}`
          : `Today · ${hours}`
        : `${label} · ${hours}`;
    const chipKind: MergedChipKind = past
      ? "done"
      : shown.offset === 0 && today === "open"
        ? "open"
        : shown.offset === 0 && today === "later"
          ? "later"
          : "next";
    weekend = {
      offset: shown.offset,
      card: marketCard(market, shown.day, chipKind, when),
    };
  }

  if (!open && !later && !weekend) return null;
  return { open, later, weekend };
}

export function describeNear(market: HomeClockMarket, schedules: HomeClockSchedule[], now: Date): MergedMarketCard | null {
  if (market.lat == null || market.lng == null || !schedules.length) return null;
  const slot = nextOpenSlot(schedules, market.province, now);
  if (!slot) return null;
  const hours = hoursPhrase(slot.opensAt, slot.closesAt);
  if (slot.waitMinutes === 0) {
    const row = todaySession(schedules, market.province, now);
    const last = row != null && seasonEndsToday(row, market.province, now);
    return marketCard(market, last ? "Last day" : "Open now", "open", `Today · ${hours}`);
  }
  if (slot.offset === 0) {
    return marketCard(market, `Opens ${formatTime(slot.opensAt)}`, "later", `Today · ${hours}`);
  }
  const label = datePhrase(slot.offset, market.province, now);
  return marketCard(market, WEEKDAYS[slot.weekday] ?? label, "next", `${label} · ${hours}`);
}

function stallSchedules(stall: StallRef, schedules: HomeClockSchedule[]) {
  if (!stall.days.length) return [];
  const days = new Set(stall.days);
  return schedules.filter((row) => days.has(Number(row.weekday)));
}

type Visit = {
  market: HomeClockMarket;
  stall: StallRef;
  schedules: HomeClockSchedule[];
  slot: NextOpenSlot;
};

export function pickVisit<M extends HomeClockMarket, S extends HomeClockSchedule>(
  stalls: StallRef[],
  marketsById: Map<string, M>,
  schedulesByMarket: Map<string, S[]>,
  now: Date,
): Visit | null {
  let best: Visit | null = null;
  for (const stall of stalls) {
    const market = marketsById.get(stall.market_id);
    if (!market) continue;
    const schedules = stallSchedules(stall, schedulesByMarket.get(market.id) ?? []);
    const slot = nextOpenSlot(schedules, market.province, now);
    if (!slot) continue;
    if (!best || slot.waitMinutes < best.slot.waitMinutes) {
      best = { market, stall, schedules, slot };
    }
  }
  return best;
}

export function visitWhen(visit: Visit, now: Date) {
  const { slot, schedules, market } = visit;
  const hours = hoursPhrase(slot.opensAt, slot.closesAt);
  if (slot.waitMinutes === 0) {
    const openRow = todaySession(schedules, market.province, now);
    const last = openRow != null && seasonEndsToday(openRow, market.province, now);
    return {
      chip: last ? "Last day" : "Open today",
      chipKind: "open" as const,
      when: `Today · ${hours}`,
    };
  }
  if (slot.offset === 0) {
    return {
      chip: `Opens ${formatTime(slot.opensAt)}`,
      chipKind: "later" as const,
      when: `Today · ${hours}`,
    };
  }
  const label = datePhrase(slot.offset, market.province, now);
  return { chip: "Next market day", chipKind: "next" as const, when: `${label} · ${hours}` };
}

export function visitWhere(visit: Visit, now: Date) {
  const { slot, market, schedules } = visit;
  if (slot.waitMinutes === 0) {
    const row = todaySession(schedules, market.province, now);
    if (row && seasonEndsToday(row, market.province, now)) return `${market.name} · Today, last day`;
    return `${market.name} · Today`;
  }
  if (slot.offset === 0) return `${market.name} · Today, opens ${formatTime(slot.opensAt)}`;
  return `${market.name} · Next: ${datePhrase(slot.offset, market.province, now)}`;
}

export function todayLabel(now: Date) {
  const parts = phraseFormat("today", LAUNCH_TZ).formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${weekday}, ${month} ${day}`;
}

/** Fields the homepage clock reads. Full listing bodies stay on the server. */
export type HomeClockMarket = {
  id: string;
  name: string;
  slug: string;
  city: string;
  province: string;
  lat: number | null;
  lng: number | null;
  logo_url: string | null;
};

export type HomeClockSchedule = {
  market_id: string;
  weekday: number;
  opens_at: string;
  closes_at: string;
  season_start: string | null;
  season_end: string | null;
};

export type HomeClockSource = {
  markets: HomeClockMarket[];
  schedules: HomeClockSchedule[];
  products: { stalls: StallRef[] }[];
  vendors: { stalls: StallRef[] }[];
};

export type HomeClockView = {
  todayLabel: string;
  markets: {
    counts: { open: number; later: number; weekend: number };
    open: MergedMarketCard[];
    later: MergedMarketCard[];
    weekend: MergedMarketCard[];
    near: MergedMarketCard[];
  };
  products: Array<{
    chip: string;
    chipKind: MergedChipKind;
    when: string;
    marketName: string | null;
    marketHref: string | null;
    stall: string | null;
  }>;
  vendors: Array<string | null>;
};

/** Open, later, and weekend lists, plus the product and vendor lines that follow the clock. */
export function homeClockView(now: Date, source: HomeClockSource): HomeClockView {
  const schedulesByMarket = new Map<string, HomeClockSchedule[]>();
  for (const row of source.schedules) {
    const list = schedulesByMarket.get(row.market_id) ?? [];
    list.push(row);
    schedulesByMarket.set(row.market_id, list);
  }
  const marketsById = new Map(source.markets.map((market) => [market.id, market]));
  const open: MergedMarketCard[] = [];
  const later: MergedMarketCard[] = [];
  const weekendRanked: Array<{ card: MergedMarketCard; offset: number }> = [];
  const near: MergedMarketCard[] = [];
  for (const market of source.markets) {
    const marketSchedules = schedulesByMarket.get(market.id) ?? [];
    const described = describeMarket(market, marketSchedules, now);
    if (described?.open) open.push(described.open);
    if (described?.later) later.push(described.later);
    if (described?.weekend) weekendRanked.push(described.weekend);
    const nearby = describeNear(market, marketSchedules, now);
    if (nearby) near.push(nearby);
  }
  open.sort(compareMarkets);
  later.sort(compareMarkets);
  weekendRanked.sort((a, b) => a.offset - b.offset || a.card.name.localeCompare(b.card.name));
  const weekend = weekendRanked.map((item) => item.card);
  const products = source.products.map(({ stalls }) => {
    const visit = pickVisit(stalls, marketsById, schedulesByMarket, now);
    if (!visit) {
      return {
        chip: "See hours",
        chipKind: "next" as const,
        when: "See the vendor's markets",
        marketName: null,
        marketHref: null,
        stall: null,
      };
    }
    return {
      ...visitWhen(visit, now),
      marketName: visit.market.name,
      marketHref: `/markets/${visit.market.slug}`,
      stall: formatStallNote(visit.stall.stall),
    };
  });
  const vendors = source.vendors.map(({ stalls }) => {
    const visit = pickVisit(stalls, marketsById, schedulesByMarket, now);
    return visit ? visitWhere(visit, now) : null;
  });
  return {
    todayLabel: todayLabel(now),
    markets: {
      counts: { open: open.length, later: later.length, weekend: weekend.length },
      open,
      later,
      weekend,
      near,
    },
    products,
    vendors,
  };
}

