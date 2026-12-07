import { foldSearchText } from "@/lib/search-text";

export const HEADER_STOPWORDS = new Set(["and", "on", "of", "the", "with", "for", "from"]);

export function foldHeaderName(value: string) {
  return foldSearchText(value.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

export function headerWords(value: string) {
  return foldHeaderName(value).split(/[^a-z0-9]+/).filter(Boolean);
}

function takesEs(word: string) {
  return /(?:s|x|z|ch|sh|o)$/.test(word);
}

/** berry → berries. day stays days, because the y follows a vowel. */
function takesIes(word: string) {
  return word.length > 2 && /[^aeiou]y$/.test(word);
}

function pluralOf(stem: string) {
  if (takesIes(stem)) return `${stem.slice(0, -1)}ies`;
  if (takesEs(stem)) return `${stem}es`;
  return `${stem}s`;
}

/** The singular when the plural rule rebuilds this word. pies → pie. asparagus stays null. */
function realPluralStem(word: string) {
  if (/(?:us|is|as|ss)$/.test(word)) return null;
  if (word.length > 4 && word.endsWith("ies")) {
    const stem = `${word.slice(0, -3)}y`;
    return pluralOf(stem) === word ? stem : null;
  }
  if (word.endsWith("es") && word.length > 2) {
    const stem = word.slice(0, -2);
    if (pluralOf(stem) === word) return stem;
  }
  if (word.length > 3 && word.endsWith("s")) {
    const stem = word.slice(0, -1);
    if (pluralOf(stem) === word) return stem;
  }
  return null;
}

function addPluralStem(forms: Set<string>, word: string) {
  const stem = realPluralStem(word);
  if (stem) forms.add(stem);
}

function wordForms(word: string) {
  const forms = new Set<string>([word]);
  addPluralStem(forms, word);
  const inflected = takesIes(word) || takesEs(word);
  if (takesIes(word)) forms.add(`${word.slice(0, -1)}ies`);
  if (takesEs(word)) forms.add(`${word}es`);
  if (!inflected && !word.endsWith("s")) forms.add(`${word}s`);
  return forms;
}

type MatchKind = "word" | "inflection" | "prefix" | "none";

function matchKind(word: string, queryWord: string): { kind: MatchKind; extra: number } {
  if (word === queryWord) return { kind: "word", extra: 0 };
  // One word has to be a form of the other. Comparing every generated form
  // would treat "car" and "card" as the same word, because both grow a "cards".
  // Both directions, so a fake stem like "asparagu" cannot claim "asparagus"
  // just by growing an s. A real plural still round-trips (pie ↔ pies).
  if (wordForms(queryWord).has(word) && wordForms(word).has(queryWord)) {
    return { kind: "inflection", extra: 0 };
  }
  // "pies" is the plural of pie, not a prefix of a longer word.
  if (
    realPluralStem(queryWord) == null &&
    queryWord.length >= 4 &&
    word.startsWith(queryWord) &&
    !(word === `${queryWord}s` && /(?:us|is|as|ss)$/.test(word))
  ) {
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
  const queryWords = headerWords(query).filter((word) => !HEADER_STOPWORDS.has(word));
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
  const queryWords = headerWords(query).filter((word) => !HEADER_STOPWORDS.has(word));
  if (!labelWords.length || !queryWords.length) return false;
  return labelWords.every((word) =>
    queryWords.some((queryWord) => headerNameScore(word, queryWord).rank < 2),
  );
}
