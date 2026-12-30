import { foldLabel, headerKey, looksLikeSize, menuMatchKey } from "@/lib/imports/normalize";

export type CrossColumnBlock = {
  reason: string;
  blockManual: boolean;
};

const CURRENCY_HEADERS = new Set(["currency", "curr", "devise", "monnaie", "currency code"]);
const PRICE_TYPE_HEADERS = new Set(["price type", "pricing type", "type de prix", "price kind"]);
const PRICE_UNIT_HEADERS = new Set(["price unit", "pricing unit", "unit of sale", "unite", "unité", "price basis", "pricing basis"]);
const FLAVOUR_HEADERS = new Set(["flavour", "flavor", "saveur", "gout", "goût"]);
const STATUS_HEADERS = new Set(["status", "statut", "product status", "item status", "availability"]);
const VARIANT_HEADERS = new Set(["variation name", "size", "format", "taille", "variant", "variation", "pack size", "weight"]);
const OPTION_HEADERS = /^(?:option\s*[123](?:\s*value)?|option[123] value)$/;

const CAD_VALUES = new Set(["cad", "c", "ca", "cdn", "canadian", "canadian dollar", "canadian dollars", "dollar canadien", "dollars canadiens"]);
const FOREIGN_VALUES = new Set(["usd", "us", "usa", "eur", "euro", "gbp", "aud", "nzd", "jpy", "chf", "mxn"]);
const WHOLESALE_VALUES = new Set(["wholesale", "wholesale price", "cost", "trade price", "gros", "prix de gros", "cout", "coût"]);
const RETAIL_VALUES = new Set(["retail", "retail price", "selling", "selling price", "prix de vente", "detail", "détail", "prix de detail", "prix de détail", "fair trade"]);
const INACTIVE_VALUES = new Set(["inactive", "inactif", "inactive product", "discontinued", "archived", "disabled", "desactive", "désactivé", "retire", "retired"]);
const ACTIVE_VALUES = new Set(["active", "actif", "available", "current", "live"]);
const PER_WEIGHT = /\b(?:per|\/|au|par)\s*(?:lb|lbs|kg|g|oz|100\s*g|kilo|pound|livre)\b|\b(?:lb|kg|oz)\s*\//;
const BARE_WEIGHT = /^(?:lb|lbs|kg|g|oz|kilo|pound|livre)$/;
const IGNORED_VARIANT = new Set(["each", "unit", "regular", "default title"]);

function headerRole(header: string) {
  const key = headerKey(header);
  if (CURRENCY_HEADERS.has(key)) return "currency" as const;
  if (PRICE_TYPE_HEADERS.has(key)) return "priceType" as const;
  if (PRICE_UNIT_HEADERS.has(key)) return "priceUnit" as const;
  if (FLAVOUR_HEADERS.has(key)) return "flavour" as const;
  if (STATUS_HEADERS.has(key)) return "status" as const;
  if (OPTION_HEADERS.test(key) || VARIANT_HEADERS.has(key) || key === "variant" || key === "variation" || key === "variation name") {
    return "option" as const;
  }
  return null;
}

export function hiddenPriceQualifier(headers: readonly string[], hiddenColumns?: ReadonlySet<number>) {
  const hidden = hiddenColumns ?? new Set<number>();
  return headers.some((header, index) => hidden.has(index) && headerRole(header) != null);
}

function folded(value: string) {
  return foldLabel(value);
}

function isCad(value: string) {
  const key = folded(value).replace(/\s+/g, " ");
  return !key || CAD_VALUES.has(key) || key === "c" || /^\$+$/.test(value.trim());
}

function isForeign(value: string) {
  const key = folded(value);
  if (FOREIGN_VALUES.has(key)) return true;
  return /\b(?:usd|eur|gbp|us\$|€|£)\b/i.test(value);
}

function tokens(value: string) {
  return menuMatchKey(value).split(" ").filter(Boolean);
}

function variantMatches(matchedName: string, raw: string) {
  const wanted = tokens(raw);
  if (!wanted.length) return true;
  const have = new Set(tokens(matchedName));
  return wanted.every((token) => have.has(token));
}

function wholesalePrice(key: string) {
  if (WHOLESALE_VALUES.has(key)) return true;
  if (/\bfair trade\b/.test(key)) return false;
  return /\b(?:wholesale|gros|cost)\b/.test(key) || key === "trade";
}

/** Interpret unused or mapped qualifier columns. Contradictions block automatic and, when required, manual prices. */
export function interpretCrossColumns(input: {
  headers: readonly string[];
  values: readonly string[];
  hiddenColumns?: ReadonlySet<number>;
  matchedName?: string | null;
}): CrossColumnBlock | null {
  const hidden = input.hiddenColumns ?? new Set<number>();
  if (hiddenPriceQualifier(input.headers, hidden)) {
    return { reason: "A hidden column was left out, so this price needs a look.", blockManual: true };
  }
  if (!input.headers.some((header) => headerRole(header) != null)) return null;
  for (let index = 0; index < input.headers.length; index += 1) {
    if (hidden.has(index)) continue;
    const role = headerRole(input.headers[index] ?? "");
    const raw = (input.values[index] ?? "").trim();
    if (!role || !raw) continue;
    const key = folded(raw);
    if (role === "currency") {
      if (isForeign(raw) || (!isCad(raw) && key)) {
        return { reason: "This price is not in Canadian dollars.", blockManual: true };
      }
    }
    if (role === "priceType") {
      if (wholesalePrice(key)) {
        return { reason: "This price is wholesale or cost, so it was not read as a retail price.", blockManual: true };
      }
      if (key && !RETAIL_VALUES.has(key) && !/\bretail|selling|vente|detail\b/.test(key)) {
        return { reason: "This price type needs a look before it can update a retail price.", blockManual: true };
      }
    }
    if (role === "priceUnit") {
      if (PER_WEIGHT.test(raw) || PER_WEIGHT.test(key) || BARE_WEIGHT.test(key)) {
        return { reason: "This price is per weight, so it was not read as a single item price.", blockManual: true };
      }
    }
    if (role === "status") {
      if (INACTIVE_VALUES.has(key) || /\b(?:inactive|inactif|discontinued|archived)\b/.test(key)) {
        return { reason: "This item is inactive on the sheet.", blockManual: true };
      }
      if (key && !ACTIVE_VALUES.has(key)) {
        return { reason: "This status needs a look before updating the price.", blockManual: false };
      }
    }
    if (input.matchedName && (role === "flavour" || (role === "option" && !looksLikeSize(raw) && !/^\d+(?:[.,]\d+)?$/.test(raw.trim()) && !IGNORED_VARIANT.has(key)))) {
      if (key && !variantMatches(input.matchedName, raw)) {
        return { reason: "The flavour or variant on the sheet does not match this menu item.", blockManual: true };
      }
    }
  }
  return null;
}

export function collectOptionSize(headers: readonly string[], values: readonly string[], hiddenColumns?: ReadonlySet<number>) {
  const hidden = hiddenColumns ?? new Set<number>();
  for (let index = 0; index < headers.length; index += 1) {
    if (hidden.has(index)) continue;
    const role = headerRole(headers[index] ?? "");
    const raw = (values[index] ?? "").trim();
    if ((role === "option" || headerKey(headers[index] ?? "") === "size") && raw && looksLikeSize(raw)) return raw;
  }
  return null;
}
