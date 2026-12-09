import { externalHref, listingEmail, socialProfileHref } from "@/lib/format";

/** Shared totals for the owner screen and a later weekly email.
 *  The email is not sent from here. Call `listing_audience_report` for the same numbers. */

export const LISTING_AUDIENCE_STARTED_ON = "2026-12-08";

/** Repeat visits and clicks from one browser inside this window count once. */
export const LISTING_AUDIENCE_WINDOW_MS = 30 * 60 * 1000;

/** Random id for dedupe. Not an account, and not an IP address. */
export const LISTING_AUDIENCE_COOKIE = "mr_audience";

export const AUDIENCE_METRICS = [
  "page_view",
  "save",
  "website",
  "instagram",
  "directions",
  "apply",
  "phone",
  "email",
] as const;

export type AudienceMetric = (typeof AUDIENCE_METRICS)[number];

/** Events the public page can send. Saves are counted from the saves table. */
export const AUDIENCE_EVENTS = [
  "page_view",
  "website",
  "instagram",
  "directions",
  "apply",
  "phone",
  "email",
] as const;

export type AudienceEvent = (typeof AUDIENCE_EVENTS)[number];

export type ListingKind = "market" | "vendor";

export type AudienceWindow = {
  metric: AudienceMetric;
  last7: number;
  prev7: number;
  last30: number;
};

export type ListingAudienceReport = {
  asOf: string;
  empty: boolean;
  metrics: AudienceWindow[];
};

