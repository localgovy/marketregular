import { DIRECTORY_TAG } from "@/lib/directory-cache";
import { clearDirectoryMemory } from "@/lib/data/catalog";
import { revalidatePath, revalidateTag, updateTag } from "next/cache";

function revalidateListings(extra: string[]) {
  revalidatePath("/");
  revalidatePath("/markets");
  revalidatePath("/products");
  revalidatePath("/events");
  revalidatePath("/feed");
  revalidatePath("/sitemap.xml");
  for (const path of extra) {
    if (path) revalidatePath(path);
  }
}

/**
 * Drop the published snapshot and the indexes that render it.
 * A layout scope would mark every market and stall page stale at once.
 * Callers pass the listing paths that actually changed.
 */
export function revalidatePublishedDirectory(extra: string[] = []) {
  clearDirectoryMemory();
  updateTag(DIRECTORY_TAG);
  revalidateListings(extra);
}

/**
 * Same refresh for Route Handlers and `after()` callbacks, where `updateTag`
 * throws. Stripe webhooks and the order sweep land here.
 */
export function expirePublishedDirectory(extra: string[] = []) {
  clearDirectoryMemory();
  revalidateTag(DIRECTORY_TAG, { expire: 0 });
  revalidateListings(extra);
}
