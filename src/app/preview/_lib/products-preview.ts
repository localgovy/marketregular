import { formatPrice } from "@/lib/format";
import rawCatalog from "./products-preview-data.json";

/** Snapshot baked into the mockup. December 2026, America/Toronto. Today is Sunday the 13th. */
export const PREVIEW_TODAY = 13;
export const PREVIEW_SNAPSHOT = "Sunday Dec 13, 2026";
export const PRODUCTS_PREVIEW_PATH = "/preview/products";
export const PREVIEW_PAGE_SIZE = 12;
export const PREVIEW_CENSUS = { menus: 57823, vendors: 5648, markets: 339 } as const;
export const SAVED_STORAGE_KEY = "mr-products-preview-saved-v1";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const DAY_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "saturday", label: "Saturday Dec 19" },
  { id: "sunday", label: "Sunday Dec 20" },
  { id: "weekend", label: "This weekend" },
] as const;

export const SORT_OPTIONS = [
  { id: "match", label: "Best match" },
  { id: "next", label: "Next open" },
  { id: "low", label: "Price: low to high" },
  { id: "high", label: "Price: high to low" },
  { id: "name", label: "Name A to Z" },
] as const;

export const DIET_OPTIONS = [
  { id: "organic", label: "Organic" },
  { id: "gluten-free", label: "Gluten-free" },
  { id: "vegan", label: "Vegan" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "vegetarian", label: "Vegetarian" },
] as const;

export const POPULAR_SEARCHES = [
  ["Honey", "honey"],
  ["Sourdough", "sourdough"],
  ["Gluten-free", "gluten-free"],
  ["Cheese", "cheese"],
  ["Holiday gifts", "gifts"],
  ["Candles", "candles"],
  ["Soap", "soap"],
] as const;

export const FEATURED_CATEGORY_IDS = [
  "bread-and-bakery",
  "honey",
  "gifts-and-sets",
  "candles-and-crafts",
  "jewellery",
  "body-care",
  "pies-and-sweets",
  "cheese-and-dairy",
  "preserves-and-sauces",
  "coffee-and-tea",
  "home-and-kitchen",
  "art-and-stationery",
] as const;

export const MARKET_PRIORITY = [
  "toronto-botanical-garden-holiday-ecomarket",
  "evergreen-brick-works-saturday-farmers-market",
  "st-lawrence-market",
  "leslieville-farmers-market-east-end-food-hub",
  "the-stops-farmers-market",
  "allan-gardens-farmers-market",
  "distillery-winter-village",
  "frostbite-lane-harbourfront-centre",
] as const;

const WEEKEND_RAIL = [
  "almond-croissant",
  "raw-ontario-creamed-honey",
  "engard-bongard",
  "salsa-macha",
  "brioche-loaf",
  "honey-tasting-kit",
  "peameal-bacon",
  "sourdough-bread-50-whole-wheat-1-loaf",
];

const HOLIDAY_RAIL = [
  "festive-flavours-gift-box",
  "the-2026-holiday-collection-six-limited-seasonal-flavours",
  "maple-box-deluxe",
  "gift-plate-with-local-products",
  "keepin-healthy-bundle",
  "holiday-sweet-trio-spice-sugar-gift-set",
  "cranberry-shortbread",
  "deluxe-artisanal-cheese-and-lamb-charcuterie-assortment-gift-box",
];

const HANDMADE_RAIL = [
  "ivory-ridged-taper-candle",
  "marseille-soap-cube-pure-olive-oil",
  "siberian-squill-floral-drop-earrings-fine-silver",
  "winter-cabin-candle",
  "natural-fibre-soap-saver",
  "feu-de-bois-candle",
  "skep-ornament",
  "capybara-tote",
];

const GUIDE_LINKS = ["honey", "sourdough", "butter-tarts", "cheese", "tea", "coffee", "gift-sets"] as const;

const CATEGORY_DETAILS: Record<
  string,
  { intro: string; related: string[]; guides: string[]; kinds: Array<[string, string]> }
> = {
  honey: {
    intro: "Compare jars, creamed honey, honeycomb and tasting kits from stalls around Toronto and the GTA.",
    related: ["bread-and-bakery", "cheese-and-dairy", "gifts-and-sets", "maple"],
    guides: ["honey", "tea"],
    kinds: [
      ["Raw honey", "raw"],
      ["Creamed honey", "creamed"],
      ["Honeycomb", "comb"],
      ["Tasting kits", "tasting"],
    ],
  },
  "candles-and-crafts": {
    intro: "Browse candles and craft goods from Toronto-area market stalls.",
    related: ["jewellery", "body-care", "gifts-and-sets", "home-and-kitchen"],
    guides: [],
    kinds: [
      ["Candles", "candle"],
      ["Ornaments", "ornament"],
      ["Beeswax", "beeswax"],
    ],
  },
  "bread-and-bakery": {
    intro: "Find loaves, croissants and other baked goods at Toronto-area market stalls.",
    related: ["pies-and-sweets", "honey", "cheese-and-dairy"],
    guides: ["sourdough", "bread"],
    kinds: [
      ["Sourdough", "sourdough"],
      ["Croissants", "croissant"],
      ["Biscuits and rolls", "biscuit"],
    ],
  },
  "gifts-and-sets": {
    intro: "Find tasting kits, gift boxes and seasonal sets from Toronto-area market vendors.",
    related: ["jewellery", "candles-and-crafts", "body-care", "honey"],
    guides: ["gift-sets"],
    kinds: [
      ["Gift boxes", "box"],
      ["Gift baskets", "basket"],
      ["Sets and bundles", "set"],
    ],
  },
};

