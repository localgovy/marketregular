import { columnLabel, foldLabel, headerKey } from "@/lib/imports/normalize";
import {
  ACCEPTED_STATUS,
  APPLICATION_HINT,
  DESTINATIONS,
  EXCLUDED_STATUS,
  HARD_HEADER,
  IMPORT_KINDS,
  SOFT_HEADER,
  STATUS_LIKE,
  fieldAction,
  type ImportKind,
} from "@/lib/imports/registry";

export type ColumnAction = "skip" | "unmapped" | "collision" | "suggest" | "review" | "match-only";

export type ClassifiedColumn = {
  index: number;
  field?: string;
  action: ColumnAction;
  /** Suggested destination. The column stays unbound until the owner chooses it. */
  hint?: string;
  /** Field that collided. Absent unless action is collision. */
  collision?: string;
};

const ACCEPTED = new Set<string>(ACCEPTED_STATUS);
const EXCLUDED = new Set<string>(EXCLUDED_STATUS);

const HINTS: Record<string, (kind: ImportKind) => string | undefined> = {
  price: (kind) => (Object.hasOwn(DESTINATIONS[kind], "retail") ? "retail" : undefined),
  prix: (kind) => (Object.hasOwn(DESTINATIONS[kind], "retail") ? "retail" : undefined),
  cad: (kind) => (Object.hasOwn(DESTINATIONS[kind], "retail") ? "retail" : undefined),
  "unit price": (kind) => (Object.hasOwn(DESTINATIONS[kind], "retail") ? "retail" : undefined),
  "prix unitaire": (kind) => (Object.hasOwn(DESTINATIONS[kind], "retail") ? "retail" : undefined),
  name: (kind) => {
    if (kind === "menu") return "item";
    if (kind === "roster" || kind === "stalls") return "vendorCandidate";
    if (kind === "market" || kind === "vendor") return "name";
    return undefined;
  },
  nom: (kind) => {
    if (kind === "menu") return "item";
    if (kind === "roster" || kind === "stalls") return "vendorCandidate";
    if (kind === "market" || kind === "vendor") return "name";
    return undefined;
  },
  owner: (kind) => {
    if (kind === "roster" || kind === "stalls") return "vendorCandidate";
    if (kind === "market" || kind === "vendor") return "name";
    return undefined;
  },
  description: (kind) => {
    if (kind === "menu") return "description";
    if (kind === "market" || kind === "vendor") return "about";
    return undefined;
  },
  "option1 value": (kind) => (kind === "menu" ? "variantHint" : undefined),
  "option 1 value": (kind) => (kind === "menu" ? "variantHint" : undefined),
};

function aliasField(kind: ImportKind, key: string) {
  if (!key) return undefined;
  return Object.entries(DESTINATIONS[kind]).find(([, aliases]) => aliases.includes(key))?.[0];
}

function slashParts(header: string) {
  const parts = header.split(/\s*\/\s*/);
  if (parts.length !== 2 || !parts[0]?.trim() || !parts[1]?.trim()) return null;
  return parts;
}

function hintFor(kind: ImportKind, key: string) {
  return HINTS[key]?.(kind);
}

function resolveLabel(kind: ImportKind, header: string): Omit<ClassifiedColumn, "index"> {
  const parts = slashParts(header);
  if (parts) {
    const keys = parts.map((part) => headerKey(part));
    if (keys.some((key) => key && HARD_HEADER.test(key))) return { action: "skip" };
    const fields = keys.map((key) => aliasField(kind, key));
    if (fields[0] && fields[0] === fields[1]) return { field: fields[0], action: fieldAction(fields[0]) };
    return { action: "unmapped" };
  }
  const key = headerKey(header);
  if (!key || HARD_HEADER.test(key)) return { action: "skip" };
  const field = aliasField(kind, key);
  if (field) return { field, action: fieldAction(field) };
  const hint = hintFor(kind, key);
  if (SOFT_HEADER.test(key)) return hint ? { action: "skip", hint } : { action: "skip" };
  if (hint) return { action: "unmapped", hint };
  return { action: "unmapped" };
}

export function classify(kind: ImportKind, headers: readonly string[]): ClassifiedColumn[] {
  if (!Object.hasOwn(DESTINATIONS, kind)) throw new Error("Select a supported table type");
  return classifyColumns(kind, headers);
}

