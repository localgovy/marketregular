import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketPortalEditor } from "@/components/market-portal-editor";
import { deskPreviewListing } from "@/app/preview/_lib/market-desk-preview";
import { AUDIENCE_METRICS, type ListingAudienceReport } from "@/lib/listing-audience";

export const metadata: Metadata = {
  title: "Page numbers",
  robots: { index: false, follow: false },
};

const empty: ListingAudienceReport = {
  asOf: "2026-12-08",
  empty: true,
  metrics: AUDIENCE_METRICS.map((metric) => ({ metric, last7: 0, prev7: 0, last30: 0 })),
};

const sample: ListingAudienceReport = {
  asOf: "2026-12-08",
  empty: false,
  metrics: [
    { metric: "page_view", last7: 128, prev7: 80, last30: 410 },
    { metric: "save", last7: 6, prev7: 9, last30: 22 },
    { metric: "website", last7: 14, prev7: 14, last30: 41 },
    { metric: "instagram", last7: 11, prev7: 4, last30: 27 },
    { metric: "directions", last7: 19, prev7: 7, last30: 44 },
    { metric: "apply", last7: 2, prev7: 0, last30: 3 },
    { metric: "phone", last7: 1, prev7: 3, last30: 8 },
    { metric: "email", last7: 0, prev7: 1, last30: 2 },
  ],
};

export default async function ListingAudiencePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  const { state } = await searchParams;
  const report = state === "sample" ? sample : empty;
  return (
    <div className="mx-auto w-full max-w-6xl py-6">
      <Suspense fallback={<p className="px-4 text-base text-muted-foreground sm:px-6">Loading your market.</p>}>
        <MarketPortalEditor
          listing={deskPreviewListing("week")}
          basePath="/preview/listing-audience"
          now="2026-12-08T15:00:00.000Z"
          preview
          audience={report}
        />
      </Suspense>
    </div>
  );
}
