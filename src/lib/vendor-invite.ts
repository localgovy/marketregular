import { PRODUCT_CATEGORIES, type ProductCategory } from "@/types/database";

export const INVITE_MESSAGE_MAX = 2000;
export const INVITE_NOTE_MAX = 500;
export const INVITE_PAGE = 40;

export const INVITE_FIT = {
  lookingFor: 1000,
  missingCategory: 400,
  thinBase: 200,
  thinStep: 20,
  sameCity: 200,
  weekday: 120,
  menu: 80,
  reachable: 40,
} as const;

const CATEGORY_SET = new Set<string>(PRODUCT_CATEGORIES);
const WORD = /^[a-z0-9][a-z0-9'-]*$/;

export type InviteSort = "fit" | "name" | "nearest";
export type InviteReach = "inbox" | "email" | "none";
export type InviteStatus = "pending" | "accepted" | "declined" | "withdrawn";

export type VendorInviteProduct = {
  name: string;
  priceCents: number | null;
};

export type VendorInviteHall = {
  name: string;
  slug: string;
  city: string;
  days: number[];
};

export type VendorSearchCard = {
  id: string;
  slug: string;
  name: string;
  about: string | null;
  logoUrl: string | null;
  categories: string[];
  products: VendorInviteProduct[];
  halls: VendorInviteHall[];
  sameCity: boolean;
  weekdayOverlap: boolean;
  hasMenu: boolean;
  distanceKm: number | null;
  reachable: InviteReach;
  invitesOpen: boolean;
  onRoster: boolean;
  inviteId: string | null;
  inviteStatus: InviteStatus | null;
  inviteNote: string | null;
};

export type MarketInvitePending = {
  id: string;
  vendorId: string;
  vendorName: string;
  message: string;
  days: number[];
  createdAt: string;
};

export type MarketInviteReply = {
  id: string;
  vendorId: string;
  vendorName: string;
  status: "accepted" | "declined";
  note: string | null;
  createdAt: string;
};

export type VendorInboxInvite = {
  id: string;
  marketId: string;
  marketName: string;
  marketSlug: string;
  marketCity: string;
  message: string;
  days: number[];
  status: InviteStatus;
  vendorNote: string | null;
  createdAt: string;
  hours: { weekday: number; opens_at: string; closes_at: string }[];
};

const STATUSES = new Set<InviteStatus>(["pending", "accepted", "declined", "withdrawn"]);
const REACHES = new Set<InviteReach>(["inbox", "email", "none"]);

export function inviteSearchWords(query: string) {
  const words: string[] = [];
  for (const part of query.trim().toLowerCase().split(/\s+/)) {
    const word = part.replace(/[%_\\]/g, "").replace(/[^a-z0-9'-]/g, "");
    if (word.length < 2 || word.length > 40 || !WORD.test(word)) continue;
    if (!words.includes(word)) words.push(word);
    if (words.length === 6) break;
  }
  return words;
}

export function inviteMessage(value: string) {
  const text = value.trim();
  if (text.length < 1 || text.length > INVITE_MESSAGE_MAX) return null;
  return text;
}

export function inviteNote(value: string) {
  const text = value.trim();
  if (!text) return "";
  if (text.length > INVITE_NOTE_MAX) return null;
  return text;
}

/** Days the market is actually open, de-duplicated. Null when the choice is empty or closed. */
export function inviteDays(days: number[], openDays: number[]) {
  const open = new Set(openDays);
  const unique = [...new Set(days)]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((left, right) => left - right);
  if (!unique.length || unique.some((day) => !open.has(day))) return null;
  return unique;
}

export function inviteCategories(values: string[]) {
  const picked: ProductCategory[] = [];
  for (const value of values) {
    const slug = value.trim().toLowerCase();
    if (!CATEGORY_SET.has(slug) || picked.includes(slug as ProductCategory)) continue;
    picked.push(slug as ProductCategory);
  }
  return picked;
}

export function inviteFitScore(
  row: Pick<VendorSearchCard, "categories" | "sameCity" | "weekdayOverlap" | "hasMenu" | "reachable">,
  lookingFor: string[],
  rosterCounts: Record<string, number>,
) {
  const wanted = new Set(lookingFor);
  let category = 0;
  for (const slug of row.categories) {
    if (wanted.has(slug)) {
      category = Math.max(category, INVITE_FIT.lookingFor);
      continue;
    }
    const count = rosterCounts[slug] ?? 0;
    const thin = count === 0 ? INVITE_FIT.missingCategory : Math.max(0, INVITE_FIT.thinBase - count * INVITE_FIT.thinStep);
    category = Math.max(category, thin);
  }
  return (
    category
    + (row.sameCity ? INVITE_FIT.sameCity : 0)
    + (row.weekdayOverlap ? INVITE_FIT.weekday : 0)
    + (row.hasMenu ? INVITE_FIT.menu : 0)
    + (row.reachable === "none" ? 0 : INVITE_FIT.reachable)
  );
}

export function rankVendorSearch(
  rows: VendorSearchCard[],
  sort: InviteSort,
  lookingFor: string[],
  rosterCounts: Record<string, number>,
) {
  const copy = rows.slice();
  if (sort === "name") {
    copy.sort((left, right) => left.name.localeCompare(right.name, "en") || left.id.localeCompare(right.id));
    return copy;
  }
  if (sort === "nearest") {
    copy.sort((left, right) => {
      if (left.distanceKm == null && right.distanceKm == null) {
        return left.name.localeCompare(right.name, "en") || left.id.localeCompare(right.id);
      }
      if (left.distanceKm == null) return 1;
      if (right.distanceKm == null) return -1;
      if (left.distanceKm !== right.distanceKm) return left.distanceKm - right.distanceKm;
      return left.name.localeCompare(right.name, "en") || left.id.localeCompare(right.id);
    });
    return copy;
  }
  copy.sort((left, right) => {
    const score = inviteFitScore(right, lookingFor, rosterCounts) - inviteFitScore(left, lookingFor, rosterCounts);
    if (score !== 0) return score;
    if (left.distanceKm == null && right.distanceKm != null) return 1;
    if (left.distanceKm != null && right.distanceKm == null) return -1;
    if (left.distanceKm != null && right.distanceKm != null && left.distanceKm !== right.distanceKm) {
      return left.distanceKm - right.distanceKm;
    }
    return left.name.localeCompare(right.name, "en") || left.id.localeCompare(right.id);
  });
  return copy;
}

function textOrNull(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text || null;
}

function dayList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((day) => Number(day))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function cardFrom(raw: unknown): VendorSearchCard | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = textOrNull(row.id);
  const slug = textOrNull(row.slug);
  const name = textOrNull(row.name);
  const reachable = textOrNull(row.reachable);
  if (!id || !slug || !name || !reachable || !REACHES.has(reachable as InviteReach)) return null;
  const status = textOrNull(row.invite_status);
  const products = Array.isArray(row.products)
    ? row.products.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const product = item as Record<string, unknown>;
        const productName = textOrNull(product.name);
        if (!productName) return [];
        const cents = product.price_cents == null ? null : Number(product.price_cents);
        return [{ name: productName, priceCents: cents != null && Number.isFinite(cents) ? cents : null }];
      })
    : [];
  const halls = Array.isArray(row.halls)
    ? row.halls.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const hall = item as Record<string, unknown>;
        const hallName = textOrNull(hall.name);
        const hallSlug = textOrNull(hall.slug);
        if (!hallName || !hallSlug) return [];
        return [{
          name: hallName,
          slug: hallSlug,
          city: textOrNull(hall.city) ?? "",
          days: dayList(hall.days),
        }];
      })
    : [];
  const distance = row.distance_km == null ? null : Number(row.distance_km);
  return {
    id,
    slug,
    name,
    about: textOrNull(row.about),
    logoUrl: textOrNull(row.logo_url),
    categories: inviteCategories(Array.isArray(row.categories) ? row.categories.map(String) : []),
    products,
    halls,
    sameCity: row.same_city === true,
    weekdayOverlap: row.weekday_overlap === true,
    hasMenu: row.has_menu === true,
    distanceKm: distance != null && Number.isFinite(distance) ? distance : null,
    reachable: reachable as InviteReach,
    invitesOpen: row.invites_open !== false,
    onRoster: row.on_roster === true,
    inviteId: textOrNull(row.invite_id),
    inviteStatus: status && STATUSES.has(status as InviteStatus) ? (status as InviteStatus) : null,
    inviteNote: textOrNull(row.invite_note),
  };
}

