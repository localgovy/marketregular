import type { MarketPortalListing, MarketPortalSchedule, MarketRosterStall } from "@/lib/market-portal";

export type DeskPreviewScene = "week" | "clear" | "draft" | "empty" | "hours-full";

export const DESK_PREVIEW_SCENES: { id: DeskPreviewScene; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "clear", label: "Clear" },
  { id: "draft", label: "Draft" },
  { id: "empty", label: "Empty" },
  { id: "hours-full", label: "Hours full" },
];

const PREVIEW_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

function stall(
  partial: Pick<MarketRosterStall, "vendor_id" | "vendor_name" | "vendor_slug" | "stall" | "days" | "claimed" | "created_here" | "editable"> &
    Partial<MarketRosterStall>,
): MarketRosterStall {
  return {
    about: null,
    website: null,
    instagram: null,
    tiktok: null,
    facebook: null,
    phone: null,
    email: null,
    logo_url: null,
    tags: [],
    ...partial,
  };
}

const weekSchedules: MarketPortalSchedule[] = [
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01", weekday: 0, opens_at: "10:00", closes_at: "17:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02", weekday: 2, opens_at: "09:00", closes_at: "19:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03", weekday: 3, opens_at: "09:00", closes_at: "19:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04", weekday: 4, opens_at: "09:00", closes_at: "19:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05", weekday: 5, opens_at: "09:00", closes_at: "19:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa06", weekday: 6, opens_at: "07:00", closes_at: "17:00", season_start: null, season_end: null, notes: null },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa07", weekday: 0, opens_at: "10:00", closes_at: "15:00", season_start: "12-01", season_end: "12-24", notes: "Holiday hours" },
];

const weekStalls: MarketRosterStall[] = [
  stall({
    vendor_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    vendor_name: "Carousel Bakery",
    vendor_slug: "carousel-bakery",
    stall: "South Market · 14",
    days: [0, 2, 4, 6],
    claimed: true,
    created_here: false,
    editable: false,
  }),
  stall({
    vendor_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
    vendor_name: "Kozlik’s Canadian Mustard",
    vendor_slug: "kozliks-canadian-mustard",
    stall: null,
    days: [6],
    claimed: false,
    created_here: false,
    editable: false,
  }),
  stall({
    vendor_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3",
    vendor_name: "Honey World",
    vendor_slug: "honey-world",
    stall: "Lower level · 22",
    days: [0, 6],
    claimed: false,
    created_here: true,
    editable: true,
    about: "Ontario honey and beeswax.",
    tags: ["honey"],
  }),
  stall({
    vendor_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4",
    vendor_name: "Mike’s Fish Market",
    vendor_slug: "mikes-fish-market",
    stall: "South Market · 8",
    days: [5, 6],
    claimed: false,
    created_here: true,
    editable: false,
  }),
  stall({
    vendor_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5",
    vendor_name: "Giftworks",
    vendor_slug: "giftworks",
    stall: "North Market · 2",
    days: [1],
    claimed: false,
    created_here: false,
    editable: false,
  }),
];

function listing(overrides: Partial<MarketPortalListing> = {}): MarketPortalListing {
  return {
    id: PREVIEW_ID,
    slug: "st-lawrence-market",
    name: "St. Lawrence Market",
    about: "Toronto’s historic public market includes the South Market’s specialty food merchants, artisans and prepared-food businesses.",
    address: "91–95 Front Street East",
    city: "Toronto",
    province: "ON",
    postal_code: "M5E 1C3",
    website: "https://www.stlawrencemarket.com/",
    instagram: null,
    tiktok: null,
    facebook: null,
    phone: "416-392-7219",
    email: "stlawrencemarket@toronto.ca",
    logo_url: null,
    tags: ["produce", "bakery", "indoor", "year-round", "accessible"],
    maintenance_opt_outs: ["hours", "roster"],
    status: "published",
    created_count: 2,
    schedules: weekSchedules.map((row) => ({ ...row })),
    stalls: weekStalls.map((row) => ({ ...row, tags: [...row.tags], days: [...row.days] })),
    ...overrides,
  };
}

function fullSchedules(): MarketPortalSchedule[] {
  return Array.from({ length: 24 }, (_, index) => {
    const hour = 7 + (index % 8);
    const minute = index % 2 === 0 ? "00" : "30";
    const seasonal = index >= 14;
    return {
      id: `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, "0")}`,
      weekday: index % 7,
      opens_at: `${String(hour).padStart(2, "0")}:${minute}`,
      closes_at: `${String(hour + 4).padStart(2, "0")}:${minute}`,
      season_start: seasonal ? "05-01" : null,
      season_end: seasonal ? "10-31" : null,
      notes: null,
    };
  });
}

export function parseDeskPreviewScene(value: string | undefined): DeskPreviewScene {
  if (value === "clear" || value === "draft" || value === "empty" || value === "hours-full") return value;
  return "week";
}

export function deskPreviewListing(scene: DeskPreviewScene): MarketPortalListing {
  if (scene === "clear") {
    return listing({
      stalls: weekStalls.map((row) => {
        if (row.vendor_id.endsWith("2")) return { ...row, stall: "Lower level · 3", days: [...row.days], tags: [...row.tags] };
        if (row.vendor_id.endsWith("5")) return { ...row, days: [6], tags: [...row.tags] };
        return { ...row, days: [...row.days], tags: [...row.tags] };
      }),
    });
  }
  if (scene === "draft") return listing({ status: "draft" });
  if (scene === "empty") {
    return listing({
      status: "draft",
      about: null,
      phone: null,
      email: null,
      website: null,
      tags: [],
      created_count: 0,
      schedules: [],
      stalls: [],
    });
  }
  if (scene === "hours-full") {
    return listing({
      schedules: fullSchedules(),
      stalls: weekStalls.filter((row) => row.vendor_id.endsWith("1")).map((row) => ({ ...row, days: [0, 6], tags: [...row.tags] })),
      created_count: 0,
    });
  }
  return listing();
}
