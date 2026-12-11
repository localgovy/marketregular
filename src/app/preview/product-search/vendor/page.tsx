import type { Metadata } from "next";
import { ProductSearchVendorDesk } from "@/app/preview/_components/product-search-vendor-desk";
import {
  ProductSearchPreviewBar,
  productSearchPreviewState,
} from "@/app/preview/_components/product-search-preview-bar";

export const metadata: Metadata = {
  title: "Product search, vendor",
  robots: { index: false, follow: false },
};

export default async function ProductSearchVendorPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; view?: string }>;
}) {
  const params = await searchParams;
  const state = productSearchPreviewState(params.state, "vendor");
  const view = params.view === "analytics" ? "analytics" : "today";
  return (
    <>
      <ProductSearchPreviewBar desk="vendor" state={state} view={view === "analytics" ? "analytics" : undefined} />
      <ProductSearchVendorDesk state={state} view={view} />
    </>
  );
}
