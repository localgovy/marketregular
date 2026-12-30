import { MAX_QUANTITY, serviceFeeCents } from "@/lib/selling";
import type { LiveOffer } from "@/lib/offer-types";

export const CART_STORAGE_KEY = "mr-cart-v2";
export const CART_MAX_LINES = 40;
export const CART_MAX_GROUPS = 12;

export type CartLine = {
  itemId: string;
  vendorSlug: string;
  vendorName: string;
  marketSlug: string;
  marketName: string;
  date: string;
  kind: "pickup" | "preorder";
  quantity: number;
  name: string;
  priceCents: number | null;
  reserve: boolean;
  startsAt: string;
  endsAt: string;
  orderBy: string;
  needsNewDate?: boolean;
  unavailable?: boolean;
  newPriceCents?: number | null;
};

export type CartState = {
  revision: number;
  lines: CartLine[];
};

export type CartAddResult = "added" | "invalid" | "max_quantity" | "too_many_items" | "too_many_vendors";

export type CartConflict = {
  menuItemId: string;
  name: string;
  reason: "gone" | "price" | "date" | "phone" | "paused";
  priceCents: number | null;
  dates: Array<{ date: string; kind: "pickup" | "preorder"; startsAt: string; endsAt: string; marketSlug: string; marketName: string; orderBy: string; key: string }>;
  marketSlug: string;
  date: string;
  kind: "pickup" | "preorder";
};

export type CartGroup = {
  key: string;
  vendorSlug: string;
  vendorName: string;
  marketSlug: string;
  marketName: string;
  date: string;
  kind: "pickup" | "preorder";
  lines: CartLine[];
  subtotalCents: number;
  serviceFeeCents: number;
  reserveOnly: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyCart(): CartState {
  return { revision: 0, lines: [] };
}

export function lineKey(line: Pick<CartLine, "itemId" | "vendorSlug" | "marketSlug" | "date" | "kind">) {
  return `${line.itemId}|${line.vendorSlug}|${line.marketSlug}|${line.date}|${line.kind}`;
}

export function groupKey(line: Pick<CartLine, "vendorSlug" | "marketSlug" | "date" | "kind">) {
  return `${line.vendorSlug}|${line.marketSlug}|${line.date}|${line.kind}`;
}

function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function asLine(value: unknown): CartLine | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const itemId = typeof row.itemId === "string" ? row.itemId : "";
  const vendorSlug = typeof row.vendorSlug === "string" ? row.vendorSlug : "";
  const marketSlug = typeof row.marketSlug === "string" ? row.marketSlug : "";
  const date = typeof row.date === "string" ? row.date : "";
  const quantity = typeof row.quantity === "number" ? row.quantity : Number(row.quantity);
  if (!UUID.test(itemId) || !SLUG.test(vendorSlug) || !SLUG.test(marketSlug) || !DATE.test(date)) return null;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null;
  const kind = row.kind === "preorder" ? "preorder" : row.kind === "pickup" ? "pickup" : null;
  if (!kind) return null;
  const price = row.priceCents == null ? null : Number(row.priceCents);
  return {
    itemId,
    vendorSlug,
    vendorName: cleanText(row.vendorName, 160) || vendorSlug,
    marketSlug,
    marketName: cleanText(row.marketName, 160) || marketSlug,
    date,
    kind,
    quantity,
    name: cleanText(row.name, 160) || "Item",
    priceCents: price != null && Number.isInteger(price) && price >= 0 ? price : null,
    reserve: row.reserve === true,
    startsAt: cleanText(row.startsAt, 40),
    endsAt: cleanText(row.endsAt, 40),
    orderBy: cleanText(row.orderBy, 40),
    needsNewDate: row.needsNewDate === true,
    unavailable: row.unavailable === true,
    newPriceCents:
      row.newPriceCents == null
        ? null
        : Number.isInteger(Number(row.newPriceCents))
          ? Number(row.newPriceCents)
          : null,
  };
}

