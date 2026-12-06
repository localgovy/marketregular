import { WEEKDAYS } from "@/lib/constants";
import { formatHours } from "@/lib/schedule";

export type Scene =
  | "day"
  | "setup"
  | "claim"
  | "signed-out"
  | "listings"
  | "rejected"
  | "access"
  | "unavailable"
  | "selling-off"
  | "payments-unavailable"
  | "checking"
  | "payouts-off"
  | "fee-cancelled"
  | "fee-paid"
  | "sales-closed"
  | "unaffiliated"
  | "markets-full"
  | "menu-full";

export const ENTRY_SCENES: readonly Scene[] = ["signed-out", "listings", "rejected", "access", "unavailable", "claim"];

export type View = "today" | "orders" | "products" | "markets" | "payments" | "profile" | "updates" | "storefront";

export const VIEWS: View[] = ["today", "orders", "products", "markets", "payments", "profile", "updates", "storefront"];

export type OrderStatus =
  | "new"
  | "confirmed"
  | "ready"
  | "collected"
  | "cancelled"
  | "refund"
  | "refunded"
  | "disputed"
  | "reserved"
  | "partial"
  | "pending"
  | "expired";

export type Upkeep = "marketregular" | "manual" | "sections";

export type FeeNote = "cancelled" | "paid" | null;

export type OrderFilter = "all" | "new" | "confirmed" | "ready" | "collected" | "history";

export type ProductFilter = "all" | "sale" | "listing";

export type PaymentState = "none" | "checking" | "active";

export type MockOrder = {
  id: string;
  buyer: string;
  item: string;
  qty: number;
  totalCents: number;
  method: "pickup" | "preorder";
  status: OrderStatus;
  time: string;
  deadline?: string;
  note?: string;
  email?: string;
};

export type MockProduct = {
  id: string;
  name: string;
  priceCents: number | null;
  section: string;
  sale: boolean;
  pickup: boolean;
  preorder: boolean;
  alcohol: boolean;
  description: string;
  terms: string;
  season: string;
  dietary: string[];
  photoUrl: string | null;
};

export type MockMarket = {
  id: string;
  name: string;
  days: number[];
  booth: string;
  notes: string;
};

export type MockProfile = {
  name: string;
  about: string;
  phone: string;
  email: string;
  website: string;
  instagram: string;
  tiktok: string;
  facebook: string;
  logoUrl: string | null;
  tags: string[];
  slug: string;
};

export type MockState = {
  approval: boolean;
  claim: "none" | "pending";
  payment: PaymentState;
  published: boolean;
  paused: boolean;
  markets: MockMarket[];
  products: MockProduct[];
  orders: MockOrder[];
  profile: MockProfile;
  sections: string[];
  sellingApproved: boolean;
  paymentsAvailable: boolean;
  salesOpen: boolean;
  payoutsActive: boolean;
  feeNote: FeeNote;
  staysWithoutHall: boolean;
  marketsFull: boolean;
  menuFull: boolean;
  upkeep: Upkeep;
  keptSections: string[];
};

export type DirectorySession = { weekday: number; opens: string; closes: string };

export type DirectoryMarket = { name: string; sessions: DirectorySession[] };

export const COMMISSION_BPS = 400;
export const COMMISSION_FLAT_CENTS = 0;

export const DIRECTORY: DirectoryMarket[] = [
  {
    name: "The Stop’s Farmers’ Market",
    sessions: [{ weekday: 6, opens: "08:00", closes: "13:00" }],
  },
  {
    name: "Withrow Park Farmers’ Market",
    sessions: [{ weekday: 6, opens: "09:00", closes: "13:00" }],
  },
  {
    name: "Evergreen Brick Works Saturday Farmers Market",
    sessions: [{ weekday: 6, opens: "08:00", closes: "13:00" }],
  },
  {
    name: "Dufferin Grove Organic Farmers’ Market",
    sessions: [{ weekday: 4, opens: "15:00", closes: "19:00" }],
  },
  {
    name: "Sorauren Farmers’ Market",
    sessions: [{ weekday: 1, opens: "15:00", closes: "19:00" }],
  },
  {
    name: "Trinity Bellwoods Farmers’ Market",
    sessions: [{ weekday: 2, opens: "15:00", closes: "19:00" }],
  },
  {
    name: "The Leslieville Farmers’ Market",
    sessions: [{ weekday: 0, opens: "09:00", closes: "14:00" }],
  },
  {
    name: "St. Lawrence Market",
    sessions: [
      { weekday: 0, opens: "10:00", closes: "17:00" },
      { weekday: 2, opens: "09:00", closes: "19:00" },
      { weekday: 3, opens: "09:00", closes: "19:00" },
      { weekday: 4, opens: "09:00", closes: "19:00" },
      { weekday: 5, opens: "09:00", closes: "19:00" },
      { weekday: 6, opens: "07:00", closes: "17:00" },
    ],
  },
];

