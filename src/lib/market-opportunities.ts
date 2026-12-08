import { externalHref, formatPhone, listingEmail } from "@/lib/format";
import { PRODUCT_CATEGORIES, PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";

const PRODUCT_CATEGORY_SET = new Set<string>(PRODUCT_CATEGORIES);
const MARKET_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PHONE = /^[0-9+().\s.-]+(?:\s*(?:ext\.?|x)\s*\d+)?$/i;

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

export const FEE_UNITS = ["daily", "weekly", "per-event", "seasonal", "per-table"] as const;
export type FeeUnit = (typeof FEE_UNITS)[number];

/** Labels for filters. The published fee text is shown as stored. */
export const FEE_UNIT_LABELS: Record<FeeUnit, string> = {
  daily: "Daily",
  weekly: "Weekly",
  "per-event": "Per event",
  seasonal: "Seasonal",
  "per-table": "Per booth",
};

export const REQUIREMENT_FLAGS = ["insurance", "juried", "producer-only", "food-permit"] as const;
export type RequirementFlag = (typeof REQUIREMENT_FLAGS)[number];

export const REQUIREMENT_LABELS: Record<RequirementFlag, string> = {
  insurance: "Insurance",
  juried: "Juried",
  "producer-only": "Producer only",
  "food-permit": "Food permit",
};

export const FEE_CAPS = [
  { cents: 10_000, label: "Up to $100" },
  { cents: 25_000, label: "Up to $250" },
  { cents: 50_000, label: "Up to $500" },
  { cents: 100_000, label: "Up to $1,000" },
] as const;

const FEE_UNIT_SET = new Set<string>(FEE_UNITS);
const REQUIREMENT_SET = new Set<string>(REQUIREMENT_FLAGS);

export type DeadlineBasis = "organizer" | "estimate";
export type OpportunitySort = "match" | "deadline" | "deadline-desc" | "fee" | "fee-desc";
export type OpportunityList = "all" | "open" | "soon";
export type DeadlineFilter = "any" | "organizer" | "estimate";

export type OpportunityQuery = {
  list: OpportunityList;
  sort: OpportunitySort;
  feeUnit: FeeUnit | "any";
  maxFeeCents: number | null;
  deadline: DeadlineFilter;
  requirement: RequirementFlag | "any";
};

export const OPEN_OPPORTUNITY_QUERY: OpportunityQuery = {
  list: "all",
  sort: "match",
  feeUnit: "any",
  maxFeeCents: null,
  deadline: "any",
  requirement: "any",
};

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
  feeLabel: string | null;
  feeAmountCents: number | null;
  feeUnit: FeeUnit | null;
  organizerEmail: string | null;
  organizerPhone: string | null;
  requirements: string | null;
  requirementFlags: RequirementFlag[];
  deadlineBasis: DeadlineBasis | null;
  opensMonth: string | null;
  eventStartsOn: string | null;
  eventEndsOn: string | null;
  eventVenue: string | null;
};

export function opportunityCategoryLabel(category: ProductCategory) {
  return PRODUCT_CATEGORY_LABELS[category];
}

/** Calendar date as “15 March 2027”. Invalid dates are dropped. */
export function formatOpportunityDate(iso: string | null) {
  const parts = dateParts(iso);
  if (!parts) return null;
  return `${parts.day} ${MONTHS[parts.month - 1]} ${parts.year}`;
}

/** Month the organizer published, as “January 2027”. */
export function formatOpportunityMonth(iso: string | null) {
  const parts = dateParts(iso);
  if (!parts) return null;
  return `${MONTHS[parts.month - 1]} ${parts.year}`;
}

export function opportunityStillOpen(closesOn: string | null, today: string) {
  return !closesOn || closesOn >= today;
}

/** A month was published and no exact open day was. This is not an open call. */
export function opportunityIsOpeningSoon(row: Pick<MarketOpportunity, "opensOn" | "opensMonth">) {
  return row.opensOn == null && row.opensMonth != null;
}