function collapseCollisions(result: ClassifiedColumn[], empty: ReadonlySet<number> = new Set()) {
  const counts = new Map<string, number>();
  for (const column of result) {
    if (!column.field || empty.has(column.index)) continue;
    counts.set(column.field, (counts.get(column.field) ?? 0) + 1);
  }
  return result.map((column) => {
    if (!column.field || empty.has(column.index) || (counts.get(column.field) ?? 0) < 2) return column;
    return { index: column.index, action: "collision" as const, collision: column.field };
  });
}

export type ColumnOverrides = {
  /** Columns the owner turned off. A skipped status column stays unresolved. */
  skip?: Iterable<number>;
  /** Explicit destination. Private and unsupported labels cannot be remapped. */
  fields?: Iterable<{ index: number; field: string }>;
};

export type ColumnContext = {
  grid?: readonly (readonly string[])[];
  firstRow?: number;
  lastRow?: number;
  hiddenRows?: Iterable<number>;
  hiddenColumns?: Iterable<number>;
};

function hiddenSets(context?: ColumnContext) {
  return {
    hiddenRows: new Set(context?.hiddenRows ?? []),
    hiddenColumns: new Set(context?.hiddenColumns ?? []),
  };
}

function emptyColumns(headers: readonly string[], context?: ColumnContext) {
  const empty = new Set<number>();
  if (!context?.grid || context.firstRow == null || context.lastRow == null) return empty;
  const { hiddenRows, hiddenColumns } = hiddenSets(context);
  for (let index = 0; index < headers.length; index += 1) {
    if (hiddenColumns.has(index)) {
      empty.add(index);
      continue;
    }
    let filled = false;
    for (let row = context.firstRow; row <= context.lastRow; row += 1) {
      if (hiddenRows.has(row)) continue;
      if ((context.grid[row]?.[index] ?? "").trim()) {
        filled = true;
        break;
      }
    }
    if (!filled) empty.add(index);
  }
  return empty;
}

const SAMPLE_EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const SAMPLE_PHONE = /^(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}$/;

function columnSamples(context: ColumnContext | undefined, index: number) {
  if (!context?.grid || context.firstRow == null || context.lastRow == null) return [];
  const { hiddenRows, hiddenColumns } = hiddenSets(context);
  if (hiddenColumns.has(index)) return [];
  const samples: string[] = [];
  for (let row = context.firstRow; row <= context.lastRow; row += 1) {
    if (hiddenRows.has(row)) continue;
    const value = (context.grid[row]?.[index] ?? "").trim();
    if (value) samples.push(value);
  }
  return samples;
}

function applyValueHints(kind: ImportKind, columns: ClassifiedColumn[], context?: ColumnContext) {
  if (!context?.grid || !Object.hasOwn(DESTINATIONS[kind], "retail")) return columns;
  return columns.map((column) => {
    if (column.action !== "unmapped" || column.hint) return column;
    const samples = columnSamples(context, column.index);
    if (!samples.length || samples.some((value) => (value.includes("@") && SAMPLE_EMAIL.test(value)) || SAMPLE_PHONE.test(value))) return column;
    const money = samples.filter((value) => cad(value, "en-CA") != null || cad(value, "fr-CA") != null);
    if (money.length * 2 >= samples.length) return { ...column, hint: "retail" };
    return column;
  });
}

export function classifyColumns(
  kind: ImportKind,
  headers: readonly string[],
  overrides?: ColumnOverrides,
  context?: ColumnContext,
): ClassifiedColumn[] {
  if (!(IMPORT_KINDS as readonly string[]).includes(kind)) {
    throw new Error("Select a supported table type");
  }
  const skipped = new Set(overrides?.skip ?? []);
  const forced = new Map<number, string>();
  for (const choice of overrides?.fields ?? []) forced.set(choice.index, choice.field);
  const allowed = new Set(Object.keys(DESTINATIONS[kind]));
  const result = headers.map((header, index) => {
    if (skipped.has(index)) return { index, action: "skip" as const };
    const field = forced.get(index);
    const key = headerKey(header);
    if (field && allowed.has(field)) {
      if (key && HARD_HEADER.test(key)) return { index, action: "skip" as const };
      return { index, field, action: fieldAction(field) };
    }
    return { index, ...resolveLabel(kind, header) };
  });
  return collapseCollisions(bindUniqueCommonHeaders(kind, headers, applyValueHints(kind, result, context), context), emptyColumns(headers, context));
}