const ORDER_RANK: Record<OrderStatus, number> = {
  new: 0,
  ready: 1,
  confirmed: 2,
  reserved: 3,
  partial: 4,
  pending: 5,
  disputed: 6,
  refund: 7,
  collected: 8,
  cancelled: 9,
  refunded: 10,
  expired: 11,
};

const HISTORY: ReadonlySet<OrderStatus> = new Set(["cancelled", "refund", "refunded", "disputed", "expired"]);

const profile: MockProfile = {
  name: "Field & Flour",
  about: "Small-batch bread and pastry baked for market day in Toronto.",
  phone: "",
  email: "",
  website: "",
  instagram: "",
  tiktok: "",
  facebook: "",
  logoUrl: null,
  tags: [],
  slug: "field-and-flour",
};

const dayProfile: MockProfile = {
  ...profile,
  phone: "4165550148",
  email: "hello@fieldandflour.test",
  instagram: "fieldandflour",
  tags: ["bakery", "organic"],
};

const stopMarket: MockMarket = {
  id: "m-stop",
  name: "The Stop’s Farmers’ Market",
  days: [6],
  booth: "Stall 14, inside the main barn",
  notes: "Look for the green sign beside the stairs.",
};

const dufferinMarket: MockMarket = {
  id: "m-dufferin",
  name: "Dufferin Grove Organic Farmers’ Market",
  days: [4],
  booth: "West side, beside the oven",
  notes: "The green awning.",
};

const products: MockProduct[] = [
  {
    id: "p-sourdough",
    name: "Country sourdough",
    priceCents: 1000,
    section: "Bread",
    sale: true,
    pickup: true,
    preorder: true,
    alcohol: false,
    description: "Naturally leavened, with a crisp crust and an open crumb.",
    terms: "",
    season: "Year-round",
    dietary: ["organic"],
    photoUrl: null,
  },
  {
    id: "p-focaccia",
    name: "Rosemary focaccia",
    priceCents: 850,
    section: "Bread",
    sale: true,
    pickup: true,
    preorder: false,
    alcohol: false,
    description: "Olive oil, fresh rosemary, and flaky sea salt.",
    terms: "",
    season: "Year-round",
    dietary: [],
    photoUrl: null,
  },
  {
    id: "p-croissant",
    name: "Butter croissant",
    priceCents: 400,
    section: "Pastry",
    sale: true,
    pickup: true,
    preorder: true,
    alcohol: false,
    description: "Flaky, layered, and baked for market day.",
    terms: "",
    season: "Year-round",
    dietary: [],
    photoUrl: null,
  },
  {
    id: "p-rye",
    name: "Seeded rye",
    priceCents: 1200,
    section: "Bread",
    sale: false,
    pickup: true,
    preorder: false,
    alcohol: false,
    description: "A hearty loaf with rye flour and toasted seeds.",
    terms: "",
    season: "Year-round",
    dietary: [],
    photoUrl: null,
  },
  {
    id: "p-cider",
    name: "Dry cider",
    priceCents: 1400,
    section: "Drinks",
    sale: true,
    pickup: true,
    preorder: false,
    alcohol: true,
    description: "Pressed apples, bottled for market day. Reserved online and paid at the stall.",
    terms: "Show ID. Pay at the stall.",
    season: "Fall",
    dietary: [],
    photoUrl: null,
  },
];

const daySections = ["Bread", "Pastry", "Drinks"];

