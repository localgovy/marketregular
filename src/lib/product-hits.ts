import { findPageForProductSlug } from "@/data/find-pages";

export const PRODUCT_PAGE = 40;
export const MIN_PRODUCT_SEARCH_CHARS = 2;
export const MAX_PRODUCT_SEARCH_OFFSET = 160;

export type ProductMarketHit = {
  name: string;
  slug: string;
  city?: string | null;
  days: number[];
  hours: Array<{ day: string; hours: string }>;
  ratingAvg: number | null;
  reviewCount: number;
  logoUrl?: string | null;
  /** This hall's session today. Open and later are the ones the badge is naming. */
  session?: "open" | "later" | "off";
};

export type ProductHit = {
  itemName: string;
  category: string | null;
  productSlug: string | null;
  priceCents: number | null;
  vendorName: string;
  vendorSlug: string;
  logoUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number;
  markets: ProductMarketHit[];
  /** Hall is open now or still opens later today. */
  openToday: boolean;
  badge: "Open now" | "Later today" | "Selling this weekend" | null;
  href: string;
  imageUrl: string | null;
  saleOffer: {
    href: string;
    label: "Add to cart" | "Reserve";
  } | null;
};

export type VendorHit = {
  name: string;
  slug: string;
  href: string;
  logoUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number;
};

const BANNED_KEYS = new Set([
  "email",
  "phone",
  "claim_note",
  "claim_source",
  "claimed_by",
  "product_category_source",
]);

export function assertPublicSearchPayload(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertPublicSearchPayload(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (BANNED_KEYS.has(key.toLowerCase())) {
      throw new Error("Search returned a private field");
    }
    assertPublicSearchPayload(child);
  }
}

export function isAlcoholCategory(category: string | null | undefined) {
  return category === "alcohol";
}

/** Only a classified alcohol item is reserved and paid at the stall. */
export function reservesAtStall(category: string | null | undefined, markedAlcohol = false) {
  return isAlcoholCategory(category) || markedAlcohol === true;
}

export function visiblePriceCents(
  category: string | null | undefined,
  cents: number | null,
  markedAlcohol = false,
) {
  if (reservesAtStall(category, markedAlcohol)) return null;
  return cents;
}

export function productHref(productSlug: string | null, itemName: string) {
  const page = findPageForProductSlug(productSlug);
  if (page) return `/find/${page.slug}`;
  return `/products?q=${encodeURIComponent(itemName)}`;
}