const SAMPLE_ROWS = {
  today: ["honey-tasting-kit", "fifthtown-orchard-honey-250ml", "honeycomb-500g", "apple-honey-wine"],
  ordering: ["honey-tasting-kit", "festive-flavours-gift-box", "honey-light-beehaven-classic-mead"],
} as const;

export type DayKey = (typeof DAY_OPTIONS)[number]["id"];
export type SortKey = (typeof SORT_OPTIONS)[number]["id"];
export type SampleMode = "add" | "preorder" | "reserve";
export type PreviewView = "" | "samples" | "saved" | "unavailable" | "loading";

export type PreviewLocation = { m: string; stall: string; dates: number[] };

export type PreviewProduct = {
  id: string;
  name: string;
  price: number | null;
  vendor: string;
  category: string;
  photo: string;
  locs: PreviewLocation[];
  other: string;
  tags: string[];
  terms: string;
  alternating: boolean;
  alcohol: boolean;
  desc: string;
  sample: SampleMode | "";
};

export type PreviewVendor = {
  id: string;
  name: string;
  logo: string;
  rating: number | null;
  reviews: number | null;
};

export type PreviewMarket = {
  id: string;
  name: string;
  short: string;
  city: string;
  hours: string;
  weekendHours: string;
  dates: number[];
  open: Record<string, string>;
  vendors: number;
  logo: string;
  label: string;
};

export type PreviewCategory = {
  id: string;
  name: string;
  count: number;
  vendors: number;
  photo: string;
};

export type PreviewGuide = { id: string; label: string; photo: string };

export type ProductsPreviewQuery = {
  q: string;
  category: string;
  aisle: string;
  market: string;
  day: DayKey | "";
  pickup: boolean;
  sold: boolean;
  price: string;
  diet: string[];
  hasPrice: boolean;
  hasPhoto: boolean;
  kind: string;
  sort: SortKey;
  page: number;
  sample: boolean;
  view: PreviewView;
  open: string;
};

type RawCatalog = {
  products: Array<Omit<PreviewProduct, "sample"> & { sample: string }>;
  vendors: Record<string, { id: string; name: string; logo: string; rating: string; reviews: string }>;
  markets: Record<
    string,
    Omit<PreviewMarket, "vendors" | "open"> & { n: number; open?: Record<string, string> }
  >;
  categories: Record<string, PreviewCategory>;
  guides: Record<string, { label: string; photo: string }>;
  totals: Record<string, number>;
};

const catalog = rawCatalog as unknown as RawCatalog;

function asSample(value: string): SampleMode | "" {
  return value === "add" || value === "preorder" || value === "reserve" ? value : "";
}

function asNumber(value: string) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export const products: PreviewProduct[] = catalog.products.map((item) => ({
  ...item,
  price: item.alcohol ? null : item.price,
  photo: item.photo || "",
  sample: asSample(item.sample),
  locs: item.locs.map((loc) => ({ m: loc.m, stall: loc.stall ?? "", dates: loc.dates ?? [] })),
}));

export const productById = new Map(products.map((item) => [item.id, item]));

export const vendors: Record<string, PreviewVendor> = Object.fromEntries(
  Object.entries(catalog.vendors).map(([id, vendor]) => [
    id,
    {
      id: vendor.id || id,
      name: vendor.name,
      logo: vendor.logo || "",
      rating: asNumber(vendor.rating),
      reviews: asNumber(vendor.reviews),
    },
  ]),
);

export const markets: Record<string, PreviewMarket> = Object.fromEntries(
  Object.entries(catalog.markets).map(([id, market]) => [
    id,
    {
      id: market.id || id,
      name: market.name,
      short: market.short,
      city: market.city,
      hours: market.hours,
      weekendHours: market.weekendHours,
      dates: market.dates,
      open: market.open ?? {},
      vendors: market.n,
      logo: market.logo || "",
      label: market.label,
    },
  ]),
);

export const categories: Record<string, PreviewCategory> = catalog.categories;
export const guides: Record<string, PreviewGuide> = Object.fromEntries(
  Object.entries(catalog.guides).map(([id, guide]) => [id, { id, ...guide }]),
);

