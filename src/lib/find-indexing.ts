import { categoriesForFindScope, PET_FOOD_CATEGORY, type FindClassifierScope } from "@/lib/product-categories";

type FindMatch = {
  matchSlugs: readonly string[];
  matchClassifiers?: readonly string[];
  classifierScope?: FindClassifierScope;
};

/** Match the same key order and menu scope in the guide and the sitemap. */
export function findMatchKeys(page: FindMatch) {
  const sortedKeys = (keys: readonly string[]) => [...new Set(keys)].filter(Boolean).sort();
  return {
    slugs: sortedKeys(page.matchSlugs),
    classifiers: sortedKeys(page.matchClassifiers ?? []),
  };
}

export function findMenuInScope(scope: FindClassifierScope | undefined) {
  const { categories, includeNull } = categoriesForFindScope(scope);
  const allowed = new Set<string>(categories);
  return (menu: { product_category?: string | null }) => {
    const category = menu.product_category;
    if (category === PET_FOOD_CATEGORY) return false;
    return category == null ? includeNull : allowed.has(category);
  };
}

export function findGuideIsIndexable(vendorCount: number) {
  return vendorCount >= 5;
}

export function hasIndexableFindVendors(
  page: FindMatch,
  menus: readonly { vendor_id: string; product_category?: string | null }[],
  eligibleVendorIds: ReadonlySet<string>,
) {
  const inScope = findMenuInScope(page.classifierScope);
  const matching = new Set<string>();
  for (const menu of menus) {
    if (!eligibleVendorIds.has(menu.vendor_id) || !inScope(menu)) continue;
    matching.add(menu.vendor_id);
    if (findGuideIsIndexable(matching.size)) return true;
  }
  return false;
}
