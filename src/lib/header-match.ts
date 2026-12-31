import { foldSearchText } from "@/lib/search-text";

export const HEADER_STOPWORDS = new Set(["and", "on", "of", "the", "with", "for", "from"]);

const IRREGULAR: ReadonlyArray<readonly [string, string]> = [
  ["loaf", "loaves"],
  ["leaf", "leaves"],
  ["half", "halves"],
  ["knife", "knives"],
  ["shelf", "shelves"],
  ["wolf", "wolves"],
  ["calf", "calves"],
  ["scarf", "scarves"],
  ["chili", "chilies"],
  ["chilli", "chillies"],
  ["pierogi", "pierogies"],
];

export function foldHeaderName(value: string) {
  return foldSearchText(value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC"))
    .replace(/’/g, "'")
    .replace(/ø/g, "o")
    .replace(/ß/g, "ss")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ł/g, "l")
    .replace(/đ/g, "d");
}

export function headerWords(value: string) {
  return foldHeaderName(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function headerQueryWords(query: string) {
  const words = foldHeaderName(query)
    .replace(/'s(?![\p{L}\p{N}])/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !HEADER_STOPWORDS.has(word));
  const long = words.some((word) => word.length > 1);
  return (long ? words.filter((word) => !/^[a-z]$/.test(word)) : words).slice(0, 8);
}

function takesEs(word: string) {
  return /(?:s|x|z|ch|sh|o)$/.test(word);
}

/** berry → berries. day stays days, because the y follows a vowel. */
function takesIes(word: string) {
  return word.length > 2 && /[^aeiou]y$/.test(word);
}

function pluralsOf(stem: string) {
  const out = new Set<string>();
  if (stem.length < 2) return out;
  for (const [one, many] of IRREGULAR) if (one === stem) out.add(many);
  if (takesIes(stem)) out.add(`${stem.slice(0, -1)}ies`);
  if (takesEs(stem)) out.add(`${stem}es`);
  if (!stem.endsWith("s")) out.add(`${stem}s`);
  return out;
}

function singularsOf(plural: string) {
  const candidates: string[] = [];
  for (const [one, many] of IRREGULAR) if (many === plural) candidates.push(one);
  if (plural.endsWith("s")) candidates.push(plural.slice(0, -1));
  if (plural.endsWith("es")) candidates.push(plural.slice(0, -2));
  if (plural.endsWith("ies")) candidates.push(`${plural.slice(0, -3)}y`);
  return candidates.filter((stem) => stem.length >= 2 && pluralsOf(stem).has(plural));
}

/** The singular when the plural rule rebuilds this word. pies → pie. asparagus stays null. */
function realPluralStem(word: string) {
  if (/(?:us|is|as|ss)$/.test(word)) return null;
  if (word.length > 4 && word.endsWith("ies")) {
    const stem = `${word.slice(0, -3)}y`;
    return pluralsOf(stem).has(word) ? stem : null;
  }
  if (word.endsWith("es") && word.length > 2) {
    const stem = word.slice(0, -2);
    if (pluralsOf(stem).has(word)) return stem;
  }
  if (word.length > 3 && word.endsWith("s")) {
    const stem = word.slice(0, -1);
    if (pluralsOf(stem).has(word)) return stem;
  }
  return null;
}

type MatchKind = "word" | "inflection" | "prefix" | "none";

function matchKind(word: string, queryWord: string): { kind: MatchKind; extra: number } {
  if (word === queryWord) return { kind: "word", extra: 0 };
  if (pluralsOf(queryWord).has(word) || pluralsOf(word).has(queryWord)) {
    return { kind: "inflection", extra: 0 };
  }
  // "pies" is the plural of pie, not a prefix of a longer word.
  if (realPluralStem(queryWord) == null && queryWord.length >= 4 && word.startsWith(queryWord)) {
    return { kind: "prefix", extra: word.length - queryWord.length };
  }
  // CJK names have no spaces, so a query word can sit inside one name word.
  if (/[^\x00-\x7f]/.test(queryWord) && word.includes(queryWord)) {
    return { kind: "prefix", extra: word.length - queryWord.length };
  }
  return { kind: "none", extra: 0 };
}

function bestKind(nameWords: string[], queryWord: string) {
  let best: MatchKind = "none";
  let extra = 0;
  for (const word of nameWords) {
    const match = matchKind(word, queryWord);
    if (match.kind === "word") return match;
    if (match.kind === "inflection") {
      best = "inflection";
      extra = 0;
    } else if (match.kind === "prefix" && (best === "none" || match.extra < extra)) {
      best = "prefix";
      extra = match.extra;
    }
  }
  return { kind: best, extra };
}

/** 0 exact string, 1 every word is whole or inflected, 2 a prefix or a partial, 3 none. */
export function headerNameScore(name: string, query: string) {
  const foldedName = foldHeaderName(name);
  const foldedQuery = foldHeaderName(query).trim();
  const nameWords = headerWords(name);
  const queryWords = headerQueryWords(query);
  if (!foldedName || !foldedQuery || !nameWords.length || !queryWords.length) {
    return { rank: 3, matched: 0, extra: 0 };
  }
  const parts = queryWords.map((queryWord) => bestKind(nameWords, queryWord));
  const matched = parts.filter((part) => part.kind !== "none").length;
  const extra = parts.reduce(
    (max, part) => (part.kind === "none" ? max : Math.max(max, part.extra)),
    0,
  );
  if (matched === 0) return { rank: 3, matched: 0, extra: 0 };
  if (foldedName === foldedQuery) return { rank: 0, matched, extra: 0 };
  const firm = parts.every((part) => part.kind === "word" || part.kind === "inflection");
  if (firm) return { rank: 1, matched, extra: 0 };
  return { rank: 2, matched, extra };
}

/** Name or city matches as a word, a real plural, or a prefix of four or more letters. */
export function textListsName(query: string, ...values: Array<string | null | undefined>) {
  const q = query.trim();
  if (!q) return false;
  return values.some((value) => Boolean(value) && headerNameScore(value as string, q).rank < 3);
}

/**
 * The label is the food in the query. A wider aisle such as "Pies & sweets"
 * does not count for "pie", because "sweets" is a different food.
 */
export function namesTheQuery(label: string, query: string) {
  if (headerNameScore(label, query).rank > 1) return false;
  const labelWords = headerWords(label).filter((word) => !HEADER_STOPWORDS.has(word));
  const queryWords = headerQueryWords(query);
  if (!labelWords.length || !queryWords.length) return false;
  return labelWords.every((word) =>
    queryWords.some((queryWord) => headerNameScore(word, queryWord).rank < 2),
  );
}

/** Keeps order. Every-word matches win; otherwise the items matching the most words. */
export function filterByHeader<T>(
  items: readonly T[],
  query: string,
  textsOf: (item: T) => Array<string | null | undefined>,
): T[] {
  if (query.trim().length < 2 || !headerQueryWords(query).length) return [...items];
  const counts = items.map((item) =>
    headerNameScore(textsOf(item).filter(Boolean).join(" \n "), query).matched,
  );
  const best = counts.reduce((max, count) => Math.max(max, count), 0);
  return best === 0 ? [] : items.filter((_, index) => counts[index] === best);
}

/** The substring every form of each query word contains. Used for index prefilters. */
export function headerNeedles(query: string): string[] {
  return headerQueryWords(query).map((word) => {
    const forms = [word, ...pluralsOf(word), ...singularsOf(word)];
    let length = word.length;
    while (length > 1 && !forms.every((form) => form.startsWith(word.slice(0, length)))) length -= 1;
    return word.slice(0, length);
  });
}
