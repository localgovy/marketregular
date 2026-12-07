import { WEEKDAYS, provinceTz } from "@/lib/constants";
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
  type ScheduleRow,
} from "@/lib/schedule";
import type { SaleOffer } from "@/lib/selling";

const MONTH_DAY = /^\d{2}-\d{2}$/;

export const HERO_PLATE_COUNT = 5;

export type MergedChipKind = "open" | "later" | "done" | "next";

export type MergedMarketCard = {
  id: string;
  name: string;
  city: string;
  href: string;
  logoUrl: string | null;
  lat: number | null;
  lng: number | null;
  chip: string;
  chipKind: MergedChipKind;
  when: string;
};

export type MergedHeroPlate = {
  href: string;
  imageUrl: string;
  alt: string;
  price: string | null;
  title: string;
  caption: string;
  saleOffer: SaleOffer | null;
};

/** A published market plus the rows the browser needs to recompute open, later, and weekend. */
export type HomeClockMarket = {
  id: string;
  name: string;
  city: string;
  href: string;
  logoUrl: string | null;
  lat: number | null;
  lng: number | null;
  province: string;
  schedules: ScheduleRow[];
};

export type HeroPlateProduct = {
  name: string;
  href: string;
  imageUrl: string;
  price: string | null;
  vendorName: string;
  vendorHref: string;
  saleOffer: SaleOffer | null;
};

export function hoursPhrase(opens: string, closes: string) {
  return `${formatTime(opens)} to ${formatTime(closes)}`;
}

export function torontoYmd(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LAUNCH_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "2026";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/** A timestamp on the next Toronto calendar day, so a cached page can carry both heroes. */
export function nextCivilInstant(now: Date) {
  const day = torontoYmd(now);
  let cursor = now.getTime() + 20 * 60 * 60 * 1000;
  for (let step = 0; step < 4; step += 1) {
    const probe = new Date(cursor);
    if (torontoYmd(probe) !== day) return probe;
    cursor += 6 * 60 * 60 * 1000;
  }
  return new Date(cursor);
}

export function todayLabel(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LAUNCH_TZ,
    weekday: "long",
    month: "short",
    day: "numeric",
  }).formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${weekday}, ${month} ${day}`;
}

export function daySeed(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleRows<T>(rows: T[], seed: number) {
  const random = mulberry32(seed);
  const copy = [...rows];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap]!;
    copy[swap] = current!;
  }
  return copy;
}

function monthDayNow(now: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${month}-${day}`;
}

function yearIfLater(when: Date, now: Date, tz: string) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric" });
  const year = format.format(when);
  return year !== format.format(now) ? year : null;
}

export function datePhrase(offset: number, province: string, now: Date) {
  const tz = provinceTz(province);
  const when = civilDateAtOffset(now, offset, tz);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(when);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  const label = `${weekday}, ${month} ${day}`;
  const year = yearIfLater(when, now, tz);
  return year ? `${label}, ${year}` : label;
}

function backPhrase(schedules: ScheduleRow[], province: string, now: Date, weekday: number) {
  const rows = schedules.filter((row) => Number(row.weekday) === weekday);
  const slot = nextOpenSlot(rows, province, now);
  if (!slot) return null;
  const tz = provinceTz(province);
  const when = civilDateAtOffset(now, slot.offset, tz);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(when);
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!month || !day) return null;
  const label = formatMonthDay(`${month}-${day}`);
  const year = yearIfLater(when, now, tz);
  return year ? `${label}, ${year}` : label;
}

