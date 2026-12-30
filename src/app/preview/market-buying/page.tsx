import type { Metadata } from "next";
import { MarketBuyingPreview } from "@/app/preview/_components/market-buying-preview";
import { SITE_NAME } from "@/lib/constants";

export const metadata: Metadata = {
  title: { absolute: `Buying states · ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

export default function MarketBuyingPreviewPage() {
  return <MarketBuyingPreview />;
}
