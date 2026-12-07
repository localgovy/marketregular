"use server";

import { listVendors } from "@/lib/data/catalog";
import { namedMenuSales } from "@/lib/data/sale-offers";
import { validSaveSlug } from "@/lib/listing-saves";
import { takeCatalogSlot } from "@/lib/mail-limit";
import { savedItemName } from "@/lib/product-saves";
import { savedSaleLookupKey, type SaleOffer } from "@/lib/selling";

const MAX_PAIRS = 200;

export type SavedItemSale = {
  offer: SaleOffer | null;
  priceCents: number | null;
};

function cleanPrice(value: unknown) {
  if (value == null) return null;
  const cents = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(cents) || cents < 0 || cents > 1_000_000) return null;
  return cents;
}

function cleanPairs(
  value: unknown,
): Array<{ vendorSlug: string; name: string; priceCents: number | null }> {
  if (!Array.isArray(value)) return [];
  const pairs: Array<{ vendorSlug: string; name: string; priceCents: number | null }> = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { vendorSlug?: unknown; name?: unknown; priceCents?: unknown };
    if (typeof row.vendorSlug !== "string" || !validSaveSlug(row.vendorSlug)) continue;
    const name = savedItemName(row.name);
    if (!name) continue;
    const priceCents = cleanPrice(row.priceCents);
    const key = savedSaleLookupKey(row.vendorSlug, name, priceCents);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    pairs.push({ vendorSlug: row.vendorSlug, name, priceCents });
    if (pairs.length >= MAX_PAIRS) break;
  }
  return pairs;
}

/** Current buy control for saved item names. The caller does not choose the link. */
export async function menuItemSaleOffers(pairs: unknown): Promise<Record<string, SavedItemSale>> {
  const clean = cleanPairs(pairs);
  if (!clean.length) return {};
  if (!(await takeCatalogSlot())) return {};
  try {
    const vendors = await listVendors();
    const idBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor.id]));
    const sales = await namedMenuSales(
      clean.flatMap((pair) => {
        const vendorId = idBySlug.get(pair.vendorSlug);
        if (!vendorId) return [];
        return [
          {
            vendorId,
            vendorSlug: pair.vendorSlug,
            name: pair.name,
            priceCents: pair.priceCents,
            visibleCents: pair.priceCents,
          },
        ];
      }),
      "saved",
    );
    const out: Record<string, SavedItemSale> = {};
    for (const [key, sale] of sales) out[key] = sale;
    return out;
  } catch (error) {
    console.error("menu item sales", error instanceof Error ? error.message : "failed");
    return {};
  }
}
