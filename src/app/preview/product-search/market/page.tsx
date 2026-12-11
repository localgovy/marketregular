import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketPortalEditor } from "@/components/market-portal-editor";
import { ProductSearchPanel } from "@/components/product-search-panel";
import { deskPreviewListing } from "@/app/preview/_lib/market-desk-preview";
import {
  marketSearchSample,
  previewAudienceFor,
  searchReportFor,
} from "@/app/preview/_lib/product-search-preview";
import {
  ProductSearchPreviewBar,
  productSearchPreviewState,
} from "@/app/preview/_components/product-search-preview-bar";

export const metadata: Metadata = {
  title: "Product search, market",
  robots: { index: false, follow: false },
};

export default async function ProductSearchMarketPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; view?: string }>;
}) {
  const params = await searchParams;
  const state = productSearchPreviewState(params.state, "market");
  const view =
    state === "staff"
      ? undefined
      : params.view === "find"
        ? "find"
        : params.view === "analytics"
          ? "analytics"
          : undefined;
  const listing = deskPreviewListing(state === "draft" ? "draft" : "week");
  return (
    <>
      <ProductSearchPreviewBar desk="market" state={state} view={view} />
      {state === "staff" ? (
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          <ProductSearchPanel
            report={marketSearchSample}
            kind="market"
            voice="this"
            name={listing.name}
            published
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-6xl">
          <Suspense fallback={<p className="px-4 py-10 text-base text-muted-foreground sm:px-6">Loading the market desk.</p>}>
            <MarketPortalEditor
              key={state}
              listing={listing}
              basePath="/preview/product-search/market"
              now="2026-12-11T15:00:00.000Z"
              preview
              audience={previewAudienceFor(state)}
              search={searchReportFor(state, "market")}
            />
          </Suspense>
        </div>
      )}
    </>
  );
}
