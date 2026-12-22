import { revalidatePath, revalidateTag } from "next/cache";
import { MENU_PRICE_TAG, vendorMenuTag } from "@/lib/directory-cache";
import { clearPriceSearchMemory } from "@/lib/data/product-search";
import { importedVendorPaths } from "@/lib/imports/server/preview";

/**
 * A price edit refreshes that vendor's menu and the pages that show it.
 * Rosters, hours, photos, census, and the sitemap stay cached.
 */
export function invalidateImportedVendor(
  vendorId: string,
  slug: string | null,
  marketPaths: readonly string[] = [],
) {
  const paths = [...importedVendorPaths(vendorId, slug), ...marketPaths];
  try {
    revalidateTag(vendorMenuTag(vendorId), { expire: 0 });
    revalidateTag(MENU_PRICE_TAG, { expire: 0 });
    clearPriceSearchMemory();
    revalidatePath("/find/[slug]", "page");
    revalidatePath("/products");
    revalidatePath("/products/browse/[aisle]/[sort]", "page");
    for (const path of paths) {
      if (path) revalidatePath(path);
    }
    return true;
  } catch (error) {
    console.error("import cache", error instanceof Error ? error.message : "failed");
    return false;
  }
}