const openWorkspace = {
  sellingApproved: true,
  paymentsAvailable: true,
  salesOpen: true,
  payoutsActive: true,
  feeNote: null as FeeNote,
  staysWithoutHall: false,
  marketsFull: false,
  menuFull: false,
  upkeep: "marketregular" as Upkeep,
  keptSections: [] as string[],
  sections: daySections,
};

const orders: MockOrder[] = [
  {
    id: "1048",
    buyer: "Maya R.",
    item: "Country sourdough",
    qty: 2,
    totalCents: 2000,
    method: "pickup",
    status: "new",
    time: "10:30 AM",
    deadline: "Today, 10:10 AM",
    email: "maya@example.com",
  },
  {
    id: "1047",
    buyer: "Jordan L.",
    item: "Rosemary focaccia",
    qty: 1,
    totalCents: 850,
    method: "preorder",
    status: "new",
    time: "",
    deadline: "Tomorrow, 8:11 AM",
    note: "I can stop by after 11 if that works.",
    email: "jordan@example.com",
  },
  {
    id: "1046",
    buyer: "Alex T.",
    item: "Butter croissant",
    qty: 3,
    totalCents: 1200,
    method: "pickup",
    status: "ready",
    time: "10:00 AM",
  },
  {
    id: "1045",
    buyer: "Sam P.",
    item: "Country sourdough",
    qty: 1,
    totalCents: 1000,
    method: "pickup",
    status: "confirmed",
    time: "11:00 AM",
  },
  {
    id: "1044",
    buyer: "Lee K.",
    item: "Rosemary focaccia",
    qty: 2,
    totalCents: 1700,
    method: "pickup",
    status: "collected",
    time: "9:30 AM",
  },
  {
    id: "1043",
    buyer: "Priya S.",
    item: "Butter croissant",
    qty: 1,
    totalCents: 400,
    method: "pickup",
    status: "disputed",
    time: "9:00 AM",
    email: "priya@example.com",
  },
  {
    id: "1042",
    buyer: "Noah P.",
    item: "Dry cider",
    qty: 1,
    totalCents: 1400,
    method: "pickup",
    status: "reserved",
    time: "12:00 PM",
    email: "noah.p@example.com",
    note: "Paying at the stall.",
  },
  {
    id: "1041",
    buyer: "Chris M.",
    item: "Country sourdough",
    qty: 1,
    totalCents: 1000,
    method: "pickup",
    status: "partial",
    time: "9:00 AM",
    email: "chris@example.com",
  },
  {
    id: "1040",
    buyer: "Riley S.",
    item: "Butter croissant",
    qty: 2,
    totalCents: 800,
    method: "pickup",
    status: "pending",
    time: "11:30 AM",
  },
  {
    id: "1039",
    buyer: "Amina K.",
    item: "Rosemary focaccia",
    qty: 1,
    totalCents: 850,
    method: "pickup",
    status: "refund",
    time: "10:00 AM",
  },
  {
    id: "1038",
    buyer: "Evan D.",
    item: "Seeded rye",
    qty: 1,
    totalCents: 1200,
    method: "pickup",
    status: "refunded",
    time: "9:30 AM",
  },
  {
    id: "1037",
    buyer: "Sofia L.",
    item: "Country sourdough",
    qty: 1,
    totalCents: 1000,
    method: "pickup",
    status: "cancelled",
    time: "8:30 AM",
  },
  {
    id: "1036",
    buyer: "Omar H.",
    item: "Butter croissant",
    qty: 1,
    totalCents: 400,
    method: "pickup",
    status: "expired",
    time: "",
  },
];

const SCENES: readonly Scene[] = [
  "day",
  "setup",
  "claim",
  "signed-out",
  "listings",
  "rejected",
  "access",
  "unavailable",
  "selling-off",
  "payments-unavailable",
  "checking",
  "payouts-off",
  "fee-cancelled",
  "fee-paid",
  "sales-closed",
  "unaffiliated",
  "markets-full",
  "menu-full",
];

export function parseScene(value: string | undefined): Scene {
  if (value && (SCENES as readonly string[]).includes(value)) return value as Scene;
  return "day";
}

