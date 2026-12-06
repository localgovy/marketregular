"use server";

import { loadShopperPreview } from "@/app/preview/vendor-portal/shopper/build-preview";
import type { VendorPreviewSnapshot } from "@/app/preview/_lib/vendor-portal-mock-data";
import type { VendorAtlasData } from "@/lib/vendor-atlas-data";

export async function previewShopperPage(snapshot: VendorPreviewSnapshot | null): Promise<VendorAtlasData> {
  return loadShopperPreview(snapshot);
}
