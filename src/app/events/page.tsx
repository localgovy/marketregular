import type { Metadata } from "next";
import { EventsCalendar } from "@/components/events-calendar";
import { EventsWeekList } from "@/components/events-week-list";
import { loadCalendarHours } from "@/lib/calendar-hours";
import { copyText, siteCopy } from "@/content/site-copy";
import { breadcrumbJsonLd, EVENTS_CRUMB, HOME_CRUMB, pageMeta } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { serverNowMs } from "@/lib/clock";
import { upcomingByDay } from "@/lib/upcoming";
import type { Market, MarketSchedule } from "@/types/database";

export const metadata: Metadata = pageMeta({
  title: copyText(siteCopy["/events"].title),
  path: "/events",
  description: copyText(siteCopy["/events"].description),
});

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; d?: string }>;
}) {
  const [{ m, d }, hours] = await Promise.all([searchParams, loadCalendarHours()]);
  const { markets, schedules } = hours;

  const scheduleMap = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = scheduleMap.get(row.market_id) ?? [];
    list.push(row);
    scheduleMap.set(row.market_id, list);
  }
  const week = upcomingByDay(markets as Market[], scheduleMap);
  const nowMs = serverNowMs();

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <JsonLd data={breadcrumbJsonLd([HOME_CRUMB, EVENTS_CRUMB])} />
      <h1>{siteCopy["/events"].h1}</h1>
      <p className="type-lede mt-2 mb-8 max-w-2xl text-muted-foreground">
        {copyText(siteCopy["/events"].lede)}
      </p>
      <EventsCalendar
        markets={markets.map((market) => ({
          id: market.id,
          slug: market.slug,
          name: market.name,
          city: market.city,
          address: market.address,
          lat: market.lat,
          lng: market.lng,
          rating_avg: market.rating_avg,
          review_count: market.review_count,
        }))}
        schedules={schedules}
        initialMonth={m}
        initialDay={d}
        nowMs={nowMs}
      />
      <EventsWeekList groups={week} />
    </div>
  );
}
