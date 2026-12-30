import { formatTime } from "@/lib/schedule";
import { torontoDate } from "@/lib/selling";

const DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  weekday: "short",
  month: "short",
  day: "numeric",
});

const TIME = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function clock(iso: string) {
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return "";
  const parts = TIME.formatToParts(new Date(instant));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return formatTime(`${hour}:${minute}`);
}

export function pickupChoiceLabel(
  option: { date: string; kind: "pickup" | "preorder"; startsAt: string; endsAt: string },
  now = new Date(),
) {
  const hours = `${clock(option.startsAt)} to ${clock(option.endsAt)}`;
  if (option.kind === "pickup" && option.date === torontoDate(now)) return `Today, ${hours}`;
  const instant = Date.parse(option.startsAt);
  const day = Number.isFinite(instant) ? DAY.format(new Date(instant)) : option.date;
  return `${day}, ${hours}`;
}
