import { vendorProductTags } from "@/lib/vendor-tags";
import { menuCategoryLabel } from "@/lib/product-categories";

/**
 * Stored product tags that name a real display category.
 * Dietary tags, origin tags, and anything not listed here are not a category.
 * There is no default: an unmapped stall stays uncategorised.
 *
 * Targets are existing product-category ids. Non-food tags use the same
 * browse categories the markets directory already uses for those tags.
 */
export const TAG_TO_CATEGORY: Record<string, string> = {
  bakery: "bread-and-bakery",
  bread: "bread-and-bakery",
  sweets: "pies-and-sweets",
  "prepared-food": "prepared-foods",
  produce: "vegetables",
  organic: "vegetables",
  fruit: "apples-and-fruit",
  meat: "meat-and-turkey",
  poultry: "meat-and-turkey",
  seafood: "seafood",
  eggs: "eggs",
  cheese: "cheese-and-dairy",
  dairy: "cheese-and-dairy",
  honey: "honey",
  maple: "maple",
  preserves: "preserves-and-sauces",
  coffee: "coffee-and-tea",
  tea: "coffee-and-tea",
  mushrooms: "vegetables",
  flowers: "garden-and-outdoor",
  plants: "garden-and-outdoor",
  crafts: "art-and-stationery",
  jewelry: "clothing-and-accessories",
  beer: "alcohol",
  cider: "alcohol",
  wine: "alcohol",
};

/** Unique display categories for a stall's stored tags, in tag order. */
export function categoryIdsForVendor(name: string, tags: string[] | undefined) {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const tag of vendorProductTags(name, tags ?? [])) {
    const category = TAG_TO_CATEGORY[tag];
    if (!category || seen.has(category)) continue;
    seen.add(category);
    ids.push(category);
  }
  return ids;
}

export function categoryLabel(categoryId: string) {
  return menuCategoryLabel(categoryId);
}

function marketList(names: string[]) {
  const shown = names.slice(0, 2);
  const rest = names.length - shown.length;
  const head = shown.join(" and ");
  if (rest <= 0) return head;
  const noun = rest === 1 ? "market" : "markets";
  return `${head}, and ${rest} other Ontario farmers' ${noun}`;
}

/**
 * Page summary under the stall name.
 * A real about wins. A known category keeps the existing sentence.
 * With neither, the line only says where the stall sells.
 */
export function vendorSummaryLine({
  name,
  about,
  categoryLabel: category,
  marketNames,
}: {
  name: string;
  about: string | null | undefined;
  categoryLabel: string | null;
  marketNames: string[];
}) {
  const written = about?.trim();
  if (written) return written;
  const markets = marketNames.map((market) => market.trim()).filter(Boolean);
  const label = category?.trim() || null;
  if (markets.length > 0 && label) {
    return `${name} brings ${label.toLowerCase()} and seasonal market goods to ${marketList(markets)}.`;
  }
  if (markets.length > 0) {
    return `${name} sells at ${marketList(markets)}.`;
  }
  if (label) {
    return `${name} is a Toronto & Ontario farmers' market vendor known for ${label.toLowerCase()}.`;
  }
  return `${name} is a Toronto & Ontario farmers' market vendor.`;
}
