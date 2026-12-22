import { parseAisle } from "@/lib/product-catalogue";
import { PRODUCT_PAGE } from "@/lib/product-hits";

export const SHOP_SORTS = [
  { id: "match", label: "Best match" },
  { id: "next", label: "Next open" },
  { id: "low", label: "Price: low to high" },
  { id: "high", label: "Price: high to low" },
  { id: "name", label: "Name A to Z" },
] as const;

export const SHOP_DIETS = [
  { id: "organic", label: "Organic" },
  { id: "gluten-free", label: "Gluten-free" },
  { id: "vegan", label: "Vegan" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "vegetarian", label: "Vegetarian" },
] as const;

export const SHOP_DAYS = [
  { id: "today", label: "Today" },
  { id: "weekend", label: "This weekend" },
] as const;

export type ShopSort = (typeof SHOP_SORTS)[number]["id"];
export type ShopDay = "" | "today" | "weekend" | "0" | "1" | "2" | "3" | "4" | "5" | "6";

export type ProductsShopQuery = {
  q: string;
  aisle: string;
  market: string;
  day: ShopDay;
  openToday: boolean;
  pickup: boolean;
  sold: boolean;
  price: string;
  diet: string[];
  hasPrice: boolean;
  hasPhoto: boolean;
  kind: string;
  sort: ShopSort;
  page: number;
  open: string;
};

const SORT_IDS = new Set<string>(SHOP_SORTS.map((item) => item.id));
const DIET_IDS = new Set<string>(SHOP_DIETS.map((item) => item.id));
const PRICE_NUMBER = /^\d+(\.\d+)?$/;

function first(params: URLSearchParams, key: string) {
  return params.get(key)?.trim() ?? "";
}

export function emptyShopQuery(): ProductsShopQuery {
  return {
    q: "",
    aisle: "",
    market: "",
    day: "",
    openToday: false,
    pickup: false,
    sold: false,
    price: "",
    diet: [],
    hasPrice: false,
    hasPhoto: false,
    kind: "",
    sort: "match",
    page: 1,
    open: "",
  };
}

export function parseDay(value: string): ShopDay {
  if (!value) return "";
  if (value === "today" || value === "weekend") return value;
  const day = Number(value);
  if (Number.isInteger(day) && day >= 0 && day <= 6) return String(day) as ShopDay;
  return "";
}

export function parseSort(value: string): ShopSort {
  if (value === "featured") return "match";
  return SORT_IDS.has(value) ? (value as ShopSort) : "match";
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
  const min = rawMin === "" ? null : Math.round(Number(rawMin) * 100);
  const max = rawMax === "" ? null : Math.round(Number(rawMax) * 100);
  return { min, max };
}

export function parseShopQuery(params: URLSearchParams): ProductsShopQuery {
  const aisle = parseAisle(first(params, "aisle") || first(params, "category")) ?? "";
  const page = Number(first(params, "page"));
  const open = first(params, "open");
  return {
    q: first(params, "q").slice(0, 80),
    aisle: aisle === "breakfast" ? "" : aisle,
    market: first(params, "market").slice(0, 160),
    day: parseDay(first(params, "day")),
    openToday: first(params, "open") === "1" || first(params, "openToday") === "1",
    pickup: params.get("pickup") === "1",
    sold: params.get("sold") === "1",
    price: normalizePrice(first(params, "price").slice(0, 32)),
    diet: first(params, "diet")
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => DIET_IDS.has(tag)),
    hasPrice: params.get("hasPrice") === "1",
    hasPhoto: params.get("hasPhoto") === "1",
    kind: first(params, "kind").slice(0, 40),
    sort: parseSort(first(params, "sort")),
    page: Number.isFinite(page) && page > 1 ? Math.min(Math.trunc(page), 5) : 1,
    open: open.startsWith("quick:") || open === "filters" || open === "sort" ? open : "",
  };
}

export function encodeShopQuery(query: ProductsShopQuery) {
  const params = new URLSearchParams();
  const diet = SHOP_DIETS.filter((item) => query.diet.includes(item.id))
    .map((item) => item.id)
    .join(",");
  const entries: Array<[string, string]> = [
    ["q", query.q],
    ["aisle", query.aisle],
    ["market", query.market],
    ["day", query.day],
    ["open", query.openToday ? "1" : query.open],
    ["pickup", query.pickup ? "1" : ""],
    ["sold", query.sold ? "1" : ""],
    ["price", query.price],
    ["diet", diet],
    ["hasPrice", query.hasPrice ? "1" : ""],
    ["hasPhoto", query.hasPhoto ? "1" : ""],
    ["kind", query.kind],
    ["sort", query.sort === "match" ? "" : query.sort],
    ["page", query.page > 1 ? String(query.page) : ""],
  ];
  for (const [key, value] of entries) {
    if (value) params.set(key, value);
  }
  if (query.open && query.open !== "1" && !query.openToday) params.set("open", query.open);
  return params.toString();
}

export function shopHref(query: ProductsShopQuery) {
  const encoded = encodeShopQuery(query);
  return encoded ? `/products?${encoded}` : "/products";
}

const SHOP_URL_KEYS = [
  "q",
  "aisle",
  "category",
  "market",
  "day",
  "open",
  "openToday",
  "pickup",
  "sold",
  "price",
  "diet",
  "hasPrice",
  "hasPhoto",
  "kind",
  "sort",
  "page",
] as const;

/**
 * Canonical /products URL. Drops values the page ignores and keeps every
 * filter, sort, page, and overlay the shop applies. Null when the request
 * already matches.
 */
export function canonicalShopPath(params: URLSearchParams) {
  const shop = parseShopQuery(params);
  const encoded = encodeShopQuery(shop);
  const next = encoded ? `/products?${encoded}` : "/products";
  const current = new URLSearchParams();
  for (const key of SHOP_URL_KEYS) {
    const value = params.get(key)?.trim() ?? "";
    if (value) current.set(key, value);
  }
  const currentPath = current.toString() ? `/products?${current.toString()}` : "/products";
  return next === currentPath ? null : next;
}

export function patchShopQuery(query: ProductsShopQuery, patch: Partial<ProductsShopQuery>): ProductsShopQuery {
  return { ...query, ...patch };
}

export function clearShopFilters(query: ProductsShopQuery): ProductsShopQuery {
  return patchShopQuery(query, {
    aisle: query.q ? "" : query.aisle,
    market: "",
    day: "",
    openToday: false,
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

export function hasShopFilters(query: ProductsShopQuery) {
  return Boolean(
    query.market ||
      query.day ||
      query.openToday ||
      query.pickup ||
      query.sold ||
      query.price ||
      query.diet.length ||
      query.hasPrice ||
      query.hasPhoto ||
      query.kind ||
      (query.q && query.aisle),
  );
}

export function isShopBrowse(query: ProductsShopQuery) {
  return Boolean(query.q || query.aisle || hasShopFilters(query) || query.sort !== "match");
}

/** Cached category pages only. A search, day, or extra filter is a live read. */
export function isCachedCategoryQuery(query: ProductsShopQuery) {
  return Boolean(
    query.aisle &&
      !query.q &&
      !hasShopFilters(query) &&
      (query.sort === "match" || query.sort === "name") &&
      query.page === 1 &&
      !query.open,
  );
}

export function shopOffset(page: number) {
  return Math.max(0, (Math.min(page, 5) - 1) * PRODUCT_PAGE);
}

export function dietLabel(tag: string) {
  return SHOP_DIETS.find((item) => item.id === tag)?.label ?? tag;
}
