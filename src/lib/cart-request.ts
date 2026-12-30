import { createHash } from "node:crypto";
import { MAX_NOTE, MAX_PICKUP_NAME, MAX_QUANTITY } from "@/lib/selling";
import { isUuid } from "@/lib/vendor-portal";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type CartCheckoutLine = {
  menuItemId: string;
  quantity: number;
  priceCents: number | null;
};

export type CartCheckoutGroup = {
  vendorSlug: string;
  marketSlug: string;
  date: string;
  kind: "pickup" | "preorder";
  note: string | null;
  lines: CartCheckoutLine[];
};

export type CartCheckoutRequest = {
  attemptId: string;
  pickupName: string;
  email: string;
  groups: CartCheckoutGroup[];
};

export function cartRequestHash(request: CartCheckoutRequest) {
  return createHash("sha256").update(JSON.stringify({
    pickupName: request.pickupName,
    email: request.email,
    groups: request.groups,
  })).digest("hex");
}

export function readCartCheckout(value: unknown): CartCheckoutRequest | { error: string } {
  if (!value || typeof value !== "object") return { error: "That cart is missing." };
  const body = value as Record<string, unknown>;
  const attemptId = typeof body.attemptId === "string" ? body.attemptId : "";
  const pickupName = typeof body.pickupName === "string" ? body.pickupName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isUuid(attemptId)) return { error: "Refresh checkout and try again." };
  if (!pickupName || pickupName.length > MAX_PICKUP_NAME) return { error: "Add the name for pickup." };
  if (!EMAIL.test(email) || email.length > 254) return { error: "Add an email for the receipt." };
  if (!Array.isArray(body.groups) || body.groups.length < 1 || body.groups.length > 12) {
    return { error: "Add something to the cart first." };
  }
  const groups: CartCheckoutGroup[] = [];
  let lines = 0;
  for (const raw of body.groups) {
    if (!raw || typeof raw !== "object") return { error: "That cart is missing a vendor." };
    const group = raw as Record<string, unknown>;
    const vendorSlug = typeof group.vendorSlug === "string" ? group.vendorSlug : "";
    const marketSlug = typeof group.marketSlug === "string" ? group.marketSlug : "";
    const date = typeof group.date === "string" ? group.date : "";
    const kind = group.kind === "preorder" ? "preorder" : group.kind === "pickup" ? "pickup" : null;
    if (!SLUG.test(vendorSlug) || !SLUG.test(marketSlug) || !DATE.test(date) || !kind) {
      return { error: "Pick a market and a pickup date for each vendor." };
    }
    if (!Array.isArray(group.lines) || group.lines.length < 1) return { error: "That vendor has nothing to buy." };
    const note = typeof group.note === "string" ? group.note.trim().slice(0, MAX_NOTE) : "";
    const parsed: CartCheckoutLine[] = [];
    const seen = new Set<string>();
    for (const item of group.lines) {
      if (!item || typeof item !== "object") return { error: "That item is missing." };
      const line = item as Record<string, unknown>;
      const menuItemId = typeof line.menuItemId === "string" ? line.menuItemId : "";
      const quantity = typeof line.quantity === "number" ? line.quantity : Number(line.quantity);
      if (!isUuid(menuItemId) || seen.has(menuItemId)) return { error: "That item is missing." };
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
        return { error: "Quantity must be between 1 and 20." };
      }
      seen.add(menuItemId);
      const priceCents = typeof line.priceCents === "number" ? line.priceCents : null;
      parsed.push({ menuItemId, quantity, priceCents });
      lines += 1;
    }
    groups.push({ vendorSlug, marketSlug, date, kind, note: note || null, lines: parsed });
  }
  if (lines > 40) return { error: "That cart is too large." };
  return { attemptId, pickupName, email, groups };
}
