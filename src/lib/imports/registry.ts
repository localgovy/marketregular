export const IMPORT_KINDS = ["market", "vendor", "hours", "roster", "stalls", "menu"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

const profile = {
  name: ["business name", "nom du commerce", "public name"],
  about: ["public bio", "public description", "about us", "description publique"],
  website: ["website", "site web", "public website", "web address", "site address"],
  instagram: ["instagram", "instagram handle"],
  facebook: ["facebook"],
  tiktok: ["tiktok"],
};

const attendance = {
  stall: ["booth", "stall", "booth number", "booth no", "kiosque", "stall number", "table number"],
  days: ["confirmed weekdays", "recurring days", "jours confirmes", "market day", "days attending", "jours"],
};

/**
 * Exact folded labels from the companion examples. A near miss stays unmapped.
 * Do not treat this list as a privacy filter.
 */
export const DESTINATIONS: Record<ImportKind, Record<string, readonly string[]>> = {
  market: { ...profile, name: ["market name", "nom du marche", "public name"] },
  vendor: profile,
  hours: {
    weekday: ["weekday", "jour de la semaine"],
    opens: ["opens", "opening time", "ouverture"],
    closes: ["closes", "closing time", "fermeture"],
    start: ["season start"],
    end: ["season end"],
  },
  roster: {
    ...attendance,
    vendorCandidate: [
      "business name",
      "vendor name",
      "nom du commerce",
      "farm name",
      "producer",
      "producer name",
      "vendor",
      "nom de la ferme",
      "nom du vendeur",
      "nom du producteur",
    ],
    statusFilter: ["application status", "decision", "status", "statut", "statut de la demande"],
  },
  stalls: {
    ...attendance,
    marketCandidate: ["market name", "nom du marche"],
  },
  menu: {
    item: ["product name", "item name", "nom du produit", "product", "item", "produit", "title"],
    section: ["menu section", "section", "category", "categorie"],
    description: ["item description", "product description"],
    season: ["season"],
    variantHint: ["variation name", "size", "format", "taille", "variant", "variation", "pack size", "weight", "option1 value", "option 1 value"],
    sourceKey: ["sku", "item code"],
    retail: [
      "retail price cad",
      "market retail cad",
      "prix de detail cad",
      "retail price",
      "selling price",
      "variant price",
      "prix de vente",
    ],
  },
};

export const INTERNAL_FIELDS = new Set([
  "sourceKey",
  "statusFilter",
  "variantHint",
  "vendorCandidate",
  "marketCandidate",
]);

export const GUARDED_FIELDS = new Set([
  "retail",
  "days",
  "stall",
  "weekday",
  "opens",
  "closes",
  "start",
  "end",
  "name",
]);

/** Header words that stay skipped and cannot be assigned. */
export const HARD_HEADER =
  /\b(?:internal|private|contact|bank|sin|password|insurance|email|e mail|phone|telephone|courriel|assurance|cost|wholesale|margin|payment|deposit|applicant|applicants|customer|payroll|emergency|confidential|personal|cout|quantity|inventory|sellable|for sale|pickup|delivery|stock|preorder|token|stripe|allergen|alcohol|dietary|gluten|preferred dates|fee|claim|claimed|claimed by)\b/;

/** Skipped until the owner assigns them. */
export const SOFT_HEADER = /\b(?:notes|address|adresse|owner|hst|tax|registration|paid)\b/;

/** Labels that can find a header row without binding a field. */
export const HEADER_CANDIDATES = [
  "price",
  "prix",
  "cad",
  "unit price",
  "prix unitaire",
  "name",
  "nom",
  "owner",
  "description",
  "option1 value",
  "option 1 value",
  "day",
  "space",
] as const;

export const ACCEPTED_STATUS = [
  "accepted",
  "approved",
  "confirmed",
  "accepte",
  "approuve",
  "acceptee",
  "approuvee",
  "confirme",
  "confirmee",
] as const;

export const EXCLUDED_STATUS = [
  "rejected",
  "declined",
  "waitlist",
  "waitlisted",
  "pending",
  "withdrawn",
  "refuse",
  "en attente",
  "rejete",
  "rejetee",
  "refusee",
  "retire",
  "retiree",
  "liste d attente",
  "wait list",
  "waiting list",
  "on waitlist",
] as const;

export const APPLICATION_HINT =
  /\b(?:application|preferred dates|dates preferees|fee|frais|applicant|applicants|insurance|assurance|emergency|registration|paid|deposit|waitlist)\b/;

export const STATUS_LIKE = /\b(?:status|statut|decision|eligibilite|eligibility)\b/;

export function fieldsFor(kind: ImportKind) {
  return Object.keys(DESTINATIONS[kind]);
}

export function fieldAction(field: string) {
  if (INTERNAL_FIELDS.has(field)) return "match-only" as const;
  if (GUARDED_FIELDS.has(field)) return "review" as const;
  return "suggest" as const;
}