/** Keeps the market-safe fields. Email, phone, and owner ids are dropped. */
export function presentVendorSearch(payload: unknown) {
  const row = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const lookingFor = inviteCategories(Array.isArray(row.looking_for) ? row.looking_for.map(String) : []);
  const rosterCounts: Record<string, number> = {};
  if (row.roster_counts && typeof row.roster_counts === "object" && !Array.isArray(row.roster_counts)) {
    for (const [key, value] of Object.entries(row.roster_counts as Record<string, unknown>)) {
      if (!CATEGORY_SET.has(key)) continue;
      const count = Number(value);
      if (Number.isFinite(count) && count >= 0) rosterCounts[key] = count;
    }
  }
  const vendors = Array.isArray(row.vendors)
    ? row.vendors.flatMap((item) => {
        const card = cardFrom(item);
        return card ? [card] : [];
      })
    : [];
  return { lookingFor, rosterCounts, vendors };
}

export function presentMarketInviteDesk(payload: unknown) {
  const row = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const pending = Array.isArray(row.pending)
    ? row.pending.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const invite = item as Record<string, unknown>;
        const id = textOrNull(invite.id);
        const vendorId = textOrNull(invite.vendor_id);
        const vendorName = textOrNull(invite.vendor_name);
        const message = textOrNull(invite.message);
        if (!id || !vendorId || !vendorName || !message) return [];
        return [{
          id,
          vendorId,
          vendorName,
          message,
          days: dayList(invite.days),
          createdAt: textOrNull(invite.created_at) ?? "",
        } satisfies MarketInvitePending];
      })
    : [];
  const replies = Array.isArray(row.replies)
    ? row.replies.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const reply = item as Record<string, unknown>;
        const id = textOrNull(reply.id);
        const vendorId = textOrNull(reply.vendor_id);
        const vendorName = textOrNull(reply.vendor_name);
        const status = textOrNull(reply.status);
        if (!id || !vendorId || !vendorName || (status !== "accepted" && status !== "declined")) return [];
        return [{
          id,
          vendorId,
          vendorName,
          status,
          note: textOrNull(reply.vendor_note),
          createdAt: textOrNull(reply.created_at) ?? "",
        } satisfies MarketInviteReply];
      })
    : [];
  return {
    categories: inviteCategories(Array.isArray(row.categories) ? row.categories.map(String) : []),
    messageTemplate: typeof row.message_template === "string" ? row.message_template : "",
    pending,
    replies,
  };
}