export function opportunityEventWhen(row: Pick<MarketOpportunity, "eventStartsOn" | "eventEndsOn">) {
  const start = formatOpportunityDate(row.eventStartsOn);
  const end = formatOpportunityDate(row.eventEndsOn);
  if (start && end && row.eventStartsOn && row.eventEndsOn && row.eventEndsOn < row.eventStartsOn) return start;
  if (start && end && end !== start) return `${start}–${end}`;
  return start ?? end;
}

/** “Market on 15 March 2027 at the hall”, or the part that was published. */
export function formatOpportunityEvent(
  row: Pick<MarketOpportunity, "eventStartsOn" | "eventEndsOn" | "eventVenue">,
) {
  const when = opportunityEventWhen(row);
  const place = row.eventVenue?.trim() || null;
  if (when && place) return `Market on ${when} at ${place}`;
  if (when) return `Market on ${when}`;
  if (place) return `Market at ${place}`;
  return null;
}

export function organizerPhoneHref(phone: string) {
  const trimmed = phone.trim();
  const ext = trimmed.match(/(?:ext\.?|x)\s*(\d+)\s*$/i);
  const main = ext?.index == null ? trimmed : trimmed.slice(0, ext.index);
  let digits = main.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = `+${digits.slice(1).replace(/\D/g, "")}`;
  else digits = digits.replace(/\D/g, "");
  if (digits.replace(/\D/g, "").length < 7) return null;
  return ext ? `tel:${digits};ext=${ext[1]}` : `tel:${digits}`;
}

export function formatOrganizerPhone(phone: string) {
  const trimmed = phone.trim();
  const ext = trimmed.match(/(?:ext\.?|x)\s*(\d+)\s*$/i);
  const main = (ext?.index == null ? trimmed : trimmed.slice(0, ext.index)).trim();
  const formatted = formatPhone(main);
  if (!ext) return formatted;
  return `${formatted} ext. ${ext[1]}`;
}

function text(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function dateParts(iso: string | null) {
  if (!iso) return null;
  const match = ISO_DATE.exec(iso.trim().slice(0, 10));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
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

function flagsOf(value: unknown) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<RequirementFlag>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const flag = entry.trim().toLowerCase();
    if (!REQUIREMENT_SET.has(flag)) continue;
    seen.add(flag as RequirementFlag);
  }
  return REQUIREMENT_FLAGS.filter((flag) => seen.has(flag));
}

function centsOf(value: unknown) {
  const amount = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null;
  if (amount == null || !Number.isSafeInteger(amount) || amount < 0 || amount > 10_000_000) return null;
  return amount;
}

function feeOf(record: Record<string, unknown>) {
  const feeLabel = text(record.fee_label, 400);
  const unit = text(record.fee_unit, 40)?.toLowerCase() ?? null;
  const feeUnit = unit && FEE_UNIT_SET.has(unit) ? (unit as FeeUnit) : null;
  const amount = centsOf(record.fee_amount_cents);
  if (!feeLabel) return { feeLabel: null, feeUnit: null, feeAmountCents: null };
  if (!feeUnit) return { feeLabel, feeUnit: null, feeAmountCents: null };
  return { feeLabel, feeUnit, feeAmountCents: amount };
}

function phoneOf(value: unknown) {
  const phone = text(value, 40);
  if (!phone || !/\d/.test(phone) || !PHONE.test(phone)) return null;
  return phone;
}

function emailOf(value: unknown) {
  if (typeof value !== "string") return null;
  const email = listingEmail(value);
  return email ? email.toLowerCase() : null;
}

