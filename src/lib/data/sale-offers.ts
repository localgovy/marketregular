import "server-only";

import { chunkIds } from "@/lib/data/id-chunks";
import { menuItemPhotoPairKey } from "@/lib/menu-item-photo-match";
import { visiblePriceCents } from "@/lib/product-hits";
import {
  menuSaleLookupKey,
  pickNamedSale,
  saleOffer,
  savedSaleLookupKey,
  VENDOR_SALES_OPEN,
  type SaleOffer,
} from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";

const SALE_COLUMNS =
  "id, vendor_id, name, price_cents, product_category, contains_alcohol, can_buy";
const SALE_COLUMNS_BARE = "id, vendor_id, name, price_cents, product_category";

export type NamedMenuSale = {
  offer: SaleOffer | null;
  priceCents: number | null;
};

type MenuSaleRow = {
  id?: string;
  vendor_id?: string;
  name?: string;
  price_cents?: number | null;
  product_category?: string | null;
  contains_alcohol?: boolean | null;
  can_buy?: boolean | null;
};

type SalePair = {
  vendorId: string;
  vendorSlug: string;
  name: string;
  /** Price stored on the menu line. */
  priceCents: number | null;
  /** Price already shown to the shopper. Alcohol is null. */
  visibleCents: number | null;
};

export function menuSaleKey(vendorSlug: string, name: string) {
  return `${vendorSlug}\n${name}`;
}

function cardSalesOpen() {
  return VENDOR_SALES_OPEN && stripeChargesConfigured();
}

function rowSale(row: MenuSaleRow, vendorSlug: string, open: boolean) {
  if (typeof row.id !== "string" || typeof row.name !== "string") return null;
  const category = typeof row.product_category === "string" ? row.product_category : null;
  const containsAlcohol = row.contains_alcohol === true;
  const rawCents = typeof row.price_cents === "number" ? row.price_cents : null;
  return {
    offer: saleOffer({
      id: row.id,
      vendorSlug,
      canBuy: row.can_buy === true,
      category,
      containsAlcohol,
      priceCents: rawCents,
      cardSalesOpen: open,
    }),
    rawCents,
    priceCents: visiblePriceCents(category, rawCents, containsAlcohol),
  };
}

async function saleColumnList() {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const full = await supabase.from("published_menus").select(SALE_COLUMNS).limit(1);
  if (!full.error) return SALE_COLUMNS;
  const message = (full.error.message ?? "").toLowerCase();
  if (!message.includes("contains_alcohol") && !message.includes("can_buy")) return null;
  const bare = await supabase.from("published_menus").select(SALE_COLUMNS_BARE).limit(1);
  if (bare.error) return null;
  return SALE_COLUMNS_BARE;
}

async function readMenus(vendorIds: string[], names: string[] | null) {
  const supabase = createServiceClient();
  const columns = await saleColumnList();
  const rows: MenuSaleRow[] = [];
  if (!supabase || !columns || !vendorIds.length) return { rows, complete: false };
  let complete = true;
  for (const slice of chunkIds(vendorIds, 40)) {
    for (let from = 0; from < 8000; from += 1000) {
      let query = supabase
        .from("published_menus")
        .select(columns)
        .in("vendor_id", slice)
        .order("id")
        .range(from, from + 999);
      if (names?.length) query = query.in("name", names);
      let { data, error } = await query;
      if (error && names?.length) {
        const retry = await supabase
          .from("published_menus")
          .select(columns)
          .in("vendor_id", slice)
          .order("id")
          .range(from, from + 999);
        data = retry.data;
        error = retry.error;
      }
      if (error) {
        console.error("sale offers", error.message);
        return { rows, complete: false };
      }
      const batch = (data ?? []) as MenuSaleRow[];
      rows.push(...batch);
      if (batch.length < 1000) break;
      if (from + 1000 === 8000) complete = false;
    }
  }
  return { rows, complete };
}

function saleResultKey(pair: SalePair, match: "exact" | "saved") {
  if (match === "saved") return savedSaleLookupKey(pair.vendorSlug, pair.name, pair.priceCents);
  if (!pair.name) return null;
  return menuSaleLookupKey(pair.vendorSlug, pair.name, pair.priceCents);
}

function rowGroupKey(vendorSlug: string, name: string, match: "exact" | "saved") {
  if (match === "saved") return menuItemPhotoPairKey(vendorSlug, name);
  return menuSaleKey(vendorSlug, name);
}

/**
 * Live buy control for menu lines the caller already named.
 * Exact keeps the stored name. Saved matches the truncated name a product save stores.
 * The same name at two prices stays two lines. Only a complete saved lookup can
 * establish a unique name for a display-price refresh.
 */
export async function namedMenuSales(
  pairs: readonly SalePair[],
  match: "exact" | "saved" = "exact",
): Promise<Map<string, NamedMenuSale>> {
  const map = new Map<string, NamedMenuSale>();
  const wanted: Array<{ key: string; pair: SalePair }> = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    if (!pair.vendorId || !pair.vendorSlug) continue;
    const key = saleResultKey(pair, match);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    wanted.push({ key, pair });
  }
  if (!wanted.length) return map;
  const open = cardSalesOpen();
  for (const chunk of chunkIds(wanted, 40)) {
    const vendorSlugById = new Map(chunk.map(({ pair }) => [pair.vendorId, pair.vendorSlug]));
    const names = match === "exact" ? [...new Set(chunk.map(({ pair }) => pair.name))] : null;
    const { rows, complete } = await readMenus([...vendorSlugById.keys()], names);
    rows.sort((a, b) => (a.id ?? "").localeCompare(b.id ?? ""));
    const grouped = new Map<string, NonNullable<ReturnType<typeof rowSale>>[]>();
    for (const row of rows) {
      if (typeof row.vendor_id !== "string" || typeof row.name !== "string") continue;
      const vendorSlug = vendorSlugById.get(row.vendor_id);
      if (!vendorSlug) continue;
      const groupKey = rowGroupKey(vendorSlug, row.name, match);
      const sale = rowSale(row, vendorSlug, open);
      if (!groupKey || !sale) continue;
      const list = grouped.get(groupKey) ?? [];
      list.push(sale);
      grouped.set(groupKey, list);
    }
    for (const { key, pair } of chunk) {
      const groupKey = rowGroupKey(pair.vendorSlug, pair.name, match);
      const group = groupKey ? grouped.get(groupKey) : undefined;
      if (!group?.length) continue;
      const picked = pickNamedSale(
        group.map((sale) => ({
          priceCents: sale.rawCents,
          visibleCents: sale.priceCents,
          offer: sale.offer,
        })),
        { priceCents: pair.priceCents, visibleCents: pair.visibleCents },
        complete ? match : "exact",
      );
      if (picked) map.set(key, picked);
    }
  }
  return map;
}
