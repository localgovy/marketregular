import "server-only";

import { unstable_cache } from "next/cache";
import { listMarkets, listSchedules } from "@/lib/data/catalog";
import {
  DIRECTORY_CACHE_BUDGET,
  DIRECTORY_TAG,
  PUBLISHED_ROWS_REVALIDATE_SECONDS,
  serializedBytes,
} from "@/lib/directory-cache";
import type { EventMarket } from "@/lib/events-month";
import { torontoYmd } from "@/lib/events-month";
import type { Market, MarketSchedule } from "@/types/database";

export type CalendarHours = {
  markets: EventMarket[];
  schedules: MarketSchedule[];
};

function slimMarket(market: Market): EventMarket {
  return {
    id: market.id,
    slug: market.slug,
    name: market.name,
    address: market.address,
    city: market.city,
    lat: market.lat,
    lng: market.lng,
    rating_avg: market.rating_avg,
    review_count: market.review_count,
  };
}

async function readCalendarHours(): Promise<CalendarHours> {
  const [markets, schedules] = await Promise.all([listMarkets(), listSchedules()]);
  return { markets: markets.map(slimMarket), schedules };
}

const loadCachedCalendarHours = unstable_cache(
  async (day: string): Promise<CalendarHours> => {
    const payload = await readCalendarHours();
    if (serializedBytes(payload) > DIRECTORY_CACHE_BUDGET) {
      throw new Error(`calendar hours over cache budget ${day}`);
    }
    return payload;
  },
  ["calendar-hours-v1"],
  { revalidate: PUBLISHED_ROWS_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] },
);

/**
 * Markets and hours for the calendar. Open now is classified by the caller
 * on each request. An oversized payload is not stored.
 */
export async function loadCalendarHours(now = new Date()): Promise<CalendarHours> {
  try {
    return await loadCachedCalendarHours(torontoYmd(now));
  } catch (error) {
    console.error("calendar hours", error instanceof Error ? error.message : "failed");
    return readCalendarHours();
  }
}
