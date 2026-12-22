import type { MenuIdentity } from "@/lib/imports/prices";
import { extremePriceChange, heldMenuIds, menuProtected } from "@/lib/imports/prices";
import { menuRevision } from "@/lib/imports/server/hashes";

export type ComparedPrice = {
  id: string;
  revision: string;
  priceCents: number;
  currentCents: number | null;
  changed: boolean;
  confirmExtreme: boolean;
};

export function compareOwnedPrices(input: {
  rows: readonly MenuIdentity[];
  items: readonly { id: string; revision: string; priceCents: number; confirmExtreme?: boolean }[];
}) {
  const byId = new Map(input.rows.map((row) => [row.id.toLowerCase(), row]));
  const held = heldMenuIds(input.rows);
  const seen = new Set<string>();
  const items: ComparedPrice[] = [];
  for (const item of input.items) {
    const id = item.id.toLowerCase();
    if (seen.has(id)) return { ok: false as const, error: "Choose each item once." };
    seen.add(id);
    const row = byId.get(id);
    if (!row || menuRevision(row) !== item.revision) {
      return { ok: false as const, error: "Reload this menu and try again." };
    }
    if (menuProtected(row) || held.has(row.id)) {
      return { ok: false as const, error: "That item has to be edited on its own." };
    }
    if (!Number.isInteger(item.priceCents) || item.priceCents < 1 || item.priceCents > 1_000_000) {
      return { ok: false as const, error: "That price is not allowed." };
    }
    const confirmExtreme = item.confirmExtreme === true;
    if (extremePriceChange(row.priceCents, item.priceCents) && !confirmExtreme) {
      return { ok: false as const, error: "Confirm this price change." };
    }
    items.push({
      id: row.id,
      revision: item.revision,
      priceCents: item.priceCents,
      currentCents: row.priceCents,
      changed: row.priceCents !== item.priceCents,
      confirmExtreme,
    });
  }
  return { ok: true as const, items };
}

export function importedVendorPaths(vendorId: string, slug: string | null) {
  return [`/vendor/${vendorId}`, ...(slug ? [`/vendors/${slug}`] : [])];
}