const COMMON_NAME = new Set(["name", "nom"]);
const COMMON_PRICE = new Set(["price", "prix", "cad", "unit price", "prix unitaire"]);

function priceLike(value: string) {
  return cad(value, "en-CA") != null || cad(value, "fr-CA") != null || amountOmitsCents(value);
}

/** Bind Name or Price only when that column is the only candidate and no stronger header already took the field. */
function bindUniqueCommonHeaders(
  kind: ImportKind,
  headers: readonly string[],
  columns: ClassifiedColumn[],
  context?: ColumnContext,
) {
  const next = columns.map((column) => ({ ...column }));
  const taken = (field: string) => next.some((column) => column.field === field);
  const nameField = kind === "menu" ? "item" : kind === "roster" || kind === "stalls" ? "vendorCandidate" : null;
  if (nameField && !taken(nameField)) {
    const hits = next.filter((column) => column.action === "unmapped" && COMMON_NAME.has(headerKey(headers[column.index] ?? "")));
    if (hits.length === 1) {
      hits[0]!.field = nameField;
      hits[0]!.action = fieldAction(nameField);
      delete hits[0]!.hint;
    }
  }
  if (kind === "menu" && !taken("retail") && context?.grid) {
    const hits = next.filter((column) => column.action === "unmapped" && COMMON_PRICE.has(headerKey(headers[column.index] ?? "")));
    if (hits.length === 1) {
      const samples = columnSamples(context, hits[0]!.index);
      const money = samples.filter(priceLike);
      if (samples.length && money.length * 2 >= samples.length) {
        hits[0]!.field = "retail";
        hits[0]!.action = fieldAction("retail");
        delete hits[0]!.hint;
      }
    }
  }
  return next;
}

export function collisionMessages(headers: readonly string[], columns: readonly ClassifiedColumn[]) {
  const groups = new Map<string, string[]>();
  for (const column of columns) {
    if (column.action !== "collision" || !column.collision) continue;
    const name = headers[column.index]?.trim() || `Column ${columnLabel(column.index)}`;
    const list = groups.get(column.collision) ?? [];
    list.push(name);
    groups.set(column.collision, list);
  }
  return [...groups.values()].map((names) =>
    names.length === 2
      ? `${names[0]} and ${names[1]} both look like the same field. Choose one.`
      : `${names.join(", ")} look like the same field. Choose one.`,
  );
}

export function columnHintMessage(index: number, header: string, hint: string) {
  const label = header.trim() || `Column ${columnLabel(index)}`;
  const lead = `Column ${columnLabel(index)}, ${label}, was not read.`;
  if (hint === "retail") return `${lead} Choose it if it is the market price.`;
  if (hint === "item") return `${lead} Choose it if it is the item name.`;
  if (hint === "vendorCandidate" || hint === "name") return `${lead} Choose it if it is the business name.`;
  if (hint === "variantHint") return `${lead} Choose it if it is the size.`;
  if (hint === "description" || hint === "about") return `${lead} Choose it if it is the description.`;
  return `${lead} Choose it if it belongs.`;
}

function stripCurrency(text: string) {
  let value = text.trim().replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
  value = value.replace(/^(?:cad\s+|ca\$\s*|c\$\s*)/i, "");
  value = value.replace(/\s*cad$/i, "");
  return value.trim();
}

/** A bare integer or a space-grouped total with no decimal. The owner chooses dollars or cents. */
export function amountOmitsCents(raw: string) {
  const text = stripCurrency(raw).replace(/^\$\s*/, "").replace(/\s*\$$/, "").trim();
  if (!text) return false;
  if (/^\d{1,5}$/.test(text)) return true;
  return /^\d{1,3}(?: \d{3})+$/.test(text);
}

function toCents(whole: string, fraction: string) {
  const dollars = Number.parseInt(whole, 10);
  const centsPart = Number.parseInt((fraction || "").padEnd(2, "0") || "0", 10);
  if (!Number.isInteger(dollars) || !Number.isInteger(centsPart)) return null;
  const cents = dollars * 100 + centsPart;
  return cents > 0 && cents <= 1_000_000 ? cents : null;
}