export const AUDIENCE_LABELS: Record<AudienceMetric, string> = {
  page_view: "Page views",
  save: "Saves",
  website: "Website",
  instagram: "Instagram",
  directions: "Directions",
  apply: "Apply",
  phone: "Phone",
  email: "Email",
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[4][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CRAWLER_TOKENS = [
  "googlebot",
  "adsbot-google",
  "mediapartners-google",
  "bingbot",
  "duckduckbot",
  "baiduspider",
  "yandexbot",
  "slurp",
  "facebookexternalhit",
  "facebot",
  "twitterbot",
  "linkedinbot",
  "telegrambot",
  "slackbot",
  "discordbot",
  "applebot",
  "petalbot",
  "ahrefsbot",
  "semrushbot",
  "mj12bot",
  "dotbot",
  "bytespider",
  "gptbot",
  "claudebot",
  "amazonbot",
  "ccbot",
  "wget/",
  "curl/",
  "python-requests",
  "go-http-client",
  "headlesschrome",
  "phantomjs",
];

/** Assistants whose name does not contain a separate word "bot". */
const ASSISTANT_TOKENS = ["chatgpt", "oai-searchbot", "perplexity", "claude", "anthropic", "grok"];

const BROWSER_ENGINE = /(?:chrome|crios|firefox|safari)\//i;

export function isAudienceEvent(value: unknown): value is AudienceEvent {
  return typeof value === "string" && (AUDIENCE_EVENTS as readonly string[]).includes(value);
}

export function isListingKind(value: unknown): value is ListingKind {
  return value === "market" || value === "vendor";
}

/** The record or report function is not installed yet. Retrying it only spends requests. */
export function isAudienceSchemaMiss(message: string) {
  return /could not find the function|schema cache/i.test(message);
}

/** Link-preview fetchers identify as WhatsApp alone. The in-app browser also names a browser engine. */
function isWhatsappPreview(userAgent: string) {
  return userAgent.toLowerCase().includes("whatsapp") && !BROWSER_ENGINE.test(userAgent);
}

export function isObviousCrawler(userAgent: string | null) {
  if (!userAgent) return false;
  if (isWhatsappPreview(userAgent)) return true;
  const ua = userAgent.toLowerCase();
  if (CRAWLER_TOKENS.some((token) => ua.includes(token))) return true;
  if (ASSISTANT_TOKENS.some((token) => ua.includes(token))) return true;
  return /\b(?:bot|crawler|spider)\b/i.test(userAgent);
}

export function isPrefetchRequest(headers: { get(name: string): string | null }) {
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""} ${headers.get("x-purpose") ?? ""}`;
  if (purpose.toLowerCase().includes("prefetch")) return true;
  if (headers.get("next-router-prefetch") === "1") return true;
  if (headers.get("x-middleware-prefetch") === "1") return true;
  return false;
}

/** Browsers send this on a same-origin fetch. Missing or cross-site requests are skipped. */
export function isListingAudienceFetch(site: string | null) {
  return site === "same-origin";
}

export function isAudienceVisitorId(value: string) {
  return VISITOR_ID.test(value);
}

export function parseAudienceRequest(value: unknown): {
  kind: ListingKind;
  slug: string;
  event: AudienceEvent;
} | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (!isListingKind(body.kind)) return null;
  if (typeof body.slug !== "string" || body.slug.length > 160 || !SLUG.test(body.slug)) return null;
  if (!isAudienceEvent(body.event)) return null;
  return { kind: body.kind, slug: body.slug, event: body.event };
}

export function audienceChange(last7: number, prev7: number): "up" | "down" | "same" {
  if (last7 > prev7) return "up";
  if (last7 < prev7) return "down";
  return "same";
}

export function formatAudienceCount(value: number) {
  return Math.round(value).toLocaleString("en-CA");
}

export function listingAudienceStartedLabel(iso = LISTING_AUDIENCE_STARTED_ON) {
  const match = ISO_DATE.exec(iso);
  if (!match) return "Dec 8";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export const LISTING_AUDIENCE_LEDE =
  "Last 7 days compared with the 7 days before, and the last 30 days. Saves are signed-in shoppers who still have it saved. A guest save counts from the day they sign in.";

export function listingAudienceTitle(voice: "your" | "this", name?: string | null) {
  if (voice !== "this") return "How your page is doing";
  const trimmed = name?.trim();
  if (!trimmed) return "How this page is doing";
  return `How ${trimmed} is doing`;
}

export function listingAudienceEmptyCopy(voice: "your" | "this" = "your", iso = LISTING_AUDIENCE_STARTED_ON) {
  const numbers = voice === "this" ? "Numbers" : "Your numbers";
  return `Tracking started ${listingAudienceStartedLabel(iso)}. ${numbers} will fill in as shoppers visit.`;
}

export function listingAudienceDraftCopy() {
  return "This listing is still a draft. New visits count once it’s published.";
}

export type AudienceChannel = Exclude<AudienceMetric, "page_view" | "save">;

export type AudienceChannels = Record<AudienceChannel, boolean>;

function dialablePhone(phone: string | null | undefined) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  if (!phone?.trim()) return false;
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
}

/** Controls the public page can actually record. A stored value that never becomes a link stays closed. */
export function listingAudienceChannels(input: {
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  instagram?: string | null;
  directions?: boolean;
  apply?: boolean;
}): AudienceChannels {
  return {
    website: externalHref(input.website) != null,
    instagram: socialProfileHref("instagram", input.instagram) != null,
    directions: input.directions === true,
    apply: input.apply === true,
    phone: dialablePhone(input.phone),
    email: listingEmail(input.email) != null,
  };
}

/** A failed write must not look like success. The browser otherwise remembers it for 30 minutes. */
export function audienceWriteStatus(failed: boolean): 204 | 503 {
  return failed ? 503 : 204;
}

/** The public market page can open maps from a street address or from coordinates. */
export function marketOpensDirections(input: {
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}) {
  if (input.address?.trim()) return true;
  return (
    typeof input.lat === "number" &&
    typeof input.lng === "number" &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng)
  );
}

/** A vendor page only opens maps from a market's street address. */
export function vendorMarketOpensDirections(address?: string | null) {
  return Boolean(address?.trim());
}

/**
 * Shoppers open maps on a vendor page only from a published market with a street.
 * A payload from before market_address still counts a published market.
 */
export function vendorRosterOpensDirections(
  stalls: readonly { market_published: boolean; market_address?: string | null }[],
) {
  return stalls.some((stall) => {
    if (!stall.market_published) return false;
    if (stall.market_address === undefined) return true;
    return vendorMarketOpensDirections(stall.market_address);
  });
}

/** Page views and saves always stay. A contact row stays when the page offers it, or when it already has a count. */
export function visibleAudienceMetrics(
  metrics: readonly AudienceWindow[],
  channels: AudienceChannels,
): AudienceWindow[] {
  return metrics.filter((row) => {
    if (row.metric === "page_view" || row.metric === "save") return true;
    if (row.last7 > 0 || row.prev7 > 0 || row.last30 > 0) return true;
    return channels[row.metric];
  });
}

function countOf(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export function parseListingAudienceReport(value: unknown): ListingAudienceReport | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (typeof body.asOf !== "string" || !ISO_DATE.test(body.asOf)) return null;
  if (!Array.isArray(body.metrics)) return null;
  const byMetric = new Map<AudienceMetric, AudienceWindow>();
  for (const item of body.metrics) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (typeof row.metric !== "string" || !(AUDIENCE_METRICS as readonly string[]).includes(row.metric)) {
      return null;
    }
    const last7 = countOf(row.last7);
    const prev7 = countOf(row.prev7);
    const last30 = countOf(row.last30);
    if (last7 == null || prev7 == null || last30 == null) return null;
    byMetric.set(row.metric as AudienceMetric, {
      metric: row.metric as AudienceMetric,
      last7,
      prev7,
      last30,
    });
  }
  const metrics = AUDIENCE_METRICS.map((metric) => byMetric.get(metric) ?? { metric, last7: 0, prev7: 0, last30: 0 });
  const empty = metrics.every((row) => row.last7 === 0 && row.prev7 === 0 && row.last30 === 0);
  return { asOf: body.asOf, empty, metrics };
}

/** First https apply link that is still open on `today`. Rows should already be soonest-deadline first. */
export function pickApplyHref(
  rows: readonly { apply_url?: unknown; closes_on?: unknown }[],
  today: string,
): string | null {
  if (!ISO_DATE.test(today)) return null;
  for (const row of rows) {
    const closes = row.closes_on;
    if (closes != null && closes !== "") {
      if (typeof closes !== "string" || !ISO_DATE.test(closes) || closes < today) continue;
    }
    if (typeof row.apply_url !== "string") continue;
    try {
      const url = new URL(row.apply_url.trim());
      if (url.protocol !== "https:" || url.username || url.password) continue;
      return url.href;
    } catch {
      continue;
    }
  }
  return null;
}
