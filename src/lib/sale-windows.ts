import { reservesAtStall } from "@/lib/product-hits";
import { inSeason } from "@/lib/schedule";
import { saleOffer, torontoDate, torontoInstant, torontoWeekday, type SaleOffer } from "@/lib/selling";

const TORONTO = "America/Toronto";
const MIN_CHECKOUT_MS = 30 * 60_000;
const CHECKOUT_BUFFER_MS = 5 * 60_000;
const CHECKOUT_DURATION_MS = 2 * 60 * 60_000;

export type MarketPickupSession = {
  weekday: number;
  opensAt: string;
  closesAt: string;
  seasonStart: string | null;
  seasonEnd: string | null;
};

export type PickupWindow = { startsAt: string; endsAt: string };

/** Match one actual session, including markets with a break between sessions. */
export function marketPickupWindow(now: Date, sessions: MarketPickupSession[], bookedTime?: string) {
  const day = torontoDate(now);
  const weekday = torontoWeekday(now);
  const booked = bookedTime ? torontoInstant(day, bookedTime) : null;
  if (bookedTime && !booked) return null;
  const instant = booked ? Date.parse(booked) : now.getTime();
  return sessions.flatMap((session): PickupWindow[] => {
    if (session.weekday !== weekday || !inSeason(now, session.seasonStart, session.seasonEnd, TORONTO)) return [];
    const opens = torontoInstant(day, session.opensAt);
    const ends = torontoInstant(day, session.closesAt);
    if (!opens || !ends || opens >= ends || Date.parse(ends) <= instant || (booked && booked < opens)) return [];
    return [{ startsAt: booked ?? opens, endsAt: ends }];
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt))[0] ?? null;
}

export function checkoutExpiresAt(now: Date, pickup: PickupWindow | null) {
  const expiry = Math.floor(Math.min(now.getTime() + CHECKOUT_DURATION_MS,
    pickup ? Date.parse(pickup.endsAt) : Infinity) / 1000) * 1000;
  if (!(expiry - now.getTime() >= MIN_CHECKOUT_MS + CHECKOUT_BUFFER_MS)) return null;
  return new Date(expiry).toISOString();
}

export type SaleRoster = {
  days: number[];
  schedules: Array<{
    weekday: number;
    opens_at: string;
    closes_at: string;
    season_start: string | null;
    season_end: string | null;
  }>;
};

export type SaleWindows = { pay: boolean; reserve: boolean };

/** One pass over the roster. Pay needs time left to check out. A reservation only needs the window. */
export function saleWindows(now: Date, markets: SaleRoster[]): SaleWindows {
  let pay = false;
  let reserve = false;
  for (const market of markets) {
    if (pay && reserve) break;
    const days = new Set(market.days.map(Number).filter((day) => day >= 0 && day <= 6));
    const sessions = market.schedules.flatMap((row): MarketPickupSession[] => {
      if (!days.has(row.weekday)) return [];
      return [{
        weekday: row.weekday,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
        seasonStart: row.season_start,
        seasonEnd: row.season_end,
      }];
    });
    const window = marketPickupWindow(now, sessions);
    if (!window) continue;
    reserve = true;
    if (!pay && checkoutExpiresAt(now, window)) pay = true;
  }
  return { pay, reserve };
}

/** Preorder can start any day. Pickup uses the windows already computed for this vendor. */
export function lineCanStart(input: {
  pickup: boolean;
  preorder: boolean;
  reserve: boolean;
  windows: SaleWindows;
}) {
  if (input.preorder) return true;
  if (!input.pickup) return false;
  return input.reserve ? input.windows.reserve : input.windows.pay;
}

/** Preorder can start any day. Pickup can start only while a rostered window still has time to pay. A reservation needs the window, not the pay buffer. */
export function saleCanStart(input: {
  pickup: boolean;
  preorder: boolean;
  reserve: boolean;
  now: Date;
  markets: SaleRoster[];
}) {
  if (input.preorder) return true;
  if (!input.pickup) return false;
  return lineCanStart({
    pickup: input.pickup,
    preorder: false,
    reserve: input.reserve,
    windows: saleWindows(input.now, input.markets),
  });
}

export function checkoutCanStillOpen(expiresAt: string, now = new Date()) {
  return Date.parse(expiresAt) - now.getTime() > MIN_CHECKOUT_MS;
}

export function pickupWindowOpen(pickup: PickupWindow | null, now: Date) {
  return !!pickup && Date.parse(pickup.startsAt) < Date.parse(pickup.endsAt) &&
    now.getTime() < Date.parse(pickup.endsAt);
}

export function webConfirmationCause(fulfillment: string, pickup: PickupWindow | null, now: Date) {
  if (!pickup && fulfillment === "preorder") return "schedule";
  return pickupWindowOpen(pickup, now) ? null : "closed";
}

/** Present only on a line that can be bought. The clock turns this into Buy or Reserve. */
export type SaleClockInput = {
  category: string | null;
  containsAlcohol: boolean;
  priceCents: number | null;
  cardSalesOpen: boolean;
  pickup: boolean;
  preorder: boolean;
};

export function offerOnClock(
  line: SaleClockInput & { id: string; vendorSlug: string },
  windows: SaleWindows,
): SaleOffer | null {
  return saleOffer({
    id: line.id,
    vendorSlug: line.vendorSlug,
    canBuy: true,
    category: line.category,
    containsAlcohol: line.containsAlcohol,
    priceCents: line.priceCents,
    cardSalesOpen: line.cardSalesOpen,
    canStart: lineCanStart({
      pickup: line.pickup,
      preorder: line.preorder,
      reserve: reservesAtStall(line.category, line.containsAlcohol),
      windows,
    }),
  });
}

export function saleOfferAt<T extends { id: string; saleOffer: SaleOffer | null; saleInput?: SaleClockInput }>(
  item: T,
  vendorSlug: string,
  windows: SaleWindows,
): T {
  if (!item.saleInput) return item;
  const next = offerOnClock({ ...item.saleInput, id: item.id, vendorSlug }, windows);
  const current = item.saleOffer;
  if (!next && !current) return item;
  if (next && current && next.href === current.href && next.label === current.label) return item;
  return { ...item, saleOffer: next };
}
