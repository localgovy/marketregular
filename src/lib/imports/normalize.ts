/** Comparison key. Display text stays untouched, including accents and leading zeros. */
export function foldLabel(value: string) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const TRAILING_HEADER_NOTE = /\s+(?:required|obligatoire|public|24h|local)$/;

/** Letters that still look Latin after NFKC. Used on headers only, before privacy filters. */
const CONFUSABLES: Record<string, string> = {
  "\u0430": "a",
  "\u0410": "a",
  "\u0435": "e",
  "\u0415": "e",
  "\u043e": "o",
  "\u041e": "o",
  "\u0440": "p",
  "\u0420": "p",
  "\u0441": "c",
  "\u0421": "c",
  "\u0443": "y",
  "\u0423": "y",
  "\u0445": "x",
  "\u0425": "x",
  "\u0456": "i",
  "\u0406": "i",
  "\u0455": "s",
  "\u0405": "s",
  "\u0458": "j",
  "\u0408": "j",
  "\u04bb": "h",
  "\u04ba": "h",
  "\u0501": "d",
  "\u0500": "d",
  "\u0261": "g",
  "\u03bf": "o",
  "\u039f": "o",
  "\u03b5": "e",
  "\u0395": "e",
  "\u03b9": "i",
  "\u0399": "i",
  "\u03ba": "k",
  "\u039a": "k",
  "\u03bd": "v",
  "\u039d": "v",
  "\u03c1": "p",
  "\u03a1": "p",
  "\u03c4": "t",
  "\u03a4": "t",
  "\u03c5": "u",
  "\u03a5": "u",
  "\u03c7": "x",
  "\u03a7": "x",
  "\u0454": "e",
  "\u0404": "e",
};

function foldConfusables(value: string) {
  let out = "";
  for (const char of value.normalize("NFKC")) out += CONFUSABLES[char] ?? char;
  return out;
}

/** Folded header used for aliases. Strips a fixed trailing note, not arbitrary parentheses. */
export function headerKey(value: string) {
  const split = foldConfusables(String(value ?? ""))
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  let key = foldLabel(split);
  let previous = "";
  while (key && key !== previous) {
    previous = key;
    key = key.replace(TRAILING_HEADER_NOTE, "");
  }
  return key;
}

function foldKeepingDecimals(value: string) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/(\d)[.,](\d)/g, "$1.$2")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .replace(/\.(?!\d)/g, " ")
    .replace(/(?<!\d)\./g, " ")
    .trim();
}

function scaledAmount(raw: string, factor: number) {
  const scaled = Number(raw) * factor;
  if (!Number.isFinite(scaled)) return raw;
  return String(Math.round(scaled * 1000) / 1000);
}

/** Size spelling. 1 kg and 1000 g become the same key. Pounds stay in pounds. */
export function sizeKey(value: string) {
  let key = foldKeepingDecimals(value)
    .replace(/\b(?:kilograms?|kilogrammes?)\b/g, "kg")
    .replace(/\b(?:grams?|grammes?)\b/g, "g")
    .replace(/\b(?:millilit(?:re|er)s?)\b/g, "ml")
    .replace(/\b(?:litres?|liters?)\b/g, "l");
  key = key.replace(/(\d+(?:\.\d+)?)\s*kg\b/g, (_, amount: string) => `${scaledAmount(amount, 1000)} g`);
  key = key.replace(/(\d+(?:\.\d+)?)\s*l\b/g, (_, amount: string) => `${scaledAmount(amount, 1000)} ml`);
  key = key.replace(/(\d+(?:\.\d+)?)\s*(g|ml|oz|lb)\b/g, "$1 $2");
  return key.replace(/\s+/g, " ").trim();
}

/** True when the text is a pack size, not a flavour or a bare name. */
export function looksLikeSize(value: string) {
  return /\d/.test(value) && /\b(?:\d+(?:[.,]\d+)?\s*)?(?:kg|g|ml|l|oz|lb|grams?|grammes?|millilit(?:re|er)s?|kilograms?|litres?|liters?)\b/i.test(value);
}

function baseMatchKey(value: string) {
  let key = sizeKey(value);
  // "&" is already a space after sizeKey. Drop "and" so Salt & Pepper matches Salt and Pepper.
  key = key.replace(/\band\b|\bet\b/g, " ");
  return key.replace(/\s+/g, " ").trim();
}

/** Menu match key. Keeps The, Co, Inc, Ltd, and LLC so Salt Co does not become Salt. */
export function menuMatchKey(value: string) {
  return baseMatchKey(value);
}

/** Closed-set match key. Not a fuzzy edit. Roster names may drop The and a company suffix. */
export function matchKey(value: string) {
  let key = baseMatchKey(value);
  key = key.replace(/^the\s+/, "");
  key = key.replace(/\s+(?:inc|ltd|llc|co)$/, "");
  return key.replace(/\s+/g, " ").trim();
}

/** Digit-only stall labels compare without leading zeros. A01 stays distinct from A1. */
export function stallMatchKey(value: string) {
  const folded = foldLabel(value);
  if (/^\d+$/.test(folded)) return String(Number(folded));
  return folded;
}

export function displayCell(value: unknown) {
  if (value == null) return "";
  return String(value);
}

export function columnLabel(index: number) {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Spreadsheet coordinate. Row is zero-based in the parsed grid. */
export function cellRef(row: number, column: number) {
  return `${columnLabel(column)}${row + 1}`;
}
