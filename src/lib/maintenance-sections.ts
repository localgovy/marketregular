import type { ListingUpkeep } from "@/types/database";

export type MaintenanceKind = "vendor" | "market";

export type MaintenanceSection = {
  key: string;
  label: string;
  kinds: readonly MaintenanceKind[];
};

/** Stable keys. Labels are the words an owner and admin both see. */
export const MAINTENANCE_SECTIONS: readonly MaintenanceSection[] = [
  { key: "about", label: "About", kinds: ["vendor", "market"] },
  { key: "logo", label: "Logo", kinds: ["vendor", "market"] },
  { key: "contact", label: "Phone and email", kinds: ["vendor", "market"] },
  { key: "links", label: "Website and socials", kinds: ["vendor", "market"] },
  { key: "tags", label: "Tags", kinds: ["vendor", "market"] },
  { key: "menu", label: "Menu", kinds: ["vendor"] },
  { key: "halls", label: "Markets", kinds: ["vendor"] },
  { key: "place", label: "Place", kinds: ["market"] },
  { key: "hours", label: "Hours", kinds: ["market"] },
  { key: "roster", label: "Vendors", kinds: ["market"] },
];

export type VendorMaintenanceFields = {
  about: string | null;
  logo_url: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  instagram: string | null;
  tiktok: string | null;
  facebook: string | null;
  tags: string[];
};

export type MarketMaintenanceFields = VendorMaintenanceFields & {
  address: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
};

export type MaintenanceListing = {
  id: string;
  name: string;
  maintenance_opt_outs: readonly string[];
};

export function sectionsFor(kind: MaintenanceKind) {
  return MAINTENANCE_SECTIONS.filter((section) => section.kinds.includes(kind));
}

function everyKey(kind: MaintenanceKind) {
  return sectionsFor(kind).map((section) => section.key);
}

/** No keys is marketregular, every key is manual, and a subset is sections. */
export function upkeepFromOptOuts(kind: MaintenanceKind, optOuts: readonly string[]): ListingUpkeep {
  const keys = readOptOuts(kind, optOuts);
  if (!keys.length) return "marketregular";
  const every = everyKey(kind);
  return every.every((key) => keys.includes(key)) ? "manual" : "sections";
}

/**
 * Manual holds every key and marketregular holds none.
 * A section choice keeps the picked keys, in section order.
 * None of those keys is marketregular. Every key is manual.
 */
export function optOutsForUpkeep(kind: MaintenanceKind, upkeep: ListingUpkeep, picked: readonly string[] = []) {
  if (upkeep === "manual") return everyKey(kind);
  if (upkeep === "marketregular") return [];
  const keys = readOptOuts(kind, picked);
  const every = everyKey(kind);
  if (!keys.length) return [];
  if (every.every((key) => keys.includes(key))) return every;
  return every.filter((key) => keys.includes(key));
}

export function readUpkeep(value: unknown): ListingUpkeep | null {
  return value === "marketregular" || value === "manual" || value === "sections" ? value : null;
}

/** Drop unknown keys and repeats. A stored list can be shown even if a key was retired. */
export function readOptOuts(kind: MaintenanceKind, value: unknown) {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(sectionsFor(kind).map((section) => section.key));
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !allowed.has(item) || out.includes(item)) continue;
    out.push(item);
  }
  return out;
}

function sameSections(left: readonly string[], right: readonly string[]) {
  if (left.length !== right.length) return false;
  const keys = new Set(right);
  return left.every((key) => keys.has(key));
}

type UpkeepChoice = {
  upkeep: ListingUpkeep;
  sections: readonly string[];
};

function choiceFor(kind: MaintenanceKind, upkeep: ListingUpkeep, sections: readonly string[]): UpkeepChoice {
  const keys = optOutsForUpkeep(kind, upkeep, sections);
  return { upkeep: upkeepFromOptOuts(kind, keys), sections: keys };
}

function sameChoice(left: UpkeepChoice, right: UpkeepChoice) {
  return left.upkeep === right.upkeep && sameSections(left.sections, right.sections);
}

/**
 * Write the submitted choice when the form still matches the row.
 * A stale form keeps the row, unless the desk checked the override.
 * Changing the choice on a stale form asks for a reload.
 * `loaded` null means the form did not remember what it showed.
 */