const totals = catalog.totals;

export function cleanText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function formatCount(count: number) {
  return count.toLocaleString("en-CA");
}

function ownValue<T>(record: Record<string, T>, id: string): T | undefined {
  return id && Object.hasOwn(record, id) ? record[id] : undefined;
}

export function knownMarketId(id: string) {
  return ownValue(markets, id) ? id : "";
}

export function knownCategoryId(id: string) {
  return ownValue(categories, id) ? id : "";
}

export function vendorOf(item: PreviewProduct) {
  return ownValue(vendors, item.vendor) ?? { id: item.vendor, name: "Market vendor", logo: "", rating: null, reviews: null };
}

export function categoryOf(item: PreviewProduct) {
  return ownValue(categories, item.category) ?? null;
}

export function dietLabel(tag: string) {
  return DIET_OPTIONS.find((item) => item.id === tag)?.label ?? tag;
}

export function emptyPreviewQuery(): ProductsPreviewQuery {
  return {
    q: "",
    category: "",
    aisle: "",
    market: "",
    day: "",
    pickup: false,
    sold: false,
    price: "",
    diet: [],
    hasPrice: false,
    hasPhoto: false,
    kind: "",
    sort: "match",
    page: 1,
    sample: false,
    view: "",
    open: "",
  };
}

const DAY_KEYS = new Set<string>(DAY_OPTIONS.map((item) => item.id));
const SORT_KEYS = new Set<string>(SORT_OPTIONS.map((item) => item.id));
const VIEW_KEYS = new Set<string>(["samples", "saved", "unavailable", "loading"]);
const DIET_KEYS = new Set<string>(DIET_OPTIONS.map((item) => item.id));

function firstParam(params: URLSearchParams, key: string) {
  return params.get(key)?.trim() ?? "";
}

export function parseProductsPreviewQuery(params: URLSearchParams): ProductsPreviewQuery {
  const day = firstParam(params, "day");
  const sort = firstParam(params, "sort");
  const view = firstParam(params, "state");
  const page = Number(firstParam(params, "page"));
  const open = firstParam(params, "open");
  const quickId = open.startsWith("quick:") ? open.slice("quick:".length) : "";
  return {
    q: firstParam(params, "q").slice(0, 100),
    category: firstParam(params, "category").slice(0, 80),
    aisle: knownCategoryId(firstParam(params, "aisle")),
    market: knownMarketId(firstParam(params, "market")),
    day: DAY_KEYS.has(day) ? (day as DayKey) : "",
    pickup: params.get("pickup") === "1",
    sold: params.get("sold") === "1",
    price: normalizePrice(firstParam(params, "price").slice(0, 32)),
    diet: firstParam(params, "diet")
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => DIET_KEYS.has(tag)),
    hasPrice: params.get("hasPrice") === "1",
    hasPhoto: params.get("hasPhoto") === "1",
    kind: firstParam(params, "kind").slice(0, 40),
    sort: SORT_KEYS.has(sort) ? (sort as SortKey) : "match",
    page: Number.isFinite(page) && page > 1 ? Math.min(Math.trunc(page), 50) : 1,
    sample: params.get("sample") === "1",
    view: VIEW_KEYS.has(view) ? (view as PreviewView) : "",
    open:
      open === "filters" || open === "sort"
        ? open
        : quickId && productById.has(quickId)
          ? `quick:${quickId}`
          : "",
  };
}

export function searchParamsFromRecord(record: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
  return params;
}

