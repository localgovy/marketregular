import { priceChangeAllowed } from "@/lib/imports/present";
import type { ImportedMenuPrice } from "@/lib/imports/forms";
import type { ImportSnapshot, MarketImportSnapshot, VendorImportSnapshot } from "@/lib/imports/snapshot";

export const IMPORT_DESK_STORAGE_KEY = "mr-import-desk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AppliedPrice = { id: string; priceCents: number; revision: string };

export type DeskEnvelope = { snapshot: ImportSnapshot; writesEnabled: boolean };

export function clearImportDeskStorage() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(IMPORT_DESK_STORAGE_KEY);
  } catch {
    // Private browsing can reject storage. The snapshot is not kept there.
  }
}

export function importFrameHash(snapshot: { kind: "market" | "vendor"; listingId: string }) {
  return `#${snapshot.kind}:${snapshot.listingId.toLowerCase()}`;
}

export function parseImportFrameHash(hash: string): { kind: "market" | "vendor"; listingId: string } | null {
  const match = /^#(market|vendor):([0-9a-f-]{36})$/i.exec(hash);
  if (!match?.[1] || !match[2] || !UUID.test(match[2])) return null;
  return { kind: match[1] === "market" ? "market" : "vendor", listingId: match[2].toLowerCase() };
}

function text(value: unknown, max: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max ? value : null;
}

function vendorSnapshot(value: unknown, listingId: string): VendorImportSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { listingName?: unknown; menu?: unknown };
  const listingName = text(record.listingName, 200);
  if (!listingName || !Array.isArray(record.menu) || record.menu.length > 80) return null;
  const menu = [];
  for (const item of record.menu) {
    if (!item || typeof item !== "object") return null;
    const row = item as {
      id?: unknown;
      name?: unknown;
      priceCents?: unknown;
      forSale?: unknown;
      containsAlcohol?: unknown;
      productCategory?: unknown;
      revision?: unknown;
    };
    if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
    const name = text(row.name, 200);
    if (!name) return null;
    if (!(row.priceCents == null || (typeof row.priceCents === "number" && Number.isInteger(row.priceCents)))) return null;
    if (typeof row.forSale !== "boolean" || typeof row.containsAlcohol !== "boolean") return null;
    if (!(row.productCategory == null || typeof row.productCategory === "string")) return null;
    if (typeof row.revision !== "string" || !/^[a-f0-9]{32}$/.test(row.revision)) return null;
    menu.push({
      id: row.id.toLowerCase(),
      name,
      priceCents: typeof row.priceCents === "number" ? row.priceCents : null,
      forSale: row.forSale,
      containsAlcohol: row.containsAlcohol,
      productCategory: typeof row.productCategory === "string" ? row.productCategory : null,
      revision: row.revision,
    });
  }
  return { kind: "vendor", listingId, listingName, menu };
}

function marketSnapshot(value: unknown, listingId: string): MarketImportSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { listingName?: unknown; openDays?: unknown; roster?: unknown };
  const listingName = text(record.listingName, 200);
  if (!listingName || !Array.isArray(record.openDays) || !Array.isArray(record.roster) || record.roster.length > 500) return null;
  const openDays = record.openDays.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6);
  if (openDays.length !== record.openDays.length) return null;
  const roster = [];
  for (const stall of record.roster) {
    if (!stall || typeof stall !== "object") return null;
    const row = stall as { id?: unknown; name?: unknown; stall?: unknown; days?: unknown };
    if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
    const name = text(row.name, 200);
    if (!name) return null;
    if (!(row.stall == null || typeof row.stall === "string")) return null;
    if (!Array.isArray(row.days)) return null;
    const days = row.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6);
    if (days.length !== row.days.length) return null;
    roster.push({ id: row.id.toLowerCase(), name, stall: typeof row.stall === "string" ? row.stall : null, days });
  }
  return { kind: "market", listingId, listingName, openDays, roster };
}

/** Ignore a snapshot that is not the listing this frame was opened for. */
export function parseDeskMessage(data: unknown, hash: string): DeskEnvelope | null {
  const frame = parseImportFrameHash(hash);
  if (!frame || !data || typeof data !== "object") return null;
  const record = data as { type?: unknown; snapshot?: unknown; writesEnabled?: unknown };
  if (record.type !== "mr-import-snapshot") return null;
  const snapshot = frame.kind === "vendor"
    ? vendorSnapshot(record.snapshot, frame.listingId)
    : marketSnapshot(record.snapshot, frame.listingId);
  if (!snapshot) return null;
  const sentId = (record.snapshot as { listingId?: unknown } | null)?.listingId;
  if (typeof sentId !== "string" || sentId.toLowerCase() !== frame.listingId) return null;
  return { snapshot, writesEnabled: record.writesEnabled === true };
}

export function sameFrame(event: { origin: string; source: unknown }, expected: { origin: string; source: unknown }) {
  return event.origin === expected.origin && event.source === expected.source;
}

/** Prices the open menu can show. Sale and alcohol items, and unknown ids, are dropped. */
export function pricesForSnapshot(snapshot: ImportSnapshot, items: readonly AppliedPrice[]) {
  if (snapshot.kind !== "vendor") return [];
  const menu = new Map(snapshot.menu.map((item) => [item.id.toLowerCase(), item]));
  const accepted: AppliedPrice[] = [];
  for (const item of items) {
    const row = menu.get(item.id.toLowerCase());
    if (!row || !priceChangeAllowed(row)) continue;
    if (!Number.isInteger(item.priceCents) || item.priceCents < 1 || item.priceCents > 1_000_000) continue;
    if (!/^[a-f0-9]{32}$/.test(item.revision)) continue;
    accepted.push({ id: row.id, priceCents: item.priceCents, revision: item.revision });
  }
  return accepted;
}

/** Apply an optimistic change only to the same revision the user checked. */
export function menuOverlaysForSnapshot(snapshot: ImportSnapshot, items: readonly unknown[]): ImportedMenuPrice[] {
  if (snapshot.kind !== "vendor") return [];
  const menu = new Map(snapshot.menu.map((item) => [item.id.toLowerCase(), item.revision]));
  const candidates = new Map<string, ImportedMenuPrice>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<ImportedMenuPrice>;
    if (typeof row.id !== "string" || typeof row.priceCents !== "number" || typeof row.revision !== "string") continue;
    const id = row.id.toLowerCase();
    const baseRevision = menu.get(id);
    if (!baseRevision || baseRevision !== row.baseRevision) continue;
    candidates.set(id, { id, priceCents: row.priceCents, revision: row.revision, baseRevision });
  }
  return pricesForSnapshot(snapshot, [...candidates.values()]).map((item) => ({
    ...item, baseRevision: candidates.get(item.id)!.baseRevision,
  }));
}

export function snapshotWithImportedPrices(snapshot: ImportSnapshot, items: readonly ImportedMenuPrice[]): ImportSnapshot {
  if (snapshot.kind !== "vendor" || !items.length) return snapshot;
  const overlays = new Map(menuOverlaysForSnapshot(snapshot, items).map((item) => [item.id, item]));
  return {
    ...snapshot,
    menu: snapshot.menu.map((item) => {
      const next = overlays.get(item.id);
      return next ? { ...item, priceCents: next.priceCents, revision: next.revision } : item;
    }),
  };
}
