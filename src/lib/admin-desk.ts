import { priceCents } from "@/lib/vendor-portal";

/** Days the admin picked that the market is actually open. */
export function rosterDayChoice(
  selected: readonly number[],
  open: readonly number[],
): { error: string } | { days: number[] } {
  if (!open.length) return { error: "That market has no hours yet." };
  const openDays = new Set(open);
  const days = [
    ...new Set(selected.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)),
  ];
  if (!days.length) return { error: "Pick at least one day the market is open." };
  if (days.some((day) => !openDays.has(day))) return { error: "Pick days the market is open." };
  return { days };
}

/** Dollars with at most two places, or an error. Empty is no price. */
export function adminMenuPrice(raw: string): { error: string } | { cents: number | null } {
  const price = priceCents(raw);
  if (price === "bad") return { error: "That price is not allowed." };
  return { cents: price };
}

/** A weekday select value. `Number("")` is 0, so a missing field is not Sunday. */
export function scheduleWeekday(raw: string): number | null {
  const text = raw.trim();
  if (!/^[0-6]$/.test(text)) return null;
  return Number(text);
}
