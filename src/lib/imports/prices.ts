import { savedItemName } from "@/lib/product-saves";
import { foldLabel, menuMatchKey } from "@/lib/imports/normalize";

export type MenuIdentity = {
  id: string;
  name: string;
  priceCents: number | null;
  forSale: boolean;
  containsAlcohol: boolean;
  productCategory: string | null;
};

/** A first price, or a move to at least 10× or at most one-tenth, needs its own confirmation. */
export function extremePriceChange(currentCents: number | null, nextCents: number) {
  if (!Number.isInteger(nextCents)) return true;
  if (currentCents == null || currentCents < 1) return true;
  return nextCents >= currentCents * 10 || nextCents * 10 <= currentCents;
}

export function savedFold(name: string) {
  const saved = savedItemName(name);
  return saved ? foldLabel(saved) : "";
}

/** Same name, or names that become the same saved name at 120 characters. */
export function heldMenuIds(records: readonly { id: string; name: string }[]) {
  const held = new Set<string>();
  const groups = new Map<string, string[]>();
  const add = (key: string, id: string) => {
    if (!key) return;
    const list = groups.get(key) ?? [];
    list.push(id);
    groups.set(key, list);
  };
  for (const record of records) {
    add(`exact:${foldLabel(record.name)}`, record.id);
    add(`saved:${savedFold(record.name)}`, record.id);
    add(`match:${menuMatchKey(record.name)}`, record.id);
  }
  for (const ids of groups.values()) {
    if (new Set(ids).size < 2) continue;
    for (const id of ids) held.add(id);
  }
  return held;
}

export function menuProtected(record: { forSale: boolean; containsAlcohol: boolean; productCategory: string | null }) {
  return record.forSale || record.containsAlcohol || foldLabel(record.productCategory ?? "") === "alcohol";
}
