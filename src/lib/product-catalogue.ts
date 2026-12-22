import { FIND_CATEGORIES, listedFindPages } from "@/data/find-pages";
import { findSlugRedirectsToProducts } from "@/data/find-redirects";
import { parseCatalogueSort, productsBrowsePath, type CatalogueSort } from "@/lib/product-browse-href";

export type { CatalogueSort };
export { parseCatalogueSort };

export const BREAKFAST_ID = "breakfast";

/** Six aisles shown as tiles. The rest are chips. */
export const FEATURED_AISLE_IDS = [
  "vegetables",
  "apples-and-fruit",
  "bread-and-bakery",
  "pies-and-sweets",
  "cheese-and-dairy",
  "prepared-foods",
] as const;

/** Editorial order for the opening grid. Not a popularity ranking. */
export const FEATURED_PRODUCT_SLUGS = [
  "sourdough-toronto",
  "eggs-toronto",
  "honey-toronto",
  "apples-toronto",
  "cheese-toronto",
  "coffee-toronto",
  "cookies-toronto",
  "pizza-toronto",
  "croissants-toronto",
  "maple-syrup-toronto",
  "carrots-toronto",
  "tea-toronto",
] as const;

export const BREAKFAST_SLUGS = [
  "sourdough-toronto",
  "eggs-toronto",
  "honey-toronto",
  "coffee-toronto",
  "croissants-toronto",
  "maple-syrup-toronto",
] as const;

export const PRODUCT_TRIES = [
  { term: "Sourdough", slug: "sourdough-toronto" },
  { term: "Eggs", slug: "eggs-toronto" },
  { term: "Honey", slug: "honey-toronto" },
  { term: "Coffee", slug: "coffee-toronto" },
] as const;

const AISLE_LINES: Record<string, string> = {
  "bread-and-bakery": "Loaves, bagels, and delectable baked goods",
  "pies-and-sweets": "Pies, cookies, cakes, and tarts",
  "prepared-foods": "Soups, sandwiches, and cooked plates",
  vegetables: "Greens, roots, any type of produce you need",
  "apples-and-fruit": "Apples, berries, even hard-to-find exotic fruits",
  "meat-and-turkey": "Beef, pork, chicken, and sausages",
  seafood: "Fish and seafood",
  eggs: "Eggs",
  "cheese-and-dairy": "Cheese, milk, butter, and yogurt",
  honey: "Honey",
  maple: "Maple syrup and maple butter",
  "preserves-and-sauces": "Jams, pickles, and preserves",
  "nuts-and-snacks": "Nuts, popcorn, granola, and dried fruit",
  "flour-and-grains": "Flour, grains, and baking mixes",
  "coffee-and-tea": "Coffee and tea",
  beverages: "Juice, lemonade, cider, and smoothies",
  alcohol: "Wine and beer",
  "jewellery-and-accessories": "Earrings, necklaces, bracelets, and rings",
  "body-care": "Soap, skincare, lip balm, and hair care",
  "candles-and-crafts": "Candles",
  "plants-and-flowers": "Cut flowers, houseplants, and seedlings",
};

/** Attribute groups. Their guides stay at /find and in search. */
const ATTRIBUTE_AISLE_IDS = new Set<string>(["cuisine", "production", "format"]);

const aisleIds = new Set<string>([BREAKFAST_ID, ...FIND_CATEGORIES.map((category) => category.id)]);

export type CataloguePage = {
  term: string;
  slug: string;
  category: string;
  vendors: number;
};

export type CatalogueAisle = {
  id: string;
  label: string;
  line: string;
  pages: CataloguePage[];
};

export function parseAisle(value: string | null | undefined) {
  const aisle = value?.trim() ?? "";
  return aisleIds.has(aisle) ? aisle : null;
}

/**
 * Path to replace a browse URL that does not match the page.
 * `sort=featured` is the default, so it is not a different page.
 * Null means the URL can stay.
 */
export function canonicalBrowsePath(rawAisle: string | undefined, rawSort: string | undefined) {
  const aisleRaw = rawAisle?.trim() ?? "";
  const sortRaw = rawSort?.trim() ?? "";
  const aisle = parseAisle(aisleRaw);
  const aisleInvalid = aisleRaw !== "" && aisle == null;
  const sortInvalid = sortRaw !== "" && sortRaw !== "name" && sortRaw !== "featured";
  const sortRedundant = sortRaw === "featured";
  if (!aisleInvalid && !sortInvalid && !sortRedundant) return null;
  const sort: CatalogueSort = sortRaw === "name" ? "name" : "featured";
  return productsBrowsePath(aisleInvalid ? null : aisle, sort);
}