export function parseCart(raw: unknown): CartState {
  if (!raw || typeof raw !== "object") return emptyCart();
  const body = raw as { revision?: unknown; lines?: unknown };
  const revision = typeof body.revision === "number" && Number.isInteger(body.revision) && body.revision >= 0
    ? body.revision
    : 0;
  if (!Array.isArray(body.lines)) return { revision, lines: [] };
  const lines: CartLine[] = [];
  const seen = new Set<string>();
  for (const item of body.lines) {
    const line = asLine(item);
    if (!line) continue;
    const key = lineKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
    if (lines.length >= CART_MAX_LINES) break;
  }
  return { revision, lines };
}

export function readCartJson(text: string | null): CartState {
  if (!text) return emptyCart();
  try {
    return parseCart(JSON.parse(text));
  } catch {
    return emptyCart();
  }
}

function bump(state: CartState, lines: CartLine[]): CartState {
  return { revision: state.revision + 1, lines };
}

export function addCartLine(state: CartState, incoming: CartLine): { state: CartState; result: CartAddResult } {
  const line = asLine(incoming);
  if (!line) return { state, result: "invalid" };
  const key = lineKey(line);
  const existing = state.lines.find((item) => lineKey(item) === key);
  if (existing) {
    if (existing.quantity >= MAX_QUANTITY) return { state, result: "max_quantity" };
    const quantity = Math.min(MAX_QUANTITY, existing.quantity + line.quantity);
    return {
      state: bump(
        state,
        state.lines.map((item) => (lineKey(item) === key ? { ...item, ...line, quantity } : item)),
      ),
      result: quantity === existing.quantity + line.quantity ? "added" : "max_quantity",
    };
  }
  if (state.lines.length >= CART_MAX_LINES) return { state, result: "too_many_items" };
  const groups = new Set(state.lines.map(groupKey));
  if (!groups.has(groupKey(line)) && groups.size >= CART_MAX_GROUPS) return { state, result: "too_many_vendors" };
  return { state: bump(state, [...state.lines, line]), result: "added" };
}

export function setCartQuantity(state: CartState, key: string, quantity: number): CartState {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return state;
  if (!state.lines.some((line) => lineKey(line) === key)) return state;
  return bump(
    state,
    state.lines.map((line) => (lineKey(line) === key ? { ...line, quantity } : line)),
  );
}

export function removeCartLine(state: CartState, key: string): { state: CartState; removed: CartLine | null } {
  const removed = state.lines.find((line) => lineKey(line) === key) ?? null;
  if (!removed) return { state, removed: null };
  return { state: bump(state, state.lines.filter((line) => lineKey(line) !== key)), removed };
}

export function restoreCartLine(state: CartState, line: CartLine): CartState {
  return addCartLine(state, line).state;
}

export function replaceCartLine(
  state: CartState,
  key: string,
  next: CartLine,
): { state: CartState; result: CartAddResult | "limit" } {
  const line = asLine(next);
  if (!line) return { state, result: "invalid" };
  const nextKey = lineKey(line);
  const target = state.lines.find((item) => lineKey(item) === nextKey);
  if (target && nextKey !== key && target.quantity + line.quantity > MAX_QUANTITY) {
    return { state, result: "limit" };
  }
  const without = removeCartLine(state, key).state;
  const added = addCartLine(without, line);
  if (added.result !== "added") return { state, result: added.result === "max_quantity" ? "limit" : added.result };
  return added;
}

export function cartCount(state: CartState) {
  return state.lines.reduce((sum, line) => sum + line.quantity, 0);
}

export function groupCart(state: CartState): CartGroup[] {
  const groups = new Map<string, CartGroup>();
  for (const line of state.lines) {
    const key = groupKey(line);
    const current = groups.get(key);
    if (current) {
      current.lines.push(line);
      continue;
    }
    groups.set(key, {
      key,
      vendorSlug: line.vendorSlug,
      vendorName: line.vendorName,
      marketSlug: line.marketSlug,
      marketName: line.marketName,
      date: line.date,
      kind: line.kind,
      lines: [line],
      subtotalCents: 0,
      serviceFeeCents: 0,
      reserveOnly: true,
    });
  }
  return [...groups.values()].map((group) => {
    const paid = group.lines.filter((line) => !line.reserve);
    const subtotalCents = paid.reduce((sum, line) => sum + (line.priceCents ?? 0) * line.quantity, 0);
    return {
      ...group,
      subtotalCents,
      serviceFeeCents: paid.length ? serviceFeeCents(subtotalCents) : 0,
      reserveOnly: paid.length === 0,
    };
  });
}