export function presentVendorInbox(payload: unknown) {
  const row = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const invites = Array.isArray(row.invites)
    ? row.invites.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const invite = item as Record<string, unknown>;
        const id = textOrNull(invite.id);
        const marketId = textOrNull(invite.market_id);
        const marketName = textOrNull(invite.market_name);
        const marketSlug = textOrNull(invite.market_slug);
        const message = textOrNull(invite.message);
        const status = textOrNull(invite.status);
        if (!id || !marketId || !marketName || !marketSlug || !message || !status || !STATUSES.has(status as InviteStatus)) {
          return [];
        }
        const hours = Array.isArray(invite.hours)
          ? invite.hours.flatMap((hour) => {
              if (!hour || typeof hour !== "object") return [];
              const session = hour as Record<string, unknown>;
              const weekday = Number(session.weekday);
              const opens = textOrNull(session.opens_at);
              const closes = textOrNull(session.closes_at);
              if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !opens || !closes) return [];
              return [{ weekday, opens_at: opens, closes_at: closes }];
            })
          : [];
        return [{
          id,
          marketId,
          marketName,
          marketSlug,
          marketCity: textOrNull(invite.market_city) ?? "",
          message,
          days: dayList(invite.days),
          status: status as InviteStatus,
          vendorNote: textOrNull(invite.vendor_note),
          createdAt: textOrNull(invite.created_at) ?? "",
          hours,
        } satisfies VendorInboxInvite];
      })
    : [];
  return {
    invitesOpen: row.invites_open !== false,
    invites,
  };
}