function workspace(overrides: Partial<MockState> = {}): MockState {
  return {
    approval: true,
    claim: "pending",
    payment: "active",
    published: true,
    paused: false,
    markets: [{ ...stopMarket }, { ...dufferinMarket }],
    products: products.map((item) => ({ ...item, dietary: [...item.dietary] })),
    orders: orders.map((order) => ({ ...order })),
    profile: { ...dayProfile, tags: [...dayProfile.tags] },
    ...openWorkspace,
    sections: [...daySections],
    ...overrides,
  };
}

export function parseView(value: string | null | undefined): View {
  if (value && (VIEWS as string[]).includes(value)) return value as View;
  return "today";
}

export function createFixture(scene: Scene): MockState {
  const bare: MockState = {
    approval: false,
    claim: "none",
    payment: "none",
    published: false,
    paused: false,
    markets: [],
    products: [],
    orders: [],
    profile: { ...profile, tags: [] },
    sections: [],
    sellingApproved: false,
    paymentsAvailable: true,
    salesOpen: true,
    payoutsActive: false,
    feeNote: null,
    staysWithoutHall: false,
    marketsFull: false,
    menuFull: false,
    upkeep: "marketregular",
    keptSections: [],
  };
  if (
    scene === "claim" ||
    scene === "signed-out" ||
    scene === "listings" ||
    scene === "rejected" ||
    scene === "access" ||
    scene === "unavailable"
  ) {
    return bare;
  }
  if (scene === "setup") {
    return {
      ...bare,
      approval: true,
      claim: "pending",
      products: [{ ...products[3], dietary: [...products[3].dietary] }],
      sections: ["Bread"],
      profile: { ...profile, tags: [] },
    };
  }
  if (scene === "selling-off") return workspace({ sellingApproved: false });
  if (scene === "payments-unavailable") return workspace({ paymentsAvailable: false, payment: "none", payoutsActive: false });
  if (scene === "checking") return workspace({ payment: "checking", payoutsActive: false });
  if (scene === "payouts-off") return workspace({ payoutsActive: false });
  if (scene === "fee-cancelled") return workspace({ feeNote: "cancelled" });
  if (scene === "fee-paid") return workspace({ feeNote: "paid" });
  if (scene === "sales-closed") return workspace({ salesOpen: false });
  if (scene === "unaffiliated") {
    return workspace({
      markets: [],
      staysWithoutHall: true,
      published: true,
    });
  }
  if (scene === "markets-full") return workspace({ marketsFull: true });
  if (scene === "menu-full") return workspace({ menuFull: true });
  return workspace();
}

export function directoryMarket(name: string) {
  return DIRECTORY.find((market) => market.name === name) ?? null;
}

export function cardSellable(item: MockProduct) {
  return Boolean(
    item.sale && item.priceCents != null && item.priceCents >= 100 && (item.pickup || item.preorder) && !item.alcohol,
  );
}

export function setupComplete(state: MockState) {
  const placed = state.markets.length > 0 || state.staysWithoutHall;
  return (
    state.approval &&
    state.payment === "active" &&
    state.published &&
    placed &&
    state.products.some(cardSellable)
  );
}

export function activelySelling(state: MockState) {
  return setupComplete(state) && !state.paused;
}

export function serviceFeeCents(subtotalCents: number) {
  if (subtotalCents <= 0) return 0;
  return subtotalCents < 1500 ? 50 : 99;
}

export function orderStatusCopy(status: OrderStatus) {
  if (status === "new") return { label: "Needs confirmation", tone: "stamp" as const };
  if (status === "confirmed") return { label: "Confirmed", tone: "neutral" as const };
  if (status === "ready") return { label: "Ready for pickup", tone: "primary" as const };
  if (status === "collected") return { label: "Picked up", tone: "neutral" as const };
  if (status === "cancelled") return { label: "Cancelled", tone: "neutral" as const };
  if (status === "refund") return { label: "Refund on the way", tone: "stamp" as const };
  if (status === "refunded") return { label: "Refunded", tone: "neutral" as const };
  if (status === "reserved") return { label: "Reserved", tone: "primary" as const };
  if (status === "partial") return { label: "Partly refunded", tone: "stamp" as const };
  if (status === "pending") return { label: "Waiting for payment", tone: "neutral" as const };
  if (status === "expired") return { label: "Not paid", tone: "neutral" as const };
  return { label: "Under review", tone: "stamp" as const };
}