export function encodeProductsPreviewQuery(query: ProductsPreviewQuery) {
  const params = new URLSearchParams();
  const diet = DIET_OPTIONS.filter((item) => query.diet.includes(item.id))
    .map((item) => item.id)
    .join(",");
  const entries: Array<[string, string]> = [
    ["state", query.view],
    ["category", query.category],
    ["q", query.q],
    ["aisle", query.aisle],
    ["market", query.market],
    ["day", query.day],
    ["pickup", query.pickup ? "1" : ""],
    ["sold", query.sold ? "1" : ""],
    ["price", query.price],
    ["diet", diet],
    ["hasPrice", query.hasPrice ? "1" : ""],
    ["hasPhoto", query.hasPhoto ? "1" : ""],
    ["kind", query.kind],
    ["sort", query.sort === "match" ? "" : query.sort],
    ["page", query.page > 1 ? String(query.page) : ""],
    ["sample", query.sample ? "1" : ""],
    ["open", query.open],
  ];
  for (const [key, value] of entries) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

export function previewHref(query: ProductsPreviewQuery) {
  const encoded = encodeProductsPreviewQuery(query);
  return encoded ? `${PRODUCTS_PREVIEW_PATH}?${encoded}` : PRODUCTS_PREVIEW_PATH;
}

export function patchQuery(
  query: ProductsPreviewQuery,
  patch: Partial<ProductsPreviewQuery>,
): ProductsPreviewQuery {
  return { ...query, ...patch };
}

export function clearFilters(query: ProductsPreviewQuery): ProductsPreviewQuery {
  return patchQuery(query, {
    aisle: "",
    market: "",
    day: "",
    pickup: false,
    sold: false,
    price: "",
    diet: [],
    hasPrice: false,
    hasPhoto: false,
    kind: "",
    page: 1,
    open: "",
  });
}

export function searchFromQuery(q: string, sample: boolean): ProductsPreviewQuery {
  return patchQuery(emptyPreviewQuery(), { q: q.trim().slice(0, 100), sample });
}

export function hasActiveFilters(query: ProductsPreviewQuery) {
  return Boolean(
    query.aisle ||
      query.market ||
      query.day ||
      query.pickup ||
      query.sold ||
      query.price ||
      query.diet.length ||
      query.hasPrice ||
      query.hasPhoto ||
      query.kind,
  );
}

export function isBrowsing(query: ProductsPreviewQuery) {
  return Boolean(query.q || query.category || hasActiveFilters(query));
}

export function unpackPrice(value: string): [string, string] {
  const [min = "", max = ""] = value.split("-");
  return [min, max];
}

export function packPrice(min: string, max: string) {
  const left = min.trim();
  const right = max.trim();
  if (!left && !right) return "";
  return `${left}-${right}`;
}

const PRICE_NUMBER = /^\d+(\.\d+)?$/;

export function priceFieldError(min: string, max: string) {
  const bad = (value: string) => {
    const trimmed = value.trim();
    return trimmed !== "" && !PRICE_NUMBER.test(trimmed);
  };
  if (bad(min) || bad(max)) return "Enter a price of zero or more.";
  return "";
}

export function normalizePrice(value: string) {
  const [rawMin, rawMax] = unpackPrice(value);
  if (priceFieldError(rawMin, rawMax)) return "";
  let min = rawMin.trim();
  let max = rawMax.trim();
  if (min && max && Number(min) > Number(max)) [min, max] = [max, min];
  return packPrice(min, max);
}

export function priceBounds(value: string) {
  const packed = normalizePrice(value);
  const [rawMin, rawMax] = unpackPrice(packed);
  const min = rawMin === "" ? 0 : Math.round(Number(rawMin) * 100);
  const max = rawMax === "" ? Number.POSITIVE_INFINITY : Math.round(Number(rawMax) * 100);
  return {
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : Number.POSITIVE_INFINITY,
  };
}

function dow(date: number) {
  return WEEKDAYS[(date - PREVIEW_TODAY + 70) % 7];
}

export function formatSnapshotDate(date: number) {
  if (date === PREVIEW_TODAY) return "Today";
  if (date === PREVIEW_TODAY + 1) return "Tomorrow";
  return `${dow(date)} Dec ${date}`;
}

function locDates(dates: number[], day: DayKey | "", weekend: boolean) {
  if (day === "today") return dates.filter((date) => date === PREVIEW_TODAY);
  if (day === "tomorrow") return dates.filter((date) => date === PREVIEW_TODAY + 1);
  if (day === "saturday") return dates.filter((date) => date === 19);
  if (day === "sunday") return dates.filter((date) => date === 20);
  if (day === "weekend" || weekend) return dates.filter((date) => date >= 19 && date <= 20);
  return dates.filter((date) => date >= PREVIEW_TODAY);
}

export function itemOnDay(item: PreviewProduct, day: DayKey, market: string) {
  if (item.alternating) return false;
  return item.locs.some((loc) => (!market || loc.m === market) && locDates(loc.dates, day, false).length > 0);
}

type IgnoreKey =
  | "q"
  | "category"
  | "aisle"
  | "market"
  | "day"
  | "pickup"
  | "sold"
  | "price"
  | "diet"
  | "hasPrice"
  | "hasPhoto"
  | "kind";

function knownMarket(id: string) {
  return knownMarketId(id);
}

function knownCategory(id: string) {
  return knownCategoryId(id);
}

export function queryMatches(item: PreviewProduct, q: string) {
  const normalized = cleanText(q);
  if (!q.trim()) return true;
  if (!normalized) return false;
  const corpus = cleanText(
    [item.name, vendorOf(item).name, categoryOf(item)?.name ?? "", item.terms, ...item.tags].join(" "),
  );
  const words = corpus.split(" ").filter(Boolean);
  return normalized.split(" ").filter(Boolean).every((token) => {
    const singular = token.replace(/s$/, "");
    return words.some((word) => word === token || word.replace(/s$/, "") === singular);
  });
}

export function matchingProducts(query: ProductsPreviewQuery, ignore: readonly IgnoreKey[] = []) {
  const skip = new Set(ignore);
  const q = skip.has("q") ? "" : query.q;
  const category = skip.has("category") ? "" : knownCategory(query.category);
  const aisle = skip.has("aisle") ? "" : knownCategory(query.aisle);
  const market = skip.has("market") ? "" : knownMarket(query.market);
  const day = skip.has("day") ? "" : query.day;
  const kind = skip.has("kind") ? "" : cleanText(query.kind);
  const price = skip.has("price") ? "" : query.price;
  const bounds = priceBounds(price);
  const tags = skip.has("diet") ? [] : query.diet;
  const ordering = query.sample;
  return products.filter((item) => {
    if (!queryMatches(item, q)) return false;
    if (category && item.category !== category) return false;
    if (aisle && item.category !== aisle) return false;
    if (kind && !cleanText(item.name).includes(kind)) return false;
    if (market && !item.locs.some((loc) => loc.m === market)) return false;
    if (day && !itemOnDay(item, day, market)) return false;
    if (!skip.has("pickup") && query.pickup && !(ordering && item.sample)) return false;
    if (!skip.has("sold") && query.sold && ordering && item.sample) return false;
    if (!skip.has("hasPrice") && query.hasPrice && (item.price == null || item.alcohol)) return false;
    if (!skip.has("hasPhoto") && query.hasPhoto && !item.photo) return false;
    if (price && (item.price == null || item.alcohol || item.price < bounds.min || item.price > bounds.max)) {
      return false;
    }
    if (tags.length && !tags.every((tag) => item.tags.includes(tag))) return false;
    return true;
  });
}

export type ListingWhen = {
  marketName: string;
  marketId: string;
  stall: string;
  dateLabel: string;
  unknown: boolean;
  dateNumber?: number;
};

export function listingWhen(
  item: PreviewProduct,
  query: ProductsPreviewQuery,
  preferWeekend = false,
): ListingWhen {
  const selected = knownMarket(query.market);
  const day = query.day;
  let locs = item.locs.filter((loc) => knownMarketId(loc.m));
  if (selected && locs.some((loc) => loc.m === selected)) {
    locs = [locs.find((loc) => loc.m === selected)!, ...locs.filter((loc) => loc.m !== selected)];
  } else if (day) {
    const matching = locs.filter((loc) => locDates(loc.dates, day, false).length);
    locs = [...matching, ...locs.filter((loc) => !matching.includes(loc))];
  } else if (preferWeekend) {
    const matching = locs.filter((loc) => locDates(loc.dates, "", true).length);
    locs = [...matching, ...locs.filter((loc) => !matching.includes(loc))];
  }
  const loc = locs[0];
  if (!loc) {
    return {
      marketName: item.other || "Market details in the vendor menu",
      marketId: "",
      stall: "",
      dateLabel: "Check market dates",
      unknown: true,
    };
  }
  const market = ownValue(markets, loc.m)!;
  if (item.alternating) {
    return {
      marketName: market.short,
      marketId: loc.m,
      stall: loc.stall,
      dateLabel: "Confirm next date",
      unknown: true,
    };
  }
  const dates = locDates(loc.dates, day, preferWeekend && !day);
  return {
    marketName: market.short,
    marketId: loc.m,
    stall: loc.stall,
    dateLabel: dates.length ? formatSnapshotDate(dates[0]!) : "Check market dates",
    dateNumber: dates[0],
    unknown: dates.length === 0,
  };
}

function firstDate(item: PreviewProduct, query: ProductsPreviewQuery) {
  if (item.alternating) return Number.POSITIVE_INFINITY;
  const market = knownMarket(query.market);
  const dates = item.locs
    .filter((loc) => !market || loc.m === market)
    .flatMap((loc) => locDates(loc.dates, query.day, false));
  return dates.length ? Math.min(...dates) : Number.POSITIVE_INFINITY;
}

export function orderMode(item: PreviewProduct, ordering: boolean): SampleMode | null {
  return ordering && item.sample ? item.sample : null;
}

/** A real stall date, or an empty string. Never a guessed day. */
export function pickupWhen(item: PreviewProduct, query: ProductsPreviewQuery) {
  if (item.alternating) return "";
  const when = listingWhen(item, query, true);
  if (when.dateNumber == null) return "";
  if (when.dateNumber === PREVIEW_TODAY) return "Sun Dec 13";
  if (when.dateNumber === PREVIEW_TODAY + 1) return "Mon Dec 14";
  return formatSnapshotDate(when.dateNumber);
}

export function pickupDateLabel(item: PreviewProduct, query: ProductsPreviewQuery) {
  const date = pickupWhen(item, query);
  if (date) return date;
  return item.alternating ? "Confirm next date" : "Check market dates";
}

export function priceSticker(item: PreviewProduct) {
  if (item.alcohol) return null;
  if (item.price == null) return { kind: "market" as const, text: "Market price" };
  return { kind: "price" as const, text: formatPrice(item.price) ?? "Market price" };
}

function compare(a: number, b: number) {
  return a === b ? 0 : a < b ? -1 : 1;
}

export function rankProducts(items: PreviewProduct[], query: ProductsPreviewQuery) {
  if (query.sort === "name") {
    return [...items].sort((a, b) => a.name.localeCompare(b.name, "en-CA"));
  }
  if (query.sort === "low") {
    return [...items].sort((a, b) => compare(a.price ?? Number.POSITIVE_INFINITY, b.price ?? Number.POSITIVE_INFINITY));
  }
  if (query.sort === "high") {
    return [...items].sort((a, b) => compare(b.price ?? Number.NEGATIVE_INFINITY, a.price ?? Number.NEGATIVE_INFINITY));
  }
  if (query.sort === "next") {
    return [...items].sort((a, b) => compare(firstDate(a, query), firstDate(b, query)));
  }
  const quality = (item: PreviewProduct) => (item.photo ? 0 : 2) + (item.price != null || item.alcohol ? 0 : 1);
  if (query.q) {
    const target = cleanText(query.q);
    const first = target.split(" ")[0]?.replace(/s$/, "") ?? "";
    const score = (item: PreviewProduct) => {
      const name = cleanText(item.name);
      const nameHit = name.includes(target) || (first !== "" && name.includes(first)) || cleanText(item.terms).includes(target);
      const categoryHit = first !== "" && cleanText(categoryOf(item)?.name ?? "").includes(first);
      return (nameHit ? 0 : categoryHit ? 1 : 3) * 4 + quality(item) - (nameHit && categoryHit ? 4 : 0);
    };
    return [...items].sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name, "en-CA"));
  }
  if (query.day === "weekend" && !knownMarket(query.market)) {
    const pinned = WEEKEND_RAIL.map((id) => productById.get(id)).filter((item): item is PreviewProduct =>
      Boolean(item && items.includes(item)),
    );
    const rest = items.filter((item) => !pinned.includes(item)).sort((a, b) => quality(a) - quality(b));
    return [...pinned, ...rest];
  }
  return [...items].sort((a, b) => quality(a) - quality(b) || a.name.localeCompare(b.name, "en-CA"));
}