/** Full products URL for the filters the page actually applies. Null when the request already matches. */
export function canonicalProductPath(input: {
  q: string;
  openRaw: string;
  openToday: boolean;
  market: string;
  marketRaw: string;
  dayRaw: string;
  day: number | null;
  aisleRaw: string;
  sortRaw: string;
}) {
  const aisle = parseAisle(input.aisleRaw);
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.openToday) params.set("open", "1");
  if (input.market) params.set("market", input.market);
  if (input.day != null) params.set("day", String(input.day));
  if (aisle) params.set("aisle", aisle);
  if (input.sortRaw === "name") params.set("sort", "name");
  const query = params.toString();
  const path = query ? `/products?${query}` : "/products";
  const openDirty = input.openRaw !== "" && input.openRaw !== "1";
  const dayDirty =
    input.dayRaw !== "" &&
    input.day == null &&
    input.dayRaw !== "today" &&
    input.dayRaw !== "weekend";
  const marketDirty = input.marketRaw !== "" && input.market === "";
  const shopSort = input.sortRaw === "featured" || input.sortRaw === "match" || input.sortRaw === "";
  const sortDirty = Boolean(input.sortRaw) && !shopSort && input.sortRaw !== "name" && input.sortRaw !== "next" && input.sortRaw !== "low" && input.sortRaw !== "high";
  if (!openDirty && !dayDirty && !marketDirty && !sortDirty) return null;
  if (input.sortRaw === "name") params.set("sort", "name");
  else if (input.sortRaw === "next" || input.sortRaw === "low" || input.sortRaw === "high") params.set("sort", input.sortRaw);
  const kept = params.toString();
  return kept ? `/products?${kept}` : "/products";
}

export function aisleLabel(aisle: string) {
  if (aisle === BREAKFAST_ID) return "Breakfast staples";
  return FIND_CATEGORIES.find((category) => category.id === aisle)?.label ?? null;
}

export function aisleLine(aisle: string) {
  if (aisle === BREAKFAST_ID) return "Bread, eggs, honey, coffee, and maple.";
  return AISLE_LINES[aisle] ?? "";
}

/** Curated find pages that still resolve. Folded slugs stay in search, not here. */
export function liveFindPages(): CataloguePage[] {
  return listedFindPages()
    .filter((page) => !findSlugRedirectsToProducts(page.slug))
    .map((page) => ({
      term: page.term,
      slug: page.slug,
      category: page.category,
      vendors: page.vendors,
    }));
}

export function catalogueAisles(pages: CataloguePage[]): CatalogueAisle[] {
  return FIND_CATEGORIES.filter((category) => !ATTRIBUTE_AISLE_IDS.has(category.id)).map((category) => ({
    id: category.id,
    label: category.label,
    line: AISLE_LINES[category.id] ?? "",
    pages: pages.filter((page) => page.category === category.id),
  })).filter((aisle) => aisle.pages.length > 0);
}

export function splitAisles(aisles: CatalogueAisle[]) {
  const byId = new Map(aisles.map((aisle) => [aisle.id, aisle]));
  const featured = FEATURED_AISLE_IDS.flatMap((id) => {
    const aisle = byId.get(id);
    return aisle ? [aisle] : [];
  });
  const featuredIds = new Set<string>(featured.map((aisle) => aisle.id));
  return {
    featured,
    rest: aisles.filter((aisle) => !featuredIds.has(aisle.id)),
  };
}

export function filterCatalogue<T extends CataloguePage>(pages: readonly T[], aisle: string | null): T[] {
  if (!aisle) return [...pages];
  if (aisle === BREAKFAST_ID) {
    const wanted = new Set<string>(BREAKFAST_SLUGS);
    return pages.filter((page) => wanted.has(page.slug));
  }
  return pages.filter((page) => page.category === aisle);
}

/** First card in an aisle when the sort is featured. */
const AISLE_FEATURED_LEADS: Partial<Record<string, string>> = {
  "bread-and-bakery": "bread-toronto",
};

