"use client";

import Link from "next/link";
import { offsetToWeekday, whenWord } from "@/lib/landing";
import { useNow } from "@/lib/use-now";

/** “today” / “tomorrow” from the browser clock, so the day page can stay cached. */
export function DayWhenWord({ weekday, nowMs }: { weekday: number; nowMs: number }) {
  const now = useNow(nowMs);
  return whenWord(weekday, new Date(now));
}

/** Hidden while this weekday is today. The label appears as soon as the clock rolls over. */
export function OpenTodayLink({ weekday, nowMs }: { weekday: number; nowMs: number }) {
  const now = useNow(nowMs);
  if (offsetToWeekday(weekday, new Date(now)) === 0) return null;
  return (
    <Link href="/markets/open-today" className="text-base font-medium hover:underline">
      Open today
    </Link>
  );
}