/** Best match shows at most two listings from one vendor in the first page. */
export function diversifyProducts(items: PreviewProduct[], query: ProductsPreviewQuery) {
  if (query.sort !== "match") return items;
  const first: PreviewProduct[] = [];
  const rest: PreviewProduct[] = [];
  const counts = new Map<string, number>();
  for (const item of items) {
    const vendor = vendorOf(item).id;
    if (first.length < PREVIEW_PAGE_SIZE && (counts.get(vendor) ?? 0) < 2) {
      first.push(item);
      counts.set(vendor, (counts.get(vendor) ?? 0) + 1);
    } else {
      rest.push(item);
    }
  }
  return [...first, ...rest];
}

export function exactTotal(query: ProductsPreviewQuery) {
  if (hasActiveFilters(query)) return null;
  const category = knownCategory(query.category);
  if (category && !query.q) return ownValue(categories, category)?.count ?? null;
  if (query.q && !category) {
    const raw = query.q.trim().toLowerCase();
    if (Object.hasOwn(totals, raw)) return totals[raw] ?? null;
    const folded = cleanText(query.q);
    if (Object.hasOwn(totals, folded)) return totals[folded] ?? null;
    const hyphen = folded.replace(/ /g, "-");
    if (Object.hasOwn(totals, hyphen)) return totals[hyphen] ?? null;
  }
  return null;
}

