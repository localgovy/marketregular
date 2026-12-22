import { headerKey } from "@/lib/imports/normalize";
import { HARD_HEADER, SOFT_HEADER } from "@/lib/imports/registry";
import { priceRequestSchema } from "@/lib/imports/schema";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const SECRET_WORD = /\b(?:sin|password|account number)\b/i;
const PHONE = /^(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}$/;
const CARD = /\b(?:\d[ -]?){13,19}\b/;

function luhn(digits: string) {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = digits.charCodeAt(index) - 48;
    if (alt) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    alt = !alt;
  }
  return sum > 0 && sum % 10 === 0;
}

/** A 9-digit identifier under a private-looking header. SKUs in an ordinary column stay readable. */
export function sensitiveNineDigits(header: string, value: string) {
  const key = headerKey(header);
  if (!key || !(HARD_HEADER.test(key) || SOFT_HEADER.test(key))) return false;
  return /^\d{9}$/.test(value.trim().replace(/[\s-]/g, ""));
}

/** Check value patterns without applying header words to ordinary names and descriptions. */
export function sensitiveCell(value: string, field?: string, header?: string) {
  const text = value.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  const barcode = field === "sourceKey" && /^\d{12,14}$/.test(text.replace(/\s/g, ""));
  const card = !barcode && digits.length >= 13 && digits.length <= 19 && CARD.test(text) && luhn(digits);
  if ((text.includes("@") && EMAIL.test(text)) || SECRET_WORD.test(text) || PHONE.test(text) || card || (header && sensitiveNineDigits(header, text))) {
    return "private-value" as const;
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PriceRequestItem = {
  id: string;
  revision: string;
  priceCents: number;
  confirmExtreme: boolean;
};

export type PriceRequest = {
  vendorId: string;
  requestKey: string;
  items: PriceRequestItem[];
};

/** The only import body that may leave the browser. Unknown fields are rejected. */
export function priceRequestBody(input: unknown): PriceRequest {
  const parsed = priceRequestSchema.parse(input);
  const items = [...parsed.items].sort((a, b) => a.id.localeCompare(b.id));
  const seen = new Set<string>();
  for (const item of items) {
    const id = item.id.toLowerCase();
    if (!UUID.test(id) || seen.has(id)) throw new Error("Choose each item once.");
    seen.add(id);
  }
  return {
    vendorId: parsed.vendorId.toLowerCase(),
    requestKey: parsed.requestKey,
    items: items.map((item) => ({
      id: item.id.toLowerCase(),
      revision: item.revision,
      priceCents: item.priceCents,
      confirmExtreme: item.confirmExtreme,
    })),
  };
}

export function publicAppliedItems(items: readonly { id: string; priceCents: number; revision: string }[]) {
  return items.map((item) => ({ id: item.id, priceCents: item.priceCents, revision: item.revision }));
}
