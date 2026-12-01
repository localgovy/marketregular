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

/** Any stored key means manual. Rows saved before the switch may hold only some keys. */
export function upkeepFromOptOuts(optOuts: readonly string[]): ListingUpkeep {
  return optOuts.length ? "manual" : "marketregular";
}

/** Manual holds every key, so a check on one section agrees with the switch. */
export function optOutsForUpkeep(kind: MaintenanceKind, upkeep: ListingUpkeep) {
  return upkeep === "manual" ? sectionsFor(kind).map((section) => section.key) : [];
}

export function readUpkeep(value: unknown): ListingUpkeep | null {
  return value === "marketregular" || value === "manual" ? value : null;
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

/**
 * Write the submitted switch when the form still matches the row.
 * A stale form keeps the row, unless the desk checked the override.
 * Changing the switch on a stale form asks for a reload.
 * `loaded` null means the form did not remember what it showed.
 */
export function nextUpkeep(input: {
  current: ListingUpkeep;
  loaded: ListingUpkeep | null;
  submitted: ListingUpkeep;
  override: boolean;
}): { write: ListingUpkeep } | { keep: true } | { reload: true } {
  if (input.loaded == null) {
    return input.override ? { write: input.submitted } : { keep: true };
  }
  if (input.current === input.loaded) return { write: input.submitted };
  if (input.override) return { write: input.submitted };
  if (input.submitted !== input.loaded) return { reload: true };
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

export function manualListings(kind: MaintenanceKind, rows: readonly MaintenanceListing[]) {
  return rows
    .filter((row) => upkeepFromOptOuts(readOptOuts(kind, row.maintenance_opt_outs)) === "manual")
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}