export function nextUpkeep(input: {
  kind: MaintenanceKind;
  current: readonly string[];
  loaded: { upkeep: ListingUpkeep; sections: readonly string[] } | null;
  submitted: { upkeep: ListingUpkeep; sections: readonly string[] };
  override: boolean;
}): { write: readonly string[] } | { keep: true } | { reload: true } {
  const submitted = choiceFor(input.kind, input.submitted.upkeep, input.submitted.sections);
  if (input.loaded == null) {
    return input.override ? { write: submitted.sections } : { keep: true };
  }
  const current = choiceFor(input.kind, upkeepFromOptOuts(input.kind, input.current), input.current);
  const loaded = choiceFor(input.kind, input.loaded.upkeep, input.loaded.sections);
  if (sameChoice(current, loaded)) return { write: submitted.sections };
  if (input.override) return { write: submitted.sections };
  if (!sameChoice(submitted, loaded)) return { reload: true };
  return { keep: true };
}

function sameText(current: string | null, next: string | null) {
  return (current ?? "") === (next ?? "");
}

function sameTags(current: readonly string[], next: readonly string[]) {
  return current.length === next.length && current.every((tag, index) => tag === next[index]);
}

function sameCoord(current: number | null, next: number | null) {
  if (current == null || next == null) return current == null && next == null;
  return current === next;
}

function sharedTouches(current: VendorMaintenanceFields, next: VendorMaintenanceFields) {
  const touched: string[] = [];
  if (!sameText(current.about, next.about)) touched.push("about");
  if (!sameText(current.logo_url, next.logo_url)) touched.push("logo");
  if (!sameText(current.phone, next.phone) || !sameText(current.email, next.email)) touched.push("contact");
  if (
    !sameText(current.website, next.website) ||
    !sameText(current.instagram, next.instagram) ||
    !sameText(current.tiktok, next.tiktok) ||
    !sameText(current.facebook, next.facebook)
  ) {
    touched.push("links");
  }
  if (!sameTags(current.tags, next.tags)) touched.push("tags");
  return touched;
}

export function touchedVendorSections(current: VendorMaintenanceFields, next: VendorMaintenanceFields) {
  return sharedTouches(current, next);
}

export function touchedMarketSections(current: MarketMaintenanceFields, next: MarketMaintenanceFields) {
  const touched = sharedTouches(current, next);
  if (
    !sameText(current.address, next.address) ||
    !sameText(current.city, next.city) ||
    !sameText(current.province, next.province) ||
    !sameText(current.postal_code, next.postal_code) ||
    !sameCoord(current.lat, next.lat) ||
    !sameCoord(current.lng, next.lng)
  ) {
    touched.push("place");
  }
  return touched;
}

export function labelsFor(kind: MaintenanceKind, keys: readonly string[]) {
  const wanted = new Set(keys);
  return sectionsFor(kind)
    .filter((section) => wanted.has(section.key))
    .map((section) => section.label);
}

function joinLabels(labels: readonly string[]) {
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

function staysSentence(labels: readonly string[], noun: "vendor" | "market") {
  const stay = labels.length === 1 ? "stays" : "stay";
  return `${joinLabels(labels)} ${stay} with this ${noun}`;
}

export function maintenanceBlockMessage(groups: { labels: readonly string[]; noun: "vendor" | "market" }[]) {
  const sentences = groups
    .filter((group) => group.labels.length > 0)
    .map((group) => staysSentence(group.labels, group.noun));
  if (!sentences.length) return null;
  const count = groups.reduce((sum, group) => sum + group.labels.length, 0);
  const them = count === 1 ? "it" : "them";
  return `${sentences.join(". ")}. Check Save these sections anyway to change ${them}.`;
}

function listingsFor(kind: MaintenanceKind, rows: readonly MaintenanceListing[], upkeep: ListingUpkeep) {
  return rows
    .filter((row) => upkeepFromOptOuts(kind, readOptOuts(kind, row.maintenance_opt_outs)) === upkeep)
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export function manualListings(kind: MaintenanceKind, rows: readonly MaintenanceListing[]) {
  return listingsFor(kind, rows, "manual");
}

export function sectionListings(kind: MaintenanceKind, rows: readonly MaintenanceListing[]) {
  return listingsFor(kind, rows, "sections").map((row) => ({
    ...row,
    labels: labelsFor(kind, readOptOuts(kind, row.maintenance_opt_outs)),
  }));
}