export function countOrders(orders: MockOrder[], status: OrderStatus) {
  return orders.filter((order) => order.status === status).length;
}

export function sortOrders(orders: MockOrder[]) {
  return [...orders].sort((a, b) => ORDER_RANK[a.status] - ORDER_RANK[b.status] || b.id.localeCompare(a.id));
}

export function filterOrders(orders: MockOrder[], filter: OrderFilter, query: string) {
  const needle = query.trim().toLowerCase();
  return sortOrders(orders).filter((order) => {
    if (needle && !order.id.toLowerCase().includes(needle) && !order.buyer.toLowerCase().includes(needle)) return false;
    if (filter === "all") return true;
    if (filter === "history") return HISTORY.has(order.status);
    if (filter === "collected") return order.status === "collected";
    return order.status === filter;
  });
}

export function filterProducts(products: MockProduct[], filter: ProductFilter, query: string) {
  const needle = query.trim().toLowerCase();
  return products.filter((item) => {
    if (needle && !item.name.toLowerCase().includes(needle)) return false;
    if (filter === "sale") return item.sale;
    if (filter === "listing") return !item.sale;
    return true;
  });
}

export function productsBySection(products: MockProduct[]) {
  const groups = new Map<string, MockProduct[]>();
  for (const product of products) {
    const section = product.section.trim() || "Menu";
    const list = groups.get(section) ?? [];
    list.push(product);
    groups.set(section, list);
  }
  return [...groups.entries()];
}

export type MarketDayRow = { day: number; label: string; hours: string };

export function marketDayRows(market: MockMarket): MarketDayRow[] {
  const directory = directoryMarket(market.name);
  return market.days
    .slice()
    .sort((a, b) => a - b)
    .map((day) => {
      const session = directory?.sessions.find((item) => item.weekday === day);
      return {
        day,
        label: WEEKDAYS[day] ?? "",
        hours: session ? formatHours(session.opens, session.closes) : "",
      };
    });
}

export function sellingBody(state: MockState) {
  if (!state.salesOpen) return "Shoppers can’t order from you right now.";
  if (!state.sellingApproved) return "Card payments are off. You can still edit the menu.";
  if (state.paused) return "New pickup orders are paused. Orders you already have stay here.";
  if (activelySelling(state)) return "Shoppers can order from your page.";
  if (!state.paymentsAvailable) return "Card payments aren’t open yet.";
  if (state.payment !== "active") return "Set up payments before shoppers can pay by card.";
  if (!state.published) return "Your page isn’t on the site yet, so shoppers can’t order.";
  return "Add a market and an item shoppers can buy.";
}

export function sellingBadge(state: MockState) {
  if (!state.salesOpen) return { label: "Orders closed", tone: "stamp" as const };
  if (!state.sellingApproved) return { label: "Not selling", tone: "neutral" as const };
  if (state.paused) return { label: "Pickup paused", tone: "stamp" as const };
  if (activelySelling(state)) return { label: "Taking orders", tone: "primary" as const };
  return { label: "Not ready", tone: "neutral" as const };
}

export function fulfillmentCopy(method: MockOrder["method"]) {
  return method === "preorder" ? "Preorder" : "Pickup at the stall";
}

export function torontoDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Toronto",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}

export const VENDOR_PREVIEW_KEY = "marketregular-vendor-preview";

export type VendorPreviewSnapshot = {
  profile: MockProfile;
  products: MockProduct[];
  sections: string[];
  markets: MockMarket[];
};

export function vendorPreviewSnapshot(state: MockState): VendorPreviewSnapshot {
  return {
    profile: state.profile,
    products: state.products,
    sections: state.sections,
    markets: state.markets,
  };
}

export function writeVendorPreview(state: MockState) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(VENDOR_PREVIEW_KEY, JSON.stringify(vendorPreviewSnapshot(state)));
}

export function readVendorPreview(): VendorPreviewSnapshot | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(VENDOR_PREVIEW_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as VendorPreviewSnapshot;
    if (!parsed?.profile || !Array.isArray(parsed.products) || !Array.isArray(parsed.markets)) return null;
    return parsed;
  } catch {
    return null;
  }
}