/** A whole number the owner has said is already in cents. Decimals stay unread. Dollar marks stay dollars. */
export function plainCents(raw: unknown) {
  if (typeof raw !== "string") return null;
  if (/\$|cad|ca\$|c\$/i.test(raw)) return null;
  const text = stripCurrency(raw).replace(/[\s$]/g, "");
  if (!/^\d{1,7}$/.test(text)) return null;
  const cents = Number.parseInt(text, 10);
  return cents > 0 && cents <= 1_000_000 ? cents : null;
}

/**
 * Whole cents from a confirmed Canadian decimal string.
 * Grouped thousands need a decimal in English so 1,099 stays unread.
 * The fractional digits are padded and parsed as integers. Nothing is rounded.
 */
export function cad(raw: unknown, locale: "en-CA" | "fr-CA" = "en-CA") {
  if ((locale !== "en-CA" && locale !== "fr-CA") || typeof raw !== "string") return null;
  let text = stripCurrency(raw);
  if (!text || /[=/]|[a-z]/i.test(text.replace(/\$/g, "")) || /[-–—]/.test(text)) return null;
  if (locale === "en-CA") {
    text = text.replace(/^\$\s*/, "").replace(/\s*\$$/, "");
    if (text.includes(" ") || text.includes("$")) return null;
    const grouped = text.match(/^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/);
    if (grouped?.[1] && grouped[2]) return toCents(grouped[1].replace(/,/g, ""), grouped[2]);
    const plain = text.match(/^(\d{1,5})(?:\.(\d{1,2}))?$/);
    if (!plain?.[1] || text.includes(",")) return null;
    return toCents(plain[1], plain[2] ?? "");
  }
  text = text.replace(/^\$\s*/, "").replace(/\s*\$$/, "").trim();
  if (text.includes("$") || text.includes(".")) return null;
  const grouped = text.match(/^(\d{1,3}(?: \d{3})+)(?:,(\d{1,2}))?$/);
  if (grouped?.[1]) return toCents(grouped[1].replace(/ /g, ""), grouped[2] ?? "");
  const plain = text.match(/^(\d{1,5})(?:,(\d{1,2}))?$/);
  if (!plain?.[1]) return null;
  return toCents(plain[1], plain[2] ?? "");
}

export type RosterOrigin = "applications" | "confirmed-roster";

/** Existing application status. False or unknown never means accepted, and nothing is linked. */
export function rosterEligibility(input: {
  origin: RosterOrigin;
  status?: string;
  suppressed?: boolean;
  confirmedWeekly?: boolean;
}) {
  if (input.suppressed) return "blocked" as const;
  const decision = foldLabel(input.status ?? "");
  if (EXCLUDED.has(decision)) return "exclude" as const;
  if (decision && !ACCEPTED.has(decision)) return "resolve-status" as const;
  if (!decision && input.origin !== "confirmed-roster") return "resolve-status" as const;
  return input.confirmedWeekly ? ("review-match" as const) : ("resolve-days" as const);
}

export type StatusPresence = "absent" | "unresolved" | "resolved";

/**
 * Absent means the header row has no status-like label.
 * Skipping, ignoring, or cutting that column out of the range leaves it unresolved.
 * A hard-private header such as Payment status does not count beside a real decision.
 */
export function statusPresence(headers: readonly string[], inactive: Iterable<number> = []): StatusPresence {
  const off = new Set(inactive);
  const relevant = headers.flatMap((header, index) => {
    const key = headerKey(header);
    if (!STATUS_LIKE.test(key)) return [];
    return [{
      index,
      decision: resolveLabel("roster", header).field === "statusFilter",
      privateHeader: HARD_HEADER.test(key),
    }];
  });
  const exactDecision = relevant.some((item) => item.decision);
  let exact = 0;
  let unresolved = 0;
  for (const item of relevant) {
    if (item.privateHeader && exactDecision) continue;
    if (off.has(item.index) || !item.decision) {
      unresolved += 1;
      continue;
    }
    exact += 1;
  }
  if (unresolved > 0 || exact > 1) return "unresolved";
  if (exact === 1) return "resolved";
  return "absent";
}

