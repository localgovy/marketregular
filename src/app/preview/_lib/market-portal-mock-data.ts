import { WEEKDAYS } from "@/lib/constants";
import { MARKET_SCHEDULE_CAP } from "@/lib/market-portal";
import { formatHours, parseHm } from "@/lib/schedule";
import { torontoDate, torontoWeekday } from "@/lib/selling";

export type Scene =
  | "week"
  | "clear"
  | "draft"
  | "empty"
  | "hours-full"
  | "hours-range"
  | "signed-out"
  | "listings"
  | "awaiting"
  | "rejected"
  | "access";

export type View = "week" | "hours" | "vendors" | "listing";

export type Ownership = "claimed" | "created" | "directory" | "pending";

export type KeepReason = "deleted" | "order" | "market" | "request" | "review";

export type Upkeep = "marketregular" | "manual" | "sections";

export type Session = {
  id: string;
  weekday: number;
  opens: string;
  closes: string;
  seasonStart: string;
  seasonEnd: string;
  note: string;
};

export type Vendor = {
  id: string;
  name: string;
  stall: string;
  days: number[];
  ownership: Ownership;
  about: string;
  tags: string[];
  phone: string;
  email: string;
  website: string;
  instagram: string;
  tiktok: string;
  facebook: string;
  keep: KeepReason;
};

export type DeskState = {
  name: string;
  slug: string;
  published: boolean;
  about: string;
  phone: string;
  email: string;
  website: string;
  instagram: string;
  tiktok: string;
  facebook: string;
  tags: string[];
  address: string;
  city: string;
  province: string;
  postal: string;
  logoUrl: string | null;
  upkeep: Upkeep;
  sections: string[];
  sessions: Session[];
  vendors: Vendor[];
};

export type DayPoint = {
  year: number;
  month: number;
  day: number;
  weekday: number;
  minutes: number;
};

export type Attention = {
  id: string;
  title: string;
  body: string;
  view: View;
  vendorId?: string;
};

export const PUBLIC_PREVIEW = "/preview/market-profile?market=st-lawrence-market";

export const PREVIEW_SCENES: { id: Scene; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "clear", label: "Clear" },
  { id: "draft", label: "Draft" },
  { id: "empty", label: "Empty" },
  { id: "hours-full", label: "Hours full" },
  { id: "hours-range", label: "Hours range" },
  { id: "signed-out", label: "Signed out" },
  { id: "listings", label: "Your markets" },
  { id: "awaiting", label: "Awaiting review" },
  { id: "rejected", label: "Turned down" },
  { id: "access", label: "No access" },
];

const SCENES = new Set<string>(PREVIEW_SCENES.map((scene) => scene.id));

export function parseScene(value: string | undefined): Scene {
  if (value && SCENES.has(value)) return value as Scene;
  return "week";
}

export function parseView(value: string | null): View | null {
  if (value === "week" || value === "hours" || value === "vendors" || value === "listing") return value;
  return null;
}

export function defaultView(scene: Scene): View {
  if (scene === "hours-full" || scene === "hours-range") return "hours";
  return "week";
}

export function isEntryScene(scene: Scene) {
  return scene === "signed-out" || scene === "listings" || scene === "awaiting" || scene === "rejected" || scene === "access";
}

