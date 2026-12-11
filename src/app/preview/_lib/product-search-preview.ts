import { AUDIENCE_METRICS, type ListingAudienceReport } from "@/lib/listing-audience";
import {
  PRODUCT_SEARCH_STARTED_ON,
  type ProductSearchPhrase,
  type ProductSearchReport,
} from "@/lib/product-search-analytics";

/** Handwritten totals for the product search preview. Nothing here is recorded. */

export type ProductSearchPreviewState = "sample" | "empty" | "unavailable" | "draft" | "staff";

export function parseProductSearchPreviewState(
  value: string | undefined,
  desk: "market" | "vendor",
): ProductSearchPreviewState {
  if (value === "empty" || value === "unavailable" || value === "draft") return value;
  if (value === "staff" && desk === "market") return "staff";
  return "sample";
}

export const previewAudienceSample: ListingAudienceReport = {
  asOf: PRODUCT_SEARCH_STARTED_ON,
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

export const previewAudienceEmpty: ListingAudienceReport = {
  asOf: PRODUCT_SEARCH_STARTED_ON,
  empty: true,
  metrics: AUDIENCE_METRICS.map((metric) => ({ metric, last7: 0, prev7: 0, last30: 0 })),
};

function phrase(text: string, last7: number, prev7: number, last30: number): ProductSearchPhrase {
  return { phrase: text, last7, prev7, last30 };
}

export const marketSearchSample: ProductSearchReport = {
  asOf: PRODUCT_SEARCH_STARTED_ON,
  empty: false,
  searches: { last7: 52, prev7: 34, last30: 128 },
  phrases: [
    phrase("sourdough", 18, 11, 46),
    phrase("honey", 9, 9, 22),
    phrase("fish", 7, 4, 15),
    phrase("flowers", 3, 6, 12),
  ],
  unmatched: [phrase("oysters", 4, 1, 6), phrase("kombucha", 2, 2, 5)],
};

export const vendorSearchSample: ProductSearchReport = {
  asOf: PRODUCT_SEARCH_STARTED_ON,
  empty: false,
  searches: { last7: 33, prev7: 21, last30: 74 },
  phrases: [phrase("sourdough", 14, 9, 31), phrase("rye", 6, 8, 19), phrase("cinnamon bun", 5, 2, 11)],
};

export const productSearchEmpty: ProductSearchReport = {
  asOf: PRODUCT_SEARCH_STARTED_ON,
  empty: true,
  searches: { last7: 0, prev7: 0, last30: 0 },
  phrases: [],
};

export function searchReportFor(
  state: ProductSearchPreviewState,
  desk: "market" | "vendor",
): ProductSearchReport | null {
  if (state === "unavailable") return null;
  if (state === "empty" || state === "draft") return productSearchEmpty;
  return desk === "market" ? marketSearchSample : vendorSearchSample;
}

export function previewAudienceFor(state: ProductSearchPreviewState): ListingAudienceReport {
  return state === "draft" ? previewAudienceEmpty : previewAudienceSample;
}