export function applicationLike(headers: readonly string[]) {
  return headers.some((header) => APPLICATION_HINT.test(headerKey(header)));
}

export function applicationHeader(headers: readonly string[]) {
  for (const header of headers) {
    if (APPLICATION_HINT.test(headerKey(header))) return header.trim();
  }
  return null;
}

const DAY_WORDS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  dimanche: 0,
  dim: 0,
  monday: 1,
  mon: 1,
  lundi: 1,
  lun: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  mardi: 2,
  wednesday: 3,
  wed: 3,
  mercredi: 3,
  mer: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  jeudi: 4,
  jeu: 4,
  friday: 5,
  fri: 5,
  vendredi: 5,
  ven: 5,
  saturday: 6,
  sat: 6,
  samedi: 6,
  sam: 6,
};

const DAY_STOP = new Set([
  "and",
  "et",
  "weekly",
  "confirmed",
  "every",
  "only",
  "seulement",
  "to",
  "through",
  "du",
  "au",
  "de",
  "a",
]);

const MONTHS =
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b/;

function dayToken(token: string) {
  if (DAY_WORDS[token] != null) return DAY_WORDS[token]!;
  if (token.endsWith("s") && DAY_WORDS[token.slice(0, -1)] != null) return DAY_WORDS[token.slice(0, -1)]!;
  return null;
}

function expandDays(from: number, to: number) {
  const days: number[] = [];
  let day = from;
  for (let step = 0; step < 7; step += 1) {
    days.push(day);
    if (day === to) break;
    day = (day + 1) % 7;
  }
  return days;
}

function stripTimes(value: string) {
  return value
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-–—]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, " ")
    .replace(/\b\d{1,2}\s*h(?:\s*\d{1,2})?\b/gi, " ")
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, " ");
}

/** Weekday names only. A date stays a one-off. A weekday plus a time stays a weekday. */
export function parseRecurringDays(raw: string): number[] | "one-off" | "unresolved" {
  const text = raw.trim();
  if (!text) return "unresolved";
  const folded = foldLabel(text);
  if (/\bevery other\b|\bbi ?weekly\b|\balternating\b/.test(folded)) return "unresolved";
  if (/\b\d{4}-\d{1,2}-\d{1,2}\b/.test(text) || /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(text)) return "one-off";
  if (MONTHS.test(folded)) return "one-off";
  const stripped = stripTimes(text);
  if (/\d/.test(stripped)) return "one-off";
  const tokens = foldLabel(stripped).split(" ").filter(Boolean);
  if (!tokens.length) return "unresolved";
  if (tokens.some((token) => token === "weekend" || token === "weekends")) {
    const rest = tokens.filter((token) => token !== "weekend" && token !== "weekends" && !DAY_STOP.has(token));
    if (!rest.length) return [0, 6];
  }
  const days: number[] = [];
  let pending: number | null = null;
  let ranging = false;
  const add = (day: number) => {
    if (!days.includes(day)) days.push(day);
  };
  for (const token of tokens) {
    if (token === "to" || token === "through" || token === "au" || token === "a") {
      if (pending == null) continue;
      ranging = true;
      continue;
    }
    if (DAY_STOP.has(token)) continue;
    const day = dayToken(token);
    if (day == null) return "unresolved";
    if (ranging) {
      if (pending == null) return "unresolved";
      for (const included of expandDays(pending, day)) add(included);
      pending = null;
      ranging = false;
      continue;
    }
    add(day);
    pending = day;
  }
  if (ranging || !days.length) return "unresolved";
  return days.sort((a, b) => a - b);
}

export function weekdayNumber(header: string) {
  const key = headerKey(header);
  return DAY_WORDS[key] ?? null;
}

/** Yes, no, or neither for a weekday column. A time counts as attending. */
export function attendanceMark(value: string): "yes" | "no" | "other" {
  const trimmed = value.trim();
  if (!trimmed) return "no";
  if (/^[✓✔☑]$/.test(trimmed)) return "yes";
  const key = foldLabel(trimmed);
  if (["x", "yes", "oui", "true", "1", "y"].includes(key)) return "yes";
  if (["no", "non", "0", "false"].includes(key)) return "no";
  if (stripTimes(trimmed).trim() === "" || /^\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i.test(trimmed)) return "yes";
  return "other";
}

