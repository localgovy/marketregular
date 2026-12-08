import type { Metadata } from "next";
import { MarketOpportunitiesPanel } from "@/components/market-opportunities-panel";
import { OPPORTUNITY_PREVIEW } from "@/app/preview/_lib/opportunity-preview-data";
import { SITE_NAME } from "@/lib/constants";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Market opportunities · ${SITE_NAME}`,
  robots: { index: false, follow: false },
};

export default function OpportunityPreviewPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-6 border-b border-border pb-4">
        <h1>Market opportunities</h1>
        <p className="type-lede mt-2 text-muted-foreground">Openings markets have posted. Apply on the market’s own site.</p>
      </header>
      <MarketOpportunitiesPanel opportunities={OPPORTUNITY_PREVIEW} />
    </div>
  );
}