export type PreviewResults = {
  all: PreviewProduct[];
  visible: PreviewProduct[];
  remaining: PreviewProduct[];
  page: number;
};

export function previewResults(query: ProductsPreviewQuery): PreviewResults {
  const all = diversifyProducts(rankProducts(matchingProducts(query), query), query);
  const pages = Math.max(1, Math.ceil(all.length / PREVIEW_PAGE_SIZE));
  const page = Math.min(query.page, pages);
  const visible = all.slice(0, PREVIEW_PAGE_SIZE * page);
  return { all, visible, remaining: all.slice(visible.length), page };
}

export function vendorExtras(query: ProductsPreviewQuery, results: PreviewResults) {
  if (query.sort !== "match") return [];
  const shown = new Set(results.visible.map((item) => vendorOf(item).id));
  const extras = new Map<string, PreviewProduct[]>();
  for (const item of results.remaining) {
    const id = vendorOf(item).id;
    if (!shown.has(id)) continue;
    const list = extras.get(id) ?? [];
    list.push(item);
    extras.set(id, list);
  }
  return [...extras];
}

export function resultSummary(query: ProductsPreviewQuery, matched: number, visible: number) {
  const exact = exactTotal(query);
  const noun = (count: number) => (count === 1 ? "product" : "products");
  if (exact != null) {
    return {
      title: `${formatCount(exact)} ${noun(exact)}`,
      detail: `Showing ${Math.min(visible, exact)} of ${formatCount(exact)}. This preview holds ${formatCount(matched)} of them.`,
    };
  }
  return {
    title: `${formatCount(matched)} ${noun(matched)}`,
    detail: matched ? `Showing ${visible} of ${formatCount(matched)}. Preview count.` : "",
  };
}

