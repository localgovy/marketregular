"use client";

import { MarketDayList } from "@/components/market-day-list";
import { siteCopy } from "@/content/site-copy";
import { dayName, type MarketDayRow } from "@/lib/landing";
import { LAUNCH_CITY, LAUNCH_TZ } from "@/lib/launch";
import { sessionIsOpen } from "@/lib/open-state";
import { zonedParts } from "@/lib/schedule";
import { useNow } from "@/lib/use-now";

/**
 * Which halls are open, still to come, or finished moves with the clock.
 * The page can stay cached for an hour; the split does not.
 */
export function OpenTodaySplit({
  rows,
  weekday,
  nowMs,
}: {
  rows: MarketDayRow[];
  weekday: number;
  nowMs: number;
}) {
  const now = useNow(nowMs);
  const clock = new Date(now);
  const { minutes } = zonedParts(clock, LAUNCH_TZ);
  const openNow = rows.filter((row) => sessionIsOpen(row, clock));
  const laterToday = rows.filter((row) => !sessionIsOpen(row, clock) && row.opensMinutes > minutes);
  const closed = rows.filter((row) => !sessionIsOpen(row, clock) && row.opensMinutes <= minutes);
  const day = dayName(weekday);

  return (
    <>
      <p className="type-lede mt-2 max-w-2xl text-muted-foreground">
        {rows.length
          ? `${rows.length} ${LAUNCH_CITY} ${rows.length === 1 ? "market runs" : "markets run"} on ${day}. ${openNow.length ? `${openNow.length} ${openNow.length === 1 ? "is" : "are"} open right now.` : "None are open at this hour."}`
          : `No ${LAUNCH_CITY} market in the directory runs on ${day}.`}
      </p>

      {openNow.length ? (
        <section className="mt-8">
          <h2>{siteCopy["/markets/open-today"].openRightNow}</h2>
          <MarketDayList rows={openNow} nowMs={now} />
        </section>
      ) : null}

      {laterToday.length ? (
        <section className="mt-8">
          <h2>{siteCopy["/markets/open-today"].openingLater}</h2>
          <MarketDayList rows={laterToday} nowMs={now} />
        </section>
      ) : null}

      {closed.length ? (
        <section className="mt-8">
          <h2>{siteCopy["/markets/open-today"].alreadyClosed}</h2>
          <MarketDayList rows={closed} nowMs={now} />
        </section>
      ) : null}
    </>
  );
}