function basisOf(value: unknown, closesOn: string | null): DeadlineBasis | null {
  if (!closesOn || typeof value !== "string") return null;
  const basis = value.trim().toLowerCase();
  if (basis === "organizer" || basis === "estimate") return basis;
  return null;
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

function compareTitle(a: MarketOpportunity, b: MarketOpportunity) {
  return a.title.localeCompare(b.title, "en");
}

function compareFee(a: MarketOpportunity, b: MarketOpportunity, direction: 1 | -1) {
  const av = a.feeAmountCents;
  const bv = b.feeAmountCents;
  if (av == null && bv == null) return compareTitle(a, b);
  if (av == null) return 1;
  if (bv == null) return -1;
  if (av !== bv) return (av - bv) * direction;
  return compareTitle(a, b);
}

function compareDeadline(a: MarketOpportunity, b: MarketOpportunity, direction: 1 | -1) {
  const av = a.closesOn;
  const bv = b.closesOn;
  if (!av && !bv) return compareTitle(a, b);
  if (!av) return 1;
  if (!bv) return -1;
  if (av !== bv) return (av < bv ? -1 : 1) * direction;
  return compareTitle(a, b);
}

/** Category matches first, then the soonest close date. A missing close date sorts last. */
export function sortMarketOpportunities(rows: readonly MarketOpportunity[], menuCategories: readonly string[]) {
  const wanted = new Set(menuCategories.filter((category) => PRODUCT_CATEGORY_SET.has(category)));
  return [...rows].sort((a, b) => {
    const rank = Number(overlaps(b.categories, wanted)) - Number(overlaps(a.categories, wanted));
    if (rank !== 0) return rank;
    const close = compareClose(a.closesOn, b.closesOn);
    if (close !== 0) return close;
    return compareTitle(a, b);
  });
}

function orderRows(rows: readonly MarketOpportunity[], sort: OpportunitySort) {
  if (sort === "match") return [...rows];
  const copy = [...rows];
  if (sort === "fee") copy.sort((a, b) => compareFee(a, b, 1));
  else if (sort === "fee-desc") copy.sort((a, b) => compareFee(a, b, -1));
  else if (sort === "deadline") copy.sort((a, b) => compareDeadline(a, b, 1));
  else copy.sort((a, b) => compareDeadline(a, b, -1));
  return copy;
}

function matchesQuery(row: MarketOpportunity, query: OpportunityQuery) {
  if (query.feeUnit !== "any" && row.feeUnit !== query.feeUnit) return false;
  if (query.maxFeeCents != null && (row.feeAmountCents == null || row.feeAmountCents > query.maxFeeCents)) return false;
  if (query.deadline !== "any" && row.deadlineBasis !== query.deadline) return false;
  if (query.requirement !== "any" && !row.requirementFlags.includes(query.requirement)) return false;
  return true;
}

/** Open calls and opening-soon rows, after the vendor’s filters. Match keeps the incoming order. */
export function selectMarketOpportunities(rows: readonly MarketOpportunity[], query: OpportunityQuery) {
  const matched = rows.filter((row) => matchesQuery(row, query));
  const open: MarketOpportunity[] = [];
  const soon: MarketOpportunity[] = [];
  for (const row of matched) {
    if (opportunityIsOpeningSoon(row)) soon.push(row);
    else open.push(row);
  }
  return {
    open: query.list === "soon" ? [] : orderRows(open, query.sort),
    soon: query.list === "open" ? [] : orderRows(soon, query.sort),
  };
}

/** PostgREST has not picked up the detail columns yet. The plain select still works. */
export function opportunityDetailsUnavailable(message: string) {
  return /fee_label|fee_amount_cents|fee_unit|organizer_email|organizer_phone|requirements|requirement_flags|deadline_basis|opens_month|event_starts_on|event_ends_on|event_venue/i.test(message)
    && /does not exist|schema cache/i.test(message);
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
    const parsedMonth = record.opens_month == null ? null : isoDate(record.opens_month);
    const opensMonth =
      parsedMonth && formatOpportunityMonth(parsedMonth) && parsedMonth.slice(0, 7) >= today.slice(0, 7)
        ? parsedMonth
        : null;
    const fee = feeOf(record);
    const eventStartsOn = record.event_starts_on == null ? null : isoDate(record.event_starts_on);
    const eventEndsOn = record.event_ends_on == null ? null : isoDate(record.event_ends_on);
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
      ...fee,
      organizerEmail: emailOf(record.organizer_email),
      organizerPhone: phoneOf(record.organizer_phone),
      requirements: text(record.requirements, 800),
      requirementFlags: flagsOf(record.requirement_flags),
      deadlineBasis: basisOf(record.deadline_basis, closesOn),
      opensMonth,
      eventStartsOn,
      eventEndsOn: eventStartsOn && eventEndsOn && eventEndsOn < eventStartsOn ? null : eventEndsOn,
      eventVenue: text(record.event_venue, 200),
    });
  }
  return sortMarketOpportunities(openings, menuCategories);
}