export function sortCatalogue<T extends CataloguePage>(
  pages: readonly T[],
  sort: CatalogueSort,
  aisle: string | null = null,
): T[] {
  if (sort === "name") {
    return [...pages].sort((a, b) => a.term.localeCompare(b.term, "en-CA"));
  }
  const rank = new Map<string, number>(FEATURED_PRODUCT_SLUGS.map((slug, index) => [slug, index]));
  const sorted = [...pages].sort((a, b) => {
    const ai = rank.get(a.slug);
    const bi = rank.get(b.slug);
    if (ai != null && bi != null) return ai - bi;
    if (ai != null) return -1;
    if (bi != null) return 1;
    return 0;
  });
  const lead = aisle ? AISLE_FEATURED_LEADS[aisle] : undefined;
  if (!lead) return sorted;
  const index = sorted.findIndex((page) => page.slug === lead);
  if (index <= 0) return sorted;
  const [page] = sorted.splice(index, 1);
  if (page) sorted.unshift(page);
  return sorted;
}

export function catalogueHeading(aisle: string | null) {
  if (!aisle) {
    return {
      title: "Find a product",
      blurb: "",
    };
  }
  const label = aisleLabel(aisle) ?? "Products";
  const line = aisleLine(aisle);
  return {
    title: label,
    blurb: line && line !== label ? line : "Vendors that list it, and the markets where they set up.",
  };
}

export type BrowseGuide = CataloguePage & {
  imageUrl: string | null;
  imageAlt: string | null;
};

export type CatalogueSpotlightView = {
  label: string;
  blurb: string;
  guideCount: number;
  vendorCount: number;
  photo: { url: string; alt: string } | null;
  topGuides: Array<{
    term: string;
    slug: string;
    vendors: number;
    photoUrl: string | null;
  }>;
};

const BREAKFAST_BLURB =
  "Fresh-baked sourdough, free-run farm eggs, raw Ontario honey, small-batch coffee, and wood-fired maple syrup.";
const ALL_SPOTLIGHT_BLURB =
  "Compare what Toronto market vendors grow, bake, and prepare — with listed prices, vendor ratings, and weekly market hours.";

/** Spotlight copy for one aisle. Attribute aisles stay on the default plate. */
export function catalogueSpotlightView(input: {
  guides: readonly BrowseGuide[];
  aisles: readonly CatalogueAisle[];
  aisle: string | null;
  aislePhotos: Readonly<Record<string, { url: string; alt: string }>>;
}): CatalogueSpotlightView {
  const aisleObj =
    input.aisle && input.aisle !== BREAKFAST_ID
      ? input.aisles.find((item) => item.id === input.aisle) ?? null
      : null;
  const bySlug = new Map(input.guides.map((guide) => [guide.slug, guide]));
  const pages = !input.aisle
    ? input.guides.slice(0, 8)
    : input.aisle === BREAKFAST_ID
      ? input.guides.filter((guide) => (BREAKFAST_SLUGS as readonly string[]).includes(guide.slug))
      : aisleObj
        ? aisleObj.pages.flatMap((page) => {
            const guide = bySlug.get(page.slug);
            return guide ? [guide] : [];
          })
        : input.guides.slice(0, 8);
  const lead = pages[0];
  const aislePhoto = aisleObj ? input.aislePhotos[aisleObj.id] : undefined;
  const photo =
    aislePhoto ??
    (lead?.imageUrl ? { url: lead.imageUrl, alt: lead.imageAlt ?? lead.term } : null);
  return {
    label:
      input.aisle === BREAKFAST_ID
        ? "Breakfast staples"
        : aisleObj
          ? aisleObj.label
          : "Featured market products",
    blurb:
      input.aisle === BREAKFAST_ID
        ? BREAKFAST_BLURB
        : aisleObj
          ? aisleObj.line ||
            `Compare ${aisleObj.label.toLowerCase()} across Toronto farmers' markets.`
          : ALL_SPOTLIGHT_BLURB,
    guideCount: pages.length,
    vendorCount: pages.reduce((sum, page) => sum + page.vendors, 0),
    photo,
    topGuides: pages.slice(0, 6).map((page) => ({
      term: page.term.replace(/^General\s+/i, ""),
      slug: page.slug,
      vendors: page.vendors,
      photoUrl: page.imageUrl,
    })),
  };
}
