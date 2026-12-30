import { mock } from "node:test";
import { torontoDateOffset } from "../../src/lib/pickup-dates.ts";
import { torontoDate, torontoInstant, torontoWeekday } from "../../src/lib/selling.ts";

export const BASE = Date.parse("2027-01-06T15:00:00.000Z"); // Wednesday, 10 AM Toronto

let depth = 0;

export function startTestClock() {
  if (depth > 0) {
    depth += 1;
    return;
  }
  const days = Number(process.env.TEST_CLOCK_SHIFT_DAYS ?? 0);
  mock.timers.enable({ apis: ["Date"], now: BASE + days * 86_400_000 });
  depth = 1;
}

export function restoreTestClock() {
  if (depth < 1) return;
  depth -= 1;
  if (depth === 0) mock.timers.reset();
}

export function clockDate(offsetDays = 0) {
  return torontoDateOffset(new Date(), offsetDays);
}

export function clockInstant(date: string, hm: string) {
  const iso = torontoInstant(date, hm);
  if (!iso) throw new Error(`Bad Toronto time ${date} ${hm}`);
  return iso;
}

export function todayPickup() {
  const date = clockDate(0);
  return {
    pickup_on: date,
    pickup_starts_at: clockInstant(date, "09:00"),
    pickup_ends_at: clockInstant(date, "19:00"),
    order_by: clockInstant(date, "18:00"),
  };
}

export function openPickup() {
  const today = todayPickup();
  const next = clockDate(1);
  return {
    ...today,
    pickup_ends_at: clockInstant(next, "19:00"),
    order_by: clockInstant(next, "18:00"),
  };
}

export function nextWeekdayPickup(weekday: number) {
  let offset = 1;
  while (torontoWeekday(new Date(clockInstant(clockDate(offset), "12:00"))) !== weekday) offset += 1;
  const date = clockDate(offset);
  return {
    pickup_on: date,
    pickup_starts_at: clockInstant(date, "09:00"),
    pickup_ends_at: clockInstant(date, "19:00"),
    order_by: clockInstant(clockDate(offset - 1), "23:59"),
  };
}

export function torontoStamp(date: string, hm: string) {
  return clockInstant(date, hm);
}

export { torontoDate };
