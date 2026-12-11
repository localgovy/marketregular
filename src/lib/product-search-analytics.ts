import { formatAudienceCount, listingAudienceStartedLabel } from "@/lib/listing-audience";

/** Owner and staff shape for product search counts. */

export const PRODUCT_SEARCH_STARTED_ON = "2026-12-11";

export const PRODUCT_SEARCH_PHRASE_CAP = 8;

const SEARCH_WINDOW =
  "Last 7 days compared with the 7 days before, and the last 30 days. The same phrase from one browser counts once in 30 minutes.";

export type ProductSearchWindow = {
  last7: number;
  prev7: number;
  last30: number;
};

export type ProductSearchPhrase = ProductSearchWindow & {
  phrase: string;
};

export type ProductSearchReport = {
  asOf: string;
  empty: boolean;
  searches: ProductSearchWindow;
  phrases: ProductSearchPhrase[];
  /** Market only. Searches limited to that market that came back empty. */
  unmatched?: ProductSearchPhrase[];
};

export function productSearchTitle(voice: "your" | "this", name?: string | null) {
  if (voice !== "this") return "What shoppers searched";
  const trimmed = name?.trim();
  if (!trimmed) return "What shoppers searched";
  return `What shoppers searched for ${trimmed}`;
}

export function productSearchLede(kind: "market" | "vendor", voice: "your" | "this" = "your") {
  const whose = voice === "this" ? "this" : "your";
  const scope =
    kind === "market"
      ? `Product searches limited to ${whose} market.`
      : `Product searches where something on ${whose} menu was on the first page.`;
  return `${scope} ${SEARCH_WINDOW}`;
}

export function productSearchEmptyCopy(iso = PRODUCT_SEARCH_STARTED_ON) {
  return `Tracking started ${listingAudienceStartedLabel(iso)}. Searches will fill in as shoppers look.`;
}

export function productSearchDraftCopy() {
  return "This listing is still a draft. New searches count once it’s published.";
}

export function productSearchUnavailableCopy() {
  return "Search numbers aren’t available right now.";
}

export const PRODUCT_SEARCH_UNLISTED =
  "Other phrases stay in the total. A phrase is listed after two browsers search it.";

export const PRODUCT_SEARCH_UNMATCHED = "Nothing matched";

export const UNMET_DEMAND_TITLE = "Unmet shopper demand";

export const UNMET_DEMAND_MATCHES = 8;

export function unmetDemandLede() {
  return "Searches at your market that found nothing, in the last 30 days. A phrase is listed after two browsers.";
}

export function unmetDemandCount(last30: number) {
  const count = formatAudienceCount(last30);
  return last30 === 1 ? `${count} unmatched search` : `${count} unmatched searches`;
}

/** Stored phrases are lowercase. The card reads as a sentence. */
export function unmetDemandLabel(phrase: string) {
  const trimmed = phrase.trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toLocaleUpperCase("en-CA") + trimmed.slice(1);
}

export function unmetDemandNoMatchCopy() {
  return "No nearby vendor lists this.";
}

export function unmetDemandNoneCopy() {
  return "No unmatched searches in the last 30 days.";
}

/** Highest last-30-day count first. Phrases with nothing in that window stay off the cards. */
export function unmetDemandPhrases(phrases: readonly ProductSearchPhrase[]) {
  return [...phrases]
    .filter((row) => row.last30 > 0 && row.phrase.trim())
    .sort((left, right) => {
      if (right.last30 !== left.last30) return right.last30 - left.last30;
      if (right.last7 !== left.last7) return right.last7 - left.last7;
      return left.phrase.localeCompare(right.phrase, "en");
    })
    .slice(0, PRODUCT_SEARCH_PHRASE_CAP);
}

export function visibleProductSearchPhrases(phrases: readonly ProductSearchPhrase[]) {
  return phrases.slice(0, PRODUCT_SEARCH_PHRASE_CAP);
}

export function productSearchHasUnlisted(searches: ProductSearchWindow, listed: readonly ProductSearchWindow[]) {
  const last7 = listed.reduce((sum, row) => sum + row.last7, 0);
  const last30 = listed.reduce((sum, row) => sum + row.last30, 0);
  return searches.last7 > last7 || searches.last30 > last30;
}

const STORED_PHRASE = /^[\s\S]{1,80}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** An email address or a phrase that is mostly a phone number. */
export function isPrivateSearchPhrase(phrase: string) {
  const trimmed = phrase.trim();
  if (/\S+@\S+\.\S+/.test(trimmed)) return true;
  const digits = trimmed.replace(/\D/g, "");
  const compact = trimmed.replace(/\s/g, "");
  return digits.length >= 10 && digits.length + 4 >= compact.length;
}

/** Lowercase phrase ready to store, or null when it should not be counted. */
export function storedSearchPhrase(raw: string) {
  const phrase = raw.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 80);
  if (!STORED_PHRASE.test(phrase) || isPrivateSearchPhrase(phrase)) return null;
  return phrase;
}

function countOf(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function windowOf(value: unknown): ProductSearchWindow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const last7 = countOf(row.last7);
  const prev7 = countOf(row.prev7);
  const last30 = countOf(row.last30);
  if (last7 == null || prev7 == null || last30 == null) return null;
  return { last7, prev7, last30 };
}

function phrasesOf(value: unknown): ProductSearchPhrase[] | null {
  if (!Array.isArray(value)) return null;
  const phrases: ProductSearchPhrase[] = [];
  for (const item of value.slice(0, PRODUCT_SEARCH_PHRASE_CAP)) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (typeof row.phrase !== "string" || !row.phrase.trim() || row.phrase.length > 80) return null;
    const window = windowOf(row);
    if (!window) return null;
    phrases.push({ phrase: row.phrase, ...window });
  }
  return phrases;
}

export function parseProductSearchReport(value: unknown): ProductSearchReport | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (typeof body.asOf !== "string" || !ISO_DATE.test(body.asOf)) return null;
  const searches = windowOf(body.searches);
  const phrases = phrasesOf(body.phrases);
  if (!searches || !phrases) return null;
  const report: ProductSearchReport = {
    asOf: body.asOf,
    empty: searches.last7 === 0 && searches.prev7 === 0 && searches.last30 === 0,
    searches,
    phrases,
  };
  if (body.unmatched !== undefined) {
    const unmatched = phrasesOf(body.unmatched);
    if (!unmatched) return null;
    report.unmatched = unmatched;
  }
  return report;
}
