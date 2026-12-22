import { findPageForProductSlug } from "@/data/find-pages";
import { findSlugRedirectsToProducts } from "@/data/find-redirects";
import { PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";
import { formatPrice } from "@/lib/format";
import { visiblePriceCents } from "@/lib/product-hits";
import { productFromInput, type SavedProduct } from "@/lib/product-saves";
import { saleOffer } from "@/lib/selling";
import { dietLabel, type ProductsShopQuery } from "@/lib/products-shop-query";
import { LAUNCH_TZ } from "@/lib/launch";
import { zonedParts } from "@/lib/schedule";

export type ShopMarket = {
  name: string;
  slug: string;
  days: number[];
  stall: string | null;
};

export type ShopProduct = {
  id: string;
  name: string;
  category: string | null;
  productSlug: string | null;
  priceCents: number | null;
  vendorName: string;
  vendorSlug: string;
  logoUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number;
  markets: ShopMarket[];
  imageUrl: string | null;
  description: string;
  dietary: string[];
  canBuy: boolean;
  containsAlcohol: boolean;
  saleOffer: { href: string; label: "Buy" | "Reserve" } | null;
  href: string;
};

export type ShopCategoryCount = {
  id: string;
  name: string;
  count: number;
  vendors: number;
  photo: string | null;
};

export type ShopMarketTile = {
  slug: string;
  name: string;
  city: string;
  vendors: number;
  logo: string | null;
  hours: string;
  openToday: boolean;
};

/** slug, province, then weekday/open/close/season rows. */
export type ShopMarketClock = [
  string,
  string,
  Array<[number, string, string, string | null, string | null]>,
];

export function categoryName(id: string | null | undefined) {
  if (!id) return null;
  return PRODUCT_CATEGORY_LABELS[id as ProductCategory] ?? null;
}

export function productHref(productSlug: string | null, itemName: string) {
  const page = findPageForProductSlug(productSlug);
  if (page && !findSlugRedirectsToProducts(page.slug)) return `/find/${page.slug}`;
  return `/products?q=${encodeURIComponent(itemName)}`;
}

export function priceSticker(item: ShopProduct) {
  if (item.category === "alcohol" || item.containsAlcohol) return null;
  if (item.priceCents == null) return { kind: "market" as const, text: "Market price" };
  return { kind: "price" as const, text: formatPrice(item.priceCents) ?? "Market price" };
}

export function savedProductFromShop(item: ShopProduct): SavedProduct | null {
  return productFromInput({
    vendorSlug: item.vendorSlug,
    vendorName: item.vendorName,
    ratingAvg: item.ratingAvg,
    reviewCount: item.reviewCount,
    items: [{ name: item.name, priceCents: item.priceCents, href: item.href }],
    markets: item.markets.map((market) => ({
      slug: market.slug,
      name: market.name,
      days: market.days,
      hours: [],
      ratingAvg: null,
      reviewCount: 0,
    })),
  });
}

export function offerForShop(item: {
  id: string;
  vendorSlug: string;
  canBuy: boolean;
  category: string | null;
  containsAlcohol: boolean;
  priceCents: number | null;
  cardSalesOpen: boolean;
}) {
  return saleOffer({
    id: item.id,
    vendorSlug: item.vendorSlug,
    canBuy: item.canBuy,
    category: item.category,
    containsAlcohol: item.containsAlcohol,
    priceCents: item.priceCents,
    cardSalesOpen: item.cardSalesOpen,
  });
}

export function visibleShopPrice(category: string | null, cents: number | null, alcohol: boolean) {
  return visiblePriceCents(category, cents, alcohol);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function torontoWeekdayNow(now = new Date()) {
  return zonedParts(now, LAUNCH_TZ).weekday;
}

export function listingWhen(item: ShopProduct, query: ProductsShopQuery, now = new Date(), marketSlug?: string) {
  const selected = marketSlug || query.market;
  let locs = item.markets;
  if (selected && locs.some((loc) => loc.slug === selected)) {
    locs = [locs.find((loc) => loc.slug === selected)!, ...locs.filter((loc) => loc.slug !== selected)];
  }
  const loc = locs[0];
  if (!loc) {
    return { marketName: "Market details in the vendor menu", marketSlug: "", stall: "", dateLabel: "Check market dates", unknown: true };
  }
  return { marketName: loc.name, marketSlug: loc.slug, stall: loc.stall ?? "", ...marketWhen(loc.days, query, now) };
}

export function marketWhen(days: number[], query: ProductsShopQuery, now = new Date()) {
  const today = torontoWeekdayNow(now);
  const wanted =
    query.day === "today" || query.openToday
      ? [today]
      : query.day === "weekend"
        ? [6, 0]
        : query.day
          ? [Number(query.day)]
          : [];
  const openDays = wanted.length ? days.filter((day) => wanted.includes(day)) : days;
  const next = openDays.length ? openDays.slice().sort((a, b) => ((a - today + 7) % 7) - ((b - today + 7) % 7))[0] : null;
  const dateLabel =
    next == null
      ? "Check market dates"
      : next === today
        ? "Today"
        : next === (today + 1) % 7
          ? "Tomorrow"
          : WEEKDAYS[next] ?? "Check market dates";
  return { dateLabel, unknown: next == null };
}

export function shopDayLabel(day: string) {
  if (day === "today") return "Today";
  if (day === "weekend") return "This weekend";
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return names[Number(day)] ?? "Market day";
}

export function weekendDateLabel(now = new Date()) {
  const weekday = torontoWeekdayNow(now);
  const toSaturday = weekday === 0 ? 6 : (6 - weekday + 7) % 7;
  const saturday = new Date(now.getTime() + toSaturday * 86_400_000);
  const sunday = new Date(saturday.getTime() + 86_400_000);
  const stamp = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: LAUNCH_TZ, weekday: "short", month: "short", day: "numeric" }).format(date);
  return `${stamp(saturday)} and ${stamp(sunday)}`;
}

export function holidaySeason(now = new Date()) {
  const stamp = new Intl.DateTimeFormat("en-CA", {
    timeZone: LAUNCH_TZ,
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return stamp >= "11-15" && stamp <= "12-24";
}

export function dietTags(tags: string[]) {
  return tags.map((tag) => dietLabel(tag));
}

export function resultSummary(total: number | null, loaded: number, shown: number, exact = true) {
  const noun = (count: number) => (count === 1 ? "product" : "products");
  if (total != null && !exact) {
    const label = `${total.toLocaleString("en-CA")}+`;
    return {
      title: `${label} ${noun(total)}`,
      detail: `Showing ${Math.min(shown, total)} of ${label}.`,
    };
  }
  if (total != null) {
    return {
      title: `${total.toLocaleString("en-CA")} ${noun(total)}`,
      detail: `Showing ${Math.min(shown, total)} of ${total.toLocaleString("en-CA")}.`,
    };
  }
  return {
    title: `${loaded.toLocaleString("en-CA")} ${noun(loaded)}`,
    detail: loaded ? `Showing ${shown} of ${loaded.toLocaleString("en-CA")} found so far.` : "",
  };
}