function sessionOnOffset(schedules: ScheduleRow[], offset: number, province: string, now: Date) {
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

export function todaySession(schedules: ScheduleRow[], province: string, now: Date) {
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

export function seasonEndsToday(row: ScheduleRow, province: string, now: Date) {
  const end = row.season_end;
  if (!end || !MONTH_DAY.test(end)) return false;
  return end === monthDayNow(now, provinceTz(province));
}

function compareMarkets(a: MergedMarketCard, b: MergedMarketCard) {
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
    href: market.href,
    logoUrl: market.logoUrl,
    lat: market.lat,
    lng: market.lng,
    chip,
    chipKind,
    when,
  };
}

function describeMarket(market: HomeClockMarket, now: Date): {
  open: MergedMarketCard | null;
  later: MergedMarketCard | null;
  weekend: { card: MergedMarketCard; offset: number } | null;
} | null {
  const schedules = market.schedules;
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

function describeNear(market: HomeClockMarket, now: Date): MergedMarketCard | null {
  const schedules = market.schedules;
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

export function homeMarketLists(markets: readonly HomeClockMarket[], now: Date) {
  const open: MergedMarketCard[] = [];
  const later: MergedMarketCard[] = [];
  const weekendRanked: Array<{ card: MergedMarketCard; offset: number }> = [];
  const near: MergedMarketCard[] = [];
  for (const market of markets) {
    const described = describeMarket(market, now);
    if (described?.open) open.push(described.open);
    if (described?.later) later.push(described.later);
    if (described?.weekend) weekendRanked.push(described.weekend);
    const nearby = describeNear(market, now);
    if (nearby) near.push(nearby);
  }
  open.sort(compareMarkets);
  later.sort(compareMarkets);
  weekendRanked.sort(
    (a, b) => a.offset - b.offset || a.card.name.localeCompare(b.card.name),
  );
  const weekend = weekendRanked.map((item) => item.card);
  return {
    counts: { open: open.length, later: later.length, weekend: weekend.length },
    open,
    later,
    weekend,
    near,
  };
}

export function preferDistinctVendors<T extends { vendorId: string }>(rows: T[], limit: number) {
  const primary: T[] = [];
  const extra: T[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.vendorId)) extra.push(row);
    else {
      seen.add(row.vendorId);
      primary.push(row);
    }
  }
  return [...primary, ...extra].slice(0, limit);
}

export function platesFromProducts(products: readonly HeroPlateProduct[], now: Date): MergedHeroPlate[] {
  const random = mulberry32(daySeed(`plates:${torontoYmd(now)}`));
  const pool = [...products].filter((product) => product.imageUrl);
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = pool[index];
    pool[index] = pool[swap]!;
    pool[swap] = current!;
  }
  return preferDistinctVendors(
    pool.map((product) => ({
      vendorId: product.vendorHref,
      href: product.href,
      imageUrl: product.imageUrl,
      alt: product.name,
      price: product.price,
      title: product.name,
      caption: `${product.vendorName} menu`,
      saleOffer: product.saleOffer,
    })),
    HERO_PLATE_COUNT,
  ).map((row) => ({
    href: row.href,
    imageUrl: row.imageUrl,
    alt: row.alt,
    price: row.price,
    title: row.title,
    caption: row.caption,
    saleOffer: row.saleOffer,
  }));
}

/** One stall's next session. The browser picks the soonest again as the clock moves. */
export type HomeVisitClock = {
  marketName: string;
  marketHref: string;
  province: string;
  stall: string | null;
  schedules: ScheduleRow[];
};

export function soonestVisit(visits: readonly HomeVisitClock[], now: Date): HomeVisitClock | null {
  let best: { visit: HomeVisitClock; wait: number } | null = null;
  for (const visit of visits) {
    const slot = nextOpenSlot(visit.schedules, visit.province, now);
    if (!slot) continue;
    if (!best || slot.waitMinutes < best.wait) best = { visit, wait: slot.waitMinutes };
  }
  return best?.visit ?? null;
}

export function visitChip(
  visit: HomeVisitClock,
  now: Date,
): { chip: string; chipKind: MergedChipKind; when: string } | null {
  const slot = nextOpenSlot(visit.schedules, visit.province, now);
  if (!slot) return null;
  const hours = hoursPhrase(slot.opensAt, slot.closesAt);
  if (slot.waitMinutes === 0) {
    const openRow = todaySession(visit.schedules, visit.province, now);
    const last = openRow != null && seasonEndsToday(openRow, visit.province, now);
    return {
      chip: last ? "Last day" : "Open today",
      chipKind: "open",
      when: `Today · ${hours}`,
    };
  }
  if (slot.offset === 0) {
    return {
      chip: `Opens ${formatTime(slot.opensAt)}`,
      chipKind: "later",
      when: `Today · ${hours}`,
    };
  }
  const label = datePhrase(slot.offset, visit.province, now);
  return { chip: "Next market day", chipKind: "next", when: `${label} · ${hours}` };
}

export function visitWhereLine(visit: HomeVisitClock, now: Date): string | null {
  const slot = nextOpenSlot(visit.schedules, visit.province, now);
  if (!slot) return null;
  if (slot.waitMinutes === 0) {
    const row = todaySession(visit.schedules, visit.province, now);
    if (row && seasonEndsToday(row, visit.province, now)) return `${visit.marketName} · Today, last day`;
    return `${visit.marketName} · Today`;
  }
  if (slot.offset === 0) return `${visit.marketName} · Today, opens ${formatTime(slot.opensAt)}`;
  return `${visit.marketName} · Next: ${datePhrase(slot.offset, visit.province, now)}`;
}

/** Sampled photos for this Toronto day, or the product fallback when that day was not cached. */
export function heroPlates(
  byDay: Readonly<Record<string, MergedHeroPlate[]>>,
  products: readonly HeroPlateProduct[],
  now: Date,
) {
  const stored = byDay[torontoYmd(now)];
  if (stored?.length) return stored;
  return platesFromProducts(products, now);
}
