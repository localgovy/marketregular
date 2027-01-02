import { headerKey } from "@/lib/imports/normalize";
import { HARD_HEADER, SOFT_HEADER } from "@/lib/imports/registry";
import { priceRequestSchema } from "@/lib/imports/schema";

const SECRET_WORD = /\b(?:sin|password|account number)\b/i;
const PHONE = /^(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}$/;
const CARD = /\b(?:\d[ -]?){13,19}\b/;
const FREE_TEXT_PHONE_FIELDS = new Set(["item", "description"]);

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

function emailChar(char: string, extra: string) {
  return /[A-Z0-9]/i.test(char) || extra.includes(char);
}

function looksLikeEmail(text: string) {
  let from = 0;
  while (from < text.length) {
    const at = text.indexOf("@", from);
    if (at < 1) return false;
    let start = at - 1;
    while (start >= 0 && at - start <= 64 && emailChar(text[start]!, "._%+-")) start -= 1;
    start += 1;
    let end = at + 1;
    while (end < text.length && end - at <= 255 && emailChar(text[end]!, ".-")) end += 1;
    const local = text.slice(start, at);
    const domain = text.slice(at + 1, end);
    const dot = domain.lastIndexOf(".");
    if (
      local.length >= 1 &&
      local.length <= 64 &&
      domain.length >= 3 &&
      domain.length <= 255 &&
      dot > 0 &&
      domain.length - dot - 1 >= 2 &&
      !domain.startsWith(".") &&
      !domain.endsWith(".")
    ) {
      return true;
    }
    from = at + 1;
  }
  return false;
}

function freeTextPhoneField(field?: string, header?: string) {
  if (field === "sourceKey") return false;
  if (field && FREE_TEXT_PHONE_FIELDS.has(field)) return true;
  const key = header ? headerKey(header) : "";
  return key === "notes" || key === "note" || key === "item" || key === "description" || key === "product name" || key === "item name";
}

function bareNanpPhone(text: string) {
  if (!/^[\d\s().+-]+$/.test(text)) return false;
  const digits = text.replace(/\D/g, "");
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
}

/** Check value patterns without applying header words to ordinary names and descriptions. */
export function sensitiveCell(value: string, field?: string, header?: string) {
  const text = value.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  const barcode = field === "sourceKey" && /^\d{12,14}$/.test(text.replace(/\s/g, ""));
  const card = !barcode && digits.length >= 13 && digits.length <= 19 && CARD.test(text) && luhn(digits);
  const barePhone = field !== "sourceKey" && freeTextPhoneField(field, header) && bareNanpPhone(text);
  if ((text.includes("@") && looksLikeEmail(text)) || SECRET_WORD.test(text) || PHONE.test(text) || barePhone || card || (header && sensitiveNineDigits(header, text))) {
    return "private-value" as const;
  }
  return null;
}

/** Preview text for one sheet cell. Private values stay blank. */
export function previewCellDisplay(value: string, field?: string, header?: string) {
  if (!value) return value;
  if (header && HARD_HEADER.test(headerKey(header))) return "";
  return sensitiveCell(value, field, header) ? "" : value;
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
