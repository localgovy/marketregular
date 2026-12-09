import type { Metadata } from "next";
import Link from "next/link";
import { BackButton } from "@/components/back-button";
import { BrowseLinks } from "@/components/browse-links";
import { JsonLd } from "@/components/json-ld";
import { MarketDayList } from "@/components/market-day-list";
import { OpenTodaySplit } from "@/components/open-today-split";
import { listMarkets, listSchedules, listStalls } from "@/lib/data/catalog";
import {
  dayName,
  daySlug,
  marketsOnWeekday,
  scheduleMapFrom,
} from "@/lib/landing";
import { serverNowMs } from "@/lib/clock";
import { copyText, siteCopy } from "@/content/site-copy";
import { LAUNCH_TZ } from "@/lib/launch";
import { zonedParts } from "@/lib/schedule";
import { breadcrumbJsonLd, itemListJsonLd, MARKETS_CRUMB, pageMeta } from "@/lib/seo";

/** Which weekday it is can wait an hour. Open, later, and closed follow the browser clock. */
export const revalidate = 86400;

export const metadata: Metadata = pageMeta({
  title: copyText(siteCopy["/markets/open-today"].title),
  path: "/markets/open-today",
  description: copyText(siteCopy["/markets/open-today"].description),
});

export default async function OpenTodayPage() {
  const now = new Date(serverNowMs());
  const { weekday } = zonedParts(now, LAUNCH_TZ);
  const [markets, schedules, stalls] = await Promise.all([
    listMarkets(),
    listSchedules(),
    listStalls(),
  ]);
  const scheduleMap = scheduleMapFrom(schedules);
  const today = marketsOnWeekday({ weekday, markets, scheduleMap, stalls, now });
  const tomorrow = marketsOnWeekday({
    weekday: (weekday + 1) % 7,
    markets,
    scheduleMap,
    stalls,
    now,
  });

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10">
      <JsonLd
        data={breadcrumbJsonLd([
          MARKETS_CRUMB,
          { name: siteCopy["/markets/open-today"].crumb, path: "/markets/open-today" },
        ])}
      />
      <JsonLd
        data={itemListJsonLd({
          name: copyText(siteCopy["/markets/open-today"].listName),
          path: "/markets/open-today",
          items: today.map((row) => ({
            name: row.market.name,
            path: `/markets/${row.market.slug}`,
          })),
        })}
      />
      <BackButton href="/markets" />
      <h1>{copyText(siteCopy["/markets/open-today"].h1)}</h1>
      <OpenTodaySplit rows={today} weekday={weekday} nowMs={now.getTime()} />

      {tomorrow.length ? (
        <section className="mt-8">
          <h2>{siteCopy["/markets/open-today"].tomorrow}</h2>
          <p className="mt-1 text-base text-muted-foreground">
            {tomorrow.length} {tomorrow.length === 1 ? "market" : "markets"} on{" "}
            <Link
              href={`/markets/day/${daySlug(weekday + 1)}`}
              className="font-medium text-foreground hover:underline"
            >
              {dayName(weekday + 1)}
            </Link>
            .
          </p>
          <MarketDayList rows={tomorrow.slice(0, 6)} nowMs={now.getTime()} />
          {tomorrow.length > 6 ? (
            <p className="mt-2 text-sm">
              <Link
                href={`/markets/day/${daySlug(weekday + 1)}`}
                className="font-medium text-primary hover:underline"
              >
                {copyText(siteCopy["/markets/open-today"].allDayMarkets, {
                  count: tomorrow.length,
                  day: dayName(weekday + 1),
                })}
              </Link>
            </p>
          ) : null}
        </section>
      ) : null}

      <BrowseLinks className="mt-10" />
    </div>
  );
}
