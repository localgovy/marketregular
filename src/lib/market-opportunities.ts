import { externalHref } from "@/lib/format";
import { PRODUCT_CATEGORIES, PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";

const PRODUCT_CATEGORY_SET = new Set<string>(PRODUCT_CATEGORIES);
const MARKET_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type MarketOpportunity = {
  id: string;
  title: string;
  summary: string;
  categories: ProductCategory[];
  applyUrl: string | null;
  opensOn: string | null;
  closesOn: string | null;
  marketName: string;
  marketSlug: string;
};

export function opportunityCategoryLabel(category: ProductCategory) {
  return PRODUCT_CATEGORY_LABELS[category];
}

/** Calendar date as “15 March 2027”. Invalid dates are dropped. */
export function formatOpportunityDate(iso: string | null) {
  if (!iso) return null;
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export function opportunityStillOpen(closesOn: string | null, today: string) {
  return !closesOn || closesOn >= today;
}

function text(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function isoDate(value: unknown) {
  if (typeof value !== "string") return null;
  const day = value.trim().slice(0, 10);
  return formatOpportunityDate(day) ? day : null;
}

function httpsUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const href = externalHref(value);
  if (!href) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.protocol = "https:";
    if (url.href.length > 2000) return null;
    return url.href;
  } catch {
    return null;
  }
}

function categoriesOf(value: unknown) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<ProductCategory>();
  for (const entry of value) {
    if (typeof entry !== "string" || !PRODUCT_CATEGORY_SET.has(entry)) continue;
    seen.add(entry as ProductCategory);
  }
  return [...seen];
}

function marketOf(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const name = text(record.name, 300);
  const slug = text(record.slug, 80);
  if (!name || !slug || !MARKET_SLUG.test(slug)) return null;
  if (record.status !== "published") return null;
  return { name, slug };
}

function overlaps(categories: readonly string[], wanted: ReadonlySet<string>) {
  return categories.some((category) => wanted.has(category));
}

function compareClose(a: string | null, b: string | null) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -1 : 1;
}

/** Category matches first, then the soonest close date. A missing close date sorts last. */
export function sortMarketOpportunities(rows: readonly MarketOpportunity[], menuCategories: readonly string[]) {
  const wanted = new Set(menuCategories.filter((category) => PRODUCT_CATEGORY_SET.has(category)));
  return [...rows].sort((a, b) => {
    const rank = Number(overlaps(b.categories, wanted)) - Number(overlaps(a.categories, wanted));
    if (rank !== 0) return rank;
    const close = compareClose(a.closesOn, b.closesOn);
    if (close !== 0) return close;
    return a.title.localeCompare(b.title, "en");
  });
}

export function presentMarketOpportunities(rows: readonly unknown[], menuCategories: readonly string[], today: string) {
  const openings: MarketOpportunity[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (record.status !== "open") continue;
    const id = text(record.id, 36);
    const title = text(record.title, 120);
    const summary = text(record.summary, 800);
    const market = marketOf(record.markets);
    const closesOn = record.closes_on == null ? null : isoDate(record.closes_on);
    if (!id || !title || !summary || !market) continue;
    if (record.closes_on != null && !closesOn) continue;
    if (!opportunityStillOpen(closesOn, today)) continue;
    const opensOn = record.opens_on == null ? null : isoDate(record.opens_on);
    openings.push({
      id,
      title,
      summary,
      categories: categoriesOf(record.categories),
      applyUrl: httpsUrl(record.apply_url),
      opensOn,
      closesOn,
      marketName: market.name,
      marketSlug: market.slug,
    });
  }
  return sortMarketOpportunities(openings, menuCategories);
}
