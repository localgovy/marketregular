import { checkoutExpiresAt, type MarketPickupSession, type PickupWindow } from "@/lib/sale-windows";
import { inSeason } from "@/lib/schedule";
import { torontoDate, torontoInstant, torontoWeekday } from "@/lib/selling";

const TORONTO = "America/Toronto";
const PREORDER_HORIZON_DAYS = 14;
const PREORDER_DATE_LIMIT = 3;

export type PickupDateKind = "pickup" | "preorder";

export type PickupDateOption = {
  date: string;
  kind: PickupDateKind;
  startsAt: string;
  endsAt: string;
  orderBy: string;
};

export type MarketDateOverride = {
  date: string;
  closed: boolean;
  opensAt: string | null;
  closesAt: string | null;
};

export type PickupDateInput = {
  now: Date;
  pickup: boolean;
  preorder: boolean;
  reserve: boolean;
  vendorDays: number[];
  schedules: MarketPickupSession[];
  overrides?: readonly MarketDateOverride[];
};

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

/** Civil date `offset` days after the Toronto date of `now`. */
export function torontoDateOffset(now: Date, offset: number) {
  const today = torontoDate(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  const shifted = new Date(Date.UTC(year, month - 1, day + offset, 16, 0, 0));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function weekdayOf(date: string) {
  const noon = torontoInstant(date, "12:00");
  return noon ? torontoWeekday(new Date(noon)) : 0;
}

function overrideOn(date: string, overrides: readonly MarketDateOverride[] | undefined) {
  return overrides?.find((row) => row.date === date) ?? null;
}

function sessionsOnDate(
  date: string,
  vendorDays: number[],
  schedules: MarketPickupSession[],
  overrides: readonly MarketDateOverride[] | undefined,
) {
  const weekday = weekdayOf(date);
  if (!vendorDays.includes(weekday)) return [];
  const special = overrideOn(date, overrides);
  if (special?.closed) return [];
  if (special && special.opensAt && special.closesAt) {
    const startsAt = torontoInstant(date, special.opensAt);
    const endsAt = torontoInstant(date, special.closesAt);
    if (!startsAt || !endsAt || startsAt >= endsAt) return [];
    return [{ startsAt, endsAt }];
  }
  const noon = torontoInstant(date, "12:00");
  if (!noon) return [];
  const clock = new Date(noon);
  return schedules
    .filter((session) => session.weekday === weekday && inSeason(clock, session.seasonStart, session.seasonEnd, TORONTO))
    .flatMap((session): PickupWindow[] => {
      const startsAt = torontoInstant(date, session.opensAt);
      const endsAt = torontoInstant(date, session.closesAt);
      if (!startsAt || !endsAt || startsAt >= endsAt) return [];
      return [{ startsAt, endsAt }];
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt));
}

function sameDayWindow(now: Date, sessions: PickupWindow[], reserve: boolean) {
  const instant = now.getTime();
  const open = sessions.find((session) => Date.parse(session.endsAt) > instant);
  if (!open) return null;
  if (!reserve && !checkoutExpiresAt(now, open)) return null;
  return open;
}

function midnightBefore(date: string) {
  return torontoInstant(date, "00:00");
}

/**
 * Dates a shopper can still order for. Pickup is today only. Preorder offers the
 * next three later market days within 14 days, and ordering ends at midnight
 * the night before. A closed date is never offered.
 */
export function pickupDatesFor(input: PickupDateInput): PickupDateOption[] {
  const days = [...new Set(input.vendorDays.map(Number).filter((day) => day >= 0 && day <= 6))];
  if (!days.length || !input.schedules.length) return [];
  const today = torontoDate(input.now);
  const options: PickupDateOption[] = [];

  if (input.pickup) {
    const sessions = sessionsOnDate(today, days, input.schedules, input.overrides);
    const window = sameDayWindow(input.now, sessions, input.reserve);
    if (window) {
      const expiry = input.reserve ? window.endsAt : checkoutExpiresAt(input.now, window);
      if (expiry) {
        options.push({
          date: today,
          kind: "pickup",
          startsAt: window.startsAt,
          endsAt: window.endsAt,
          orderBy: expiry,
        });
      }
    }
  }

  if (input.preorder) {
    let found = 0;
    for (let offset = 1; offset <= PREORDER_HORIZON_DAYS && found < PREORDER_DATE_LIMIT; offset += 1) {
      const date = torontoDateOffset(input.now, offset);
      const orderBy = midnightBefore(date);
      if (!orderBy || input.now.getTime() >= Date.parse(orderBy)) continue;
      const sessions = sessionsOnDate(date, days, input.schedules, input.overrides);
      const window = sessions[0];
      if (!window) continue;
      options.push({
        date,
        kind: "preorder",
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        orderBy,
      });
      found += 1;
    }
  }

  return options;
}

export function pickupDateStillOpen(option: PickupDateOption, now: Date) {
  return now.getTime() < Date.parse(option.orderBy) && now.getTime() < Date.parse(option.endsAt);
}

export function findPickupDate(options: PickupDateOption[], date: string, kind?: PickupDateKind) {
  return options.find((option) => option.date === date && (kind == null || option.kind === kind)) ?? null;
}