export function matchingVendors(q: string) {
  const target = cleanText(q);
  if (!target) return [];
  return Object.values(vendors)
    .filter((vendor) => cleanText(vendor.name).includes(target))
    .slice(0, 4)
    .map((vendor) => ({
      vendor,
      count: products.filter((item) => item.vendor === vendor.id).length,
    }));
}

export function categoryVendors(categoryId: string) {
  const counts = new Map<string, number>();
  for (const item of products) {
    if (item.category === categoryId) counts.set(item.vendor, (counts.get(item.vendor) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || (ownValue(vendors, a[0])?.name ?? "").localeCompare(ownValue(vendors, b[0])?.name ?? "", "en-CA"))
    .slice(0, 5)
    .flatMap(([id]) => {
      const vendor = ownValue(vendors, id);
      return vendor ? [vendor] : [];
    });
}

export function facetCount(query: ProductsPreviewQuery, key: IgnoreKey) {
  if (key === "pickup" || key === "sold") return matchingProducts(query, ["pickup", "sold"]);
  return matchingProducts(query, [key, "pickup"]);
}

export function guideForQuery(q: string) {
  const normalized = cleanText(q);
  if (["gifts", "gift", "holiday gifts"].includes(normalized)) return ownValue(guides, "gift-sets") ?? null;
  const key = Object.keys(guides).find((id) => cleanText(id) === normalized || `${cleanText(id)}s` === normalized);
  return key ? ownValue(guides, key) ?? null : null;
}

export function guideForProduct(item: PreviewProduct) {
  const name = cleanText(item.name);
  if (item.category === "honey") return ownValue(guides, "honey") ?? null;
  if (name.includes("sourdough")) return ownValue(guides, "sourdough") ?? null;
  if (name.includes("butter tart")) return ownValue(guides, "butter-tarts") ?? null;
  if (item.category === "bread-and-bakery") return ownValue(guides, "bread") ?? null;
  if (item.category === "cheese-and-dairy") return ownValue(guides, "cheese") ?? null;
  if (item.category === "coffee-and-tea") return name.includes("coffee") ? ownValue(guides, "coffee") ?? null : ownValue(guides, "tea") ?? null;
  if (item.category === "gifts-and-sets") return ownValue(guides, "gift-sets") ?? null;
  return null;
}

export function categoryIntro(category: PreviewCategory) {
  return ownValue(CATEGORY_DETAILS, category.id)?.intro ?? `Browse ${category.name.toLowerCase()} from Toronto and GTA market stalls.`;
}

export function categoryKinds(categoryId: string) {
  return (ownValue(CATEGORY_DETAILS, categoryId)?.kinds ?? []).map(([label, term]) => ({ label, term }));
}

export function categoryGuideLinks(categoryId: string) {
  return (ownValue(CATEGORY_DETAILS, categoryId)?.guides ?? []).flatMap((id) => {
    const guide = ownValue(guides, id);
    return guide ? [guide] : [];
  });
}

export function relatedCategoryIds(categoryId: string) {
  const listed = ownValue(CATEGORY_DETAILS, categoryId)?.related ?? ["honey", "bread-and-bakery", "jewellery"];
  return listed.filter((id) => id !== categoryId && knownCategoryId(id));
}

export function listedCategories(ids: readonly string[]) {
  return ids.flatMap((id) => {
    const category = ownValue(categories, id);
    return category ? [category] : [];
  });
}

export function listedMarkets(ids: readonly string[] = MARKET_PRIORITY) {
  return ids.flatMap((id) => {
    const market = ownValue(markets, id);
    return market ? [market] : [];
  });
}

export function railItems(ids: readonly string[]) {
  return ids.flatMap((id) => {
    const item = productById.get(id);
    return item ? [item] : [];
  });
}

export const landingRails = {
  weekend: railItems(WEEKEND_RAIL),
  holiday: railItems(HOLIDAY_RAIL),
  handmade: railItems(HANDMADE_RAIL),
};

export const landingGuides = GUIDE_LINKS.flatMap((id) => {
  const guide = guides[id];
  return guide ? [guide] : [];
});

export const sampleCards = {
  today: railItems(SAMPLE_ROWS.today),
  ordering: railItems(SAMPLE_ROWS.ordering),
};

export function marketVisits(item: PreviewProduct) {
  if (!item.locs.length) {
    return [
      {
        id: "",
        name: item.other || "Market details in the vendor menu",
        href: "",
        line: "Not in season this month. Open the vendor menu for the next market date.",
        hours: "",
      },
    ];
  }
  return item.locs.flatMap((loc) => {
    const market = ownValue(markets, loc.m);
    if (!market) return [];
    const dates = item.alternating ? [] : locDates(loc.dates, "", false);
    const hours = !item.alternating && dates[0] != null ? market.open[String(dates[0])] || market.hours : "";
    const when = item.alternating
      ? "Alternating weeks. Confirm the next date with the vendor."
      : dates.length
        ? dates.slice(0, 4).map((date) => formatSnapshotDate(date)).join(", ")
        : "Check market dates";
    const stall = loc.stall ? `Stall ${loc.stall}` : "";
    return [
      {
        id: loc.m,
        name: market.short,
        href: `/markets/${loc.m}`,
        line: [stall, when].filter(Boolean).join(" · "),
        hours,
      },
    ];
  });
}

export function orderLabel(mode: SampleMode) {
  if (mode === "add") return "Buy";
  if (mode === "preorder") return "Preorder";
  return "Reserve";
}

export function orderConfirmation(item: PreviewProduct, query: ProductsPreviewQuery) {
  const mode = orderMode(item, true);
  const when = listingWhen(item, query, true);
  const date = pickupWhen(item, query);
  if (mode === "reserve") return "Sample state: reserved. Pay and show ID at the stall.";
  if (mode === "preorder") {
    return date
      ? `Sample state: preorder placed for ${date} at ${when.marketName}.`
      : `Sample state: preorder placed at ${when.marketName}. Check market dates.`;
  }
  return date
    ? `Sample state: ready to buy for pickup ${date} at ${when.marketName}.`
    : `Sample state: ready to buy at ${when.marketName}. Check market dates.`;
}

const JUMPS: Array<[string, string]> = [
  ["Landing", ""],
  ["Honey results", "q=honey"],
  ["Gifts results", "q=gifts"],
  ["Honey category", "category=honey"],
  ["Candles and crafts category", "category=candles-and-crafts"],
  ["This weekend", "day=weekend"],
  ["Product card states", "state=samples&sample=1"],
  ["Sample ordering on", "q=honey&sample=1"],
  ["Pickup filter, nothing orderable", "q=honey&pickup=1"],
  ["Pickup filter, sample on", "q=honey&pickup=1&sample=1"],
  ["Quick view", "q=honey&open=quick:honey-tasting-kit"],
  ["Quick view, sample ordering", "q=honey&sample=1&open=quick:honey-tasting-kit"],
  ["Filter sheet", "q=honey&open=filters"],
  ["Sort sheet", "q=honey&open=sort"],
  ["No search matches", "q=meteorite"],
  ["Filters remove everything", "q=honey&price=0-1"],
  ["Search unavailable", "state=unavailable&q=honey"],
  ["Loading", "state=loading&q=honey"],
  ["Saved", "state=saved"],
];

export const previewJumps = JUMPS.map(([label, search]) => {
  const query = parseProductsPreviewQuery(new URLSearchParams(search));
  return { label, href: previewHref(query), key: encodeProductsPreviewQuery(query) };
});

export function sortedCategoryOptions() {
  return Object.values(categories).sort((a, b) => a.name.localeCompare(b.name, "en-CA"));
}

export const previewChipClass =
  "stall-chip-sm relative inline-flex min-h-11 items-center justify-center bg-border px-3 py-1 text-sm font-medium text-foreground hover:bg-foreground/25 lg:min-h-9";

export const previewChipActiveClass =
  "stall-chip-sm inline-flex min-h-11 items-center gap-1.5 bg-board px-3 py-1 text-sm font-medium text-chalk lg:min-h-9";

export const previewButtonClass =
  "stall-chip relative inline-flex h-11 items-center justify-center bg-border px-3.5 text-sm font-medium text-foreground hover:bg-foreground/25 lg:h-10";

export const previewPrimaryButtonClass =
  "stall-chip inline-flex h-11 items-center justify-center gap-1.5 bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-board lg:h-10";

export const previewChipFillClass = "stall-chip-fill";
export const previewChipBodyClass = "relative inline-flex items-center gap-1.5";

export function marketOpenToday(market: PreviewMarket) {
  return market.dates.includes(PREVIEW_TODAY);
}

export function marketHoursLabel(market: PreviewMarket) {
  return marketOpenToday(market) ? market.hours : market.weekendHours;
}

export function categoryHref(id: string, sample: boolean) {
  return previewHref(patchQuery(searchFromQuery("", sample), { category: id }));
}

export function weekendHref(sample: boolean) {
  return previewHref(patchQuery(searchFromQuery("", sample), { day: "weekend" }));
}

export function searchHref(q: string, sample: boolean) {
  return previewHref(searchFromQuery(q, sample));
}
