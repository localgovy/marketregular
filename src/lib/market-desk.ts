import { WEEKDAYS } from "@/lib/constants";
import type { MarketPortalSchedule, MarketRosterStall } from "@/lib/market-portal";
import { parseHm } from "@/lib/schedule";
import { torontoDate, torontoWeekday } from "@/lib/selling";

export type DeskView = "week" | "hours" | "vendors" | "find" | "listing" | "analytics";

export type DayPoint = {
  year: number;
  month: number;
  day: number;
  weekday: number;
  minutes: number;
};

export type DeskAttention = {
  id: string;
  title: string;
  body: string;
  view: DeskView;
  vendorId?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function parseDeskView(value: string | null): DeskView {
  if (value === "hours" || value === "vendors" || value === "find" || value === "listing" || value === "analytics") return value;
  return "week";
}

export function torontoPoint(now = new Date()): DayPoint {
  const [year, month, day] = torontoDate(now).split("-").map(Number);
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Toronto",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(clock.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(clock.find((part) => part.type === "minute")?.value ?? "0");
  return {
    year,
    month,
    day,
    weekday: torontoWeekday(now),
    minutes: hour * 60 + minute,
  };
}

export function shiftDay(point: DayPoint, offset: number): DayPoint {
  const date = new Date(Date.UTC(point.year, point.month - 1, point.day + offset));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: (((point.weekday + offset) % 7) + 7) % 7,
    minutes: 0,
  };
}

export function weekPoints(now = new Date()) {
  const today = torontoPoint(now);
  const sunday = shiftDay(today, -today.weekday);
  return Array.from({ length: 7 }, (_, index) => {
    const point = shiftDay(sunday, index);
    return { ...point, today: point.year === today.year && point.month === today.month && point.day === today.day };
  });
}

function seasonKey(value: string) {
  return Number(value.slice(0, 2)) * 100 + Number(value.slice(3, 5));
}

export function sessionInSeason(session: MarketPortalSchedule, month: number, day: number) {
  if (!session.season_start || !session.season_end) return true;
  const key = month * 100 + day;
  const start = seasonKey(session.season_start);
  const end = seasonKey(session.season_end);
  if (start <= end) return key >= start && key <= end;
  return key >= start || key <= end;
}

export function sessionsOn(schedules: MarketPortalSchedule[], point: Pick<DayPoint, "weekday" | "month" | "day">) {
  return schedules
    .filter((session) => session.weekday === point.weekday && sessionInSeason(session, point.month, point.day))
    .sort((left, right) => left.opens_at.localeCompare(right.opens_at));
}

export function nextMarketSession(schedules: MarketPortalSchedule[], now = new Date()) {
  const today = torontoPoint(now);
  for (let offset = 0; offset < 14; offset += 1) {
    const point = offset === 0 ? today : shiftDay(today, offset);
    const rows = sessionsOn(schedules, point);
    const open = offset === 0 ? rows.filter((session) => parseHm(session.closes_at) > today.minutes) : rows;
    if (open.length) return { point, sessions: open };
  }
  return null;
}

export function monthName(month: number) {
  return MONTHS[month - 1] ?? "";
}

export function seasonLabel(start: string | null, end: string | null) {
  if (!start || !end) return null;
  const side = (value: string) => `${MONTHS[Number(value.slice(0, 2)) - 1]} ${Number(value.slice(3, 5))}`;
  return `${side(start)}–${side(end)}`;
}

export function ownershipCopy(stall: MarketRosterStall) {
  if (stall.claimed) return "The vendor runs this listing.";
  if (stall.created_here && !stall.editable) return "Claim under review.";
  if (stall.created_here) return "Added by this market.";
  return "Directory listing.";
}

export function daysLabel(days: number[]) {
  return [...days].sort((left, right) => left - right).map((day) => WEEKDAYS[day]).join(", ");
}

export function deskAttention(
  status: "draft" | "published",
  schedules: MarketPortalSchedule[],
  stalls: MarketRosterStall[],
  openDays: number[],
): DeskAttention[] {
  const items: DeskAttention[] = [];
  if (status !== "published") {
    items.push({
      id: "draft",
      title: "Shoppers can’t see this market yet",
      body: "This listing is still a draft.",
      view: "listing",
    });
  }
  if (!schedules.length) {
    items.push({
      id: "hours",
      title: "No hours yet",
      body: "Add the days this market is open.",
      view: "hours",
    });
  }
  const open = new Set(openDays);
  for (const stall of stalls) {
    if (!stall.stall?.trim()) {
      items.push({
        id: `stall-${stall.vendor_id}`,
        title: `${stall.vendor_name} needs a vendor label`,
        body: "Add a booth or row shoppers can find.",
        view: "vendors",
        vendorId: stall.vendor_id,
      });
    }
    if (!schedules.length) continue;
    const closed = stall.days.filter((day) => !open.has(day));
    if (closed.length) {
      items.push({
        id: `day-${stall.vendor_id}`,
        title: `${stall.vendor_name} is scheduled on a closed day`,
        body: closed.map((day) => WEEKDAYS[day]).join(", "),
        view: "vendors",
        vendorId: stall.vendor_id,
      });
    }
  }
  return items;
}

/** Vendors who would be left on a weekday that no longer has hours. */
export function vendorsBlockedByNextHours(
  schedules: readonly { id: string; weekday: number }[],
  stalls: readonly { vendor_name: string; days: number[] }[],
  scheduleId: string | null,
  nextWeekday: number | null,
) {
  const open = new Set<number>();
  for (const row of schedules) {
    if (scheduleId && row.id === scheduleId) continue;
    open.add(row.weekday);
  }
  if (nextWeekday != null) open.add(nextWeekday);
  const names: string[] = [];
  for (const stall of stalls) {
    if (stall.days.some((day) => !open.has(day)) && !names.includes(stall.vendor_name)) {
      names.push(stall.vendor_name);
    }
  }
  return names;
}

export function blockedHoursMessage(names: string[]) {
  return `These vendors would be left on a day with no hours: ${names.join(", ")}. Change their days first.`;
}