export const DIRECTORY: { id: string; name: string; keep: KeepReason }[] = [
  { id: "future-bakery", name: "Future Bakery", keep: "market" },
  { id: "olympic-cheese", name: "Olympic Cheese Mart", keep: "review" },
  { id: "chris-cheese", name: "Chris’ Cheesemongers", keep: "order" },
  { id: "busters", name: "Buster’s Sea Cove", keep: "request" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const regularHours: Session[] = [
  { id: "sun", weekday: 0, opens: "10:00", closes: "17:00", seasonStart: "", seasonEnd: "", note: "" },
  { id: "tue", weekday: 2, opens: "09:00", closes: "19:00", seasonStart: "", seasonEnd: "", note: "" },
  { id: "wed", weekday: 3, opens: "09:00", closes: "19:00", seasonStart: "", seasonEnd: "", note: "" },
  { id: "thu", weekday: 4, opens: "09:00", closes: "19:00", seasonStart: "", seasonEnd: "", note: "" },
  { id: "fri", weekday: 5, opens: "09:00", closes: "19:00", seasonStart: "", seasonEnd: "", note: "" },
  { id: "sat", weekday: 6, opens: "07:00", closes: "17:00", seasonStart: "", seasonEnd: "", note: "" },
  {
    id: "sun-holiday",
    weekday: 0,
    opens: "10:00",
    closes: "15:00",
    seasonStart: "12-01",
    seasonEnd: "12-24",
    note: "Holiday hours",
  },
];

function vendor(
  partial: Pick<Vendor, "id" | "name" | "stall" | "days" | "ownership" | "keep"> & Partial<Vendor>,
): Vendor {
  return {
    about: "",
    phone: "",
    email: "",
    website: "",
    instagram: "",
    tiktok: "",
    facebook: "",
    ...partial,
    days: [...partial.days],
    tags: [...(partial.tags ?? [])],
  };
}

const roster: Vendor[] = [
  vendor({
    id: "carousel",
    name: "Carousel Bakery",
    stall: "South Market · 14",
    days: [0, 2, 4, 6],
    ownership: "claimed",
    keep: "review",
  }),
  vendor({
    id: "kozliks",
    name: "Kozlik’s Canadian Mustard",
    stall: "",
    days: [6],
    ownership: "directory",
    keep: "order",
  }),
  vendor({
    id: "honey",
    name: "Honey World",
    stall: "Lower level · 22",
    days: [0, 6],
    ownership: "created",
    about: "Ontario honey and beeswax.",
    tags: ["honey"],
    keep: "deleted",
  }),
  vendor({
    id: "mikes",
    name: "Mike’s Fish Market",
    stall: "South Market · 8",
    days: [5, 6],
    ownership: "pending",
    keep: "request",
  }),
  vendor({
    id: "giftworks",
    name: "Giftworks",
    stall: "North Market · 2",
    days: [1],
    ownership: "directory",
    keep: "market",
  }),
];

const profile = {
  name: "St. Lawrence Market",
  slug: "st-lawrence-market",
  about:
    "Toronto’s historic public market includes the South Market’s specialty food merchants, artisans and prepared-food businesses.",
  phone: "416-392-7219",
  email: "stlawrencemarket@toronto.ca",
  website: "https://www.stlawrencemarket.com/",
  instagram: "",
  tiktok: "",
  facebook: "",
  tags: ["produce", "bakery", "cheese", "meat", "seafood", "prepared-food", "crafts", "indoor", "year-round", "accessible"],
  address: "91–95 Front Street East",
  city: "Toronto",
  province: "ON",
  postal: "M5E 1C3",
  logoUrl: null,
  upkeep: "marketregular" as const,
  sections: [] as string[],
};

function cloneSessions(sessions: Session[]) {
  return sessions.map((session) => ({ ...session }));
}

function cloneVendors(vendors: Vendor[]) {
  return vendors.map((item) => vendor(item));
}

function base(overrides: Partial<DeskState> = {}): DeskState {
  return {
    ...profile,
    tags: [...profile.tags],
    published: true,
    sessions: cloneSessions(regularHours),
    vendors: cloneVendors(roster),
    ...overrides,
  };
}

function fullSessions(): Session[] {
  const sessions: Session[] = [];
  for (let index = 0; index < MARKET_SCHEDULE_CAP; index += 1) {
    const weekday = index % 7;
    const hour = 7 + (index % 8);
    const minute = index % 2 === 0 ? "00" : "30";
    const seasonal = index >= 14;
    sessions.push({
      id: `full-${index}`,
      weekday,
      opens: `${String(hour).padStart(2, "0")}:${minute}`,
      closes: `${String(hour + 4).padStart(2, "0")}:${minute}`,
      seasonStart: seasonal ? "05-01" : "",
      seasonEnd: seasonal ? "10-31" : "",
      note: "",
    });
  }
  return sessions;
}

export function createFixture(scene: Scene): DeskState {
  if (scene === "clear") {
    return base({
      vendors: cloneVendors(roster).map((item) => {
        if (item.id === "kozliks") return { ...item, stall: "Lower level · 3" };
        if (item.id === "giftworks") return { ...item, days: [6] };
        return item;
      }),
    });
  }
  if (scene === "draft") return base({ published: false });
  if (scene === "empty") {
    return base({
      published: false,
      about: "",
      phone: "",
      email: "",
      website: "",
      tags: [],
      sessions: [],
      vendors: [],
    });
  }
  if (scene === "hours-full") {
    return base({
      sessions: fullSessions(),
      vendors: cloneVendors(roster).filter((item) => item.id === "carousel"),
    });
  }
  if (scene === "signed-out" || scene === "listings" || scene === "awaiting" || scene === "rejected" || scene === "access") {
    return base();
  }
  return base();
}

export function torontoPoint(now = new Date()): DayPoint {
  const [year, month, day] = torontoDate(now).split("-").map(Number);
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Toronto",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(clock.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(clock.find((part) => part.type === "minute")?.value ?? "0");
  return {
    year,
    month,
    day,
    weekday: torontoWeekday(now),
    minutes: hour * 60 + minute,
  };
}

export function shiftDay(point: DayPoint, offset: number): DayPoint {
  const date = new Date(Date.UTC(point.year, point.month - 1, point.day + offset));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: (((point.weekday + offset) % 7) + 7) % 7,
    minutes: 0,
  };
}

export function weekPoints(now = new Date()) {
  const today = torontoPoint(now);
  const sunday = shiftDay(today, -today.weekday);
  return Array.from({ length: 7 }, (_, index) => {
    const point = shiftDay(sunday, index);
    return { ...point, today: point.year === today.year && point.month === today.month && point.day === today.day };
  });
}

function monthDayKey(month: number, day: number) {
  return month * 100 + day;
}

function seasonKey(value: string) {
  return Number(value.slice(0, 2)) * 100 + Number(value.slice(3, 5));
}

export function inSeason(session: Session, month: number, day: number) {
  if (!session.seasonStart || !session.seasonEnd) return true;
  const key = monthDayKey(month, day);
  const start = seasonKey(session.seasonStart);
  const end = seasonKey(session.seasonEnd);
  if (start <= end) return key >= start && key <= end;
  return key >= start || key <= end;
}

export function sessionsOn(sessions: Session[], point: Pick<DayPoint, "weekday" | "month" | "day">) {
  return sessions
    .filter((session) => session.weekday === point.weekday && inSeason(session, point.month, point.day))
    .sort((left, right) => left.opens.localeCompare(right.opens));
}

export function nextSession(sessions: Session[], now = new Date()) {
  const today = torontoPoint(now);
  for (let offset = 0; offset < 14; offset += 1) {
    const point = offset === 0 ? today : shiftDay(today, offset);
    const rows = sessionsOn(sessions, point);
    const open = offset === 0 ? rows.filter((session) => parseHm(session.closes) > today.minutes) : rows;
    if (open.length) return { point, sessions: open };
  }
  return null;
}

export function openWeekdays(sessions: Session[]) {
  return [...new Set(sessions.map((session) => session.weekday))].sort((left, right) => left - right);
}

export function attentionItems(state: DeskState): Attention[] {
  const items: Attention[] = [];
  if (!state.published) {
    items.push({
      id: "draft",
      title: "Shoppers can’t see this market yet",
      body: "This listing is still a draft.",
      view: "listing",
    });
  }
  if (!state.sessions.length) {
    items.push({
      id: "hours",
      title: "No hours yet",
      body: "Add the days this market is open.",
      view: "hours",
    });
  }
  const open = new Set(openWeekdays(state.sessions));
  for (const item of state.vendors) {
    if (!item.stall.trim()) {
      items.push({
        id: `stall-${item.id}`,
        title: `${item.name} needs a vendor label`,
        body: "Add a booth or row shoppers can find.",
        view: "vendors",
        vendorId: item.id,
      });
    }
    if (!state.sessions.length) continue;
    const closed = item.days.filter((day) => !open.has(day));
    if (closed.length) {
      items.push({
        id: `day-${item.id}`,
        title: `${item.name} is scheduled on a closed day`,
        body: closed.map((day) => WEEKDAYS[day]).join(", "),
        view: "vendors",
        vendorId: item.id,
      });
    }
  }
  return items;
}

export function ownershipCopy(ownership: Ownership) {
  if (ownership === "claimed") return "The vendor runs this listing.";
  if (ownership === "created") return "Added by this market.";
  if (ownership === "pending") return "Claim under review.";
  return "Directory listing.";
}

export function daysLabel(days: number[]) {
  return [...days].sort((left, right) => left - right).map((day) => WEEKDAYS[day]).join(", ");
}

export function seasonLabel(start: string, end: string) {
  if (!start || !end) return null;
  const side = (value: string) => `${MONTHS[Number(value.slice(0, 2)) - 1]} ${Number(value.slice(3, 5))}`;
  return `${side(start)}–${side(end)}`;
}

export function monthName(month: number) {
  return MONTHS[month - 1] ?? "";
}

export function hoursLabel(opens: string, closes: string) {
  return formatHours(opens, closes);
}

export function scheduledVendors(vendors: Vendor[], weekday: number) {
  return vendors.filter((item) => item.days.includes(weekday));
}

export function sameSession(left: Session, right: Pick<Session, "weekday" | "opens" | "closes" | "seasonStart" | "seasonEnd">) {
  return (
    left.weekday === right.weekday &&
    left.opens === right.opens &&
    left.closes === right.closes &&
    left.seasonStart === right.seasonStart &&
    left.seasonEnd === right.seasonEnd
  );
}

export function removalCode(keep: KeepReason) {
  if (keep === "deleted") return "deleted";
  return `kept:${keep}`;
}