export function cartTotals(state: CartState) {
  const groups = groupCart(state);
  return {
    groups,
    subtotalCents: groups.reduce((sum, group) => sum + group.subtotalCents, 0),
    serviceFeeCents: groups.reduce((sum, group) => sum + group.serviceFeeCents, 0),
    count: cartCount(state),
  };
}

export function newerCart(local: CartState, incoming: CartState) {
  return incoming.revision > local.revision ? incoming : local;
}

export function applyQuotedPrices(
  state: CartState,
  quotes: Array<{ itemId: string; priceCents: number | null; available: boolean }>,
) {
  return mergeLiveOffers(
    state,
    new Map(quotes.map((quote) => [quote.itemId, quote.available
      ? {
          itemId: quote.itemId,
          name: "",
          vendorSlug: "",
          vendorName: "",
          imageUrl: null,
          priceCents: quote.priceCents,
          reserve: quote.priceCents == null,
          cart: true,
          phoneListed: true,
          options: [],
        }
      : null])),
  );
}

export function mergeLiveOffers(state: CartState, offers: Map<string, LiveOffer | null>) {
  const lines = state.lines.map((line) => {
    if (!offers.has(line.itemId)) return line;
    const offer = offers.get(line.itemId);
    if (!offer) return { ...line, unavailable: true, needsNewDate: false };
    const option = offer.options.find((row) => row.marketSlug === line.marketSlug && row.date === line.date && row.kind === line.kind);
    const nextPrice = offer.reserve ? null : offer.priceCents;
    const keptPrice = offer.reserve ? null : line.priceCents;
    const newPriceCents = !offer.reserve && keptPrice != null && nextPrice != null && nextPrice !== keptPrice
      ? nextPrice
      : null;
    return {
      ...line,
      name: offer.name || line.name,
      vendorName: offer.vendorName || line.vendorName,
      priceCents: keptPrice,
      reserve: offer.reserve,
      startsAt: option?.startsAt ?? line.startsAt,
      endsAt: option?.endsAt ?? line.endsAt,
      orderBy: option?.orderBy ?? line.orderBy,
      unavailable: false,
      needsNewDate: !option,
      newPriceCents,
    };
  });
  if (JSON.stringify(lines) === JSON.stringify(state.lines)) return state;
  return bump(state, lines);
}

export function acceptNewPrice(state: CartState, key: string): CartState {
  const line = state.lines.find((item) => lineKey(item) === key);
  if (!line || line.newPriceCents == null) return state;
  return bump(
    state,
    state.lines.map((item) => (lineKey(item) === key ? { ...item, priceCents: item.newPriceCents ?? item.priceCents, newPriceCents: null } : item)),
  );
}

export function removeOrderedLines(state: CartState, lines: Array<Pick<CartLine, "itemId" | "vendorSlug" | "marketSlug" | "date" | "kind">>) {
  const gone = new Set(lines.map(lineKey));
  return bump(state, state.lines.filter((line) => !gone.has(lineKey(line))));
}

export function attemptFor(previous: { id: string; payload: string } | null, payloadJson: string) {
  if (previous && previous.payload === payloadJson) return previous;
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `attempt-${Date.now()}`;
  return { id, payload: payloadJson };
}

export function readStoredCart(storage: Pick<Storage, "getItem"> | null) {
  if (!storage) return emptyCart();
  try {
    return readCartJson(storage.getItem(CART_STORAGE_KEY));
  } catch {
    return emptyCart();
  }
}

export function writeStoredCart(storage: Pick<Storage, "setItem"> | null, state: CartState) {
  if (!storage) return;
  try {
    storage.setItem(CART_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode keeps the in-memory cart.
  }
}
