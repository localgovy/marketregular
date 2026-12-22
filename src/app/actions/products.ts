"use server";

import {
  MAX_PRODUCT_SEARCH_OFFSET,
  MIN_PRODUCT_SEARCH_CHARS,
  normalizeSearchQuery,
  searchProducts,
} from "@/lib/data/product-search";
import { listProducts, loadCachedCategoryListings } from "@/lib/data/product-list";
import { isCachedCategoryQuery } from "@/lib/products-shop-query";
import { isInjectionProbe } from "@/lib/injection-probe";
import { takeCatalogSlot } from "@/lib/mail-limit";
import type { ProductHit } from "@/lib/product-hits";
import type { ShopProduct } from "@/lib/products-shop";
import { parseShopQuery, type ProductsShopQuery } from "@/lib/products-shop-query";
import { tryAcquireSearchSlot } from "@/lib/search-concurrency";
import { foldSearchText } from "@/lib/search-text";
import { z } from "zod";

const moreSchema = z.object({
  q: z.string().trim().min(MIN_PRODUCT_SEARCH_CHARS).max(80),
  openToday: z.boolean().optional(),
  marketSlug: z.string().max(160).nullable().optional(),
  day: z.number().int().min(0).max(6).nullable().optional(),
  offset: z.number().int().min(0).max(MAX_PRODUCT_SEARCH_OFFSET),
});

export async function moreProducts(input: {
  q: string;
  openToday?: boolean;
  marketSlug?: string | null;
  day?: number | null;
  offset: number;
}): Promise<ProductHit[]> {
  if (isInjectionProbe(input.q) || isInjectionProbe(input.marketSlug)) return [];
  const parsed = moreSchema.safeParse({ ...input, q: normalizeSearchQuery(input.q) });
  if (!parsed.success) return [];
  if (isInjectionProbe(parsed.data.q) || isInjectionProbe(parsed.data.marketSlug)) return [];
  if (foldSearchText(parsed.data.q).length < MIN_PRODUCT_SEARCH_CHARS) return [];
  const releaseConcurrency = tryAcquireSearchSlot();
  if (!releaseConcurrency) return [];
  try {
    if (!(await takeCatalogSlot())) return [];
    return await searchProducts({
      q: parsed.data.q,
      openToday: parsed.data.openToday,
      marketSlug: parsed.data.marketSlug,
      day: parsed.data.day,
      offset: parsed.data.offset,
    });
  } finally {
    releaseConcurrency();
  }
}

export async function listShopProducts(input: {
  query: ProductsShopQuery;
  offset: number;
}): Promise<{
  items: ShopProduct[];
  total: number;
  totalExact: boolean;
  rateLimited: boolean;
  timedOut: boolean;
}> {
  const params = new URLSearchParams();
  const query = parseShopQuery(
    new URLSearchParams({
      q: input.query.q,
      aisle: input.query.aisle,
      market: input.query.market,
      day: input.query.day,
      price: input.query.price,
      diet: input.query.diet.join(","),
      kind: input.query.kind,
      sort: input.query.sort,
      pickup: input.query.pickup ? "1" : "",
      sold: input.query.sold ? "1" : "",
      hasPrice: input.query.hasPrice ? "1" : "",
      hasPhoto: input.query.hasPhoto ? "1" : "",
      open: input.query.openToday ? "1" : "",
    }),
  );
  void params;
  if (isInjectionProbe(query.q) || isInjectionProbe(query.market) || isInjectionProbe(query.aisle)) {
    return { items: [], total: 0, totalExact: true, rateLimited: false, timedOut: false };
  }
  const offset = Number.isFinite(input.offset)
    ? Math.max(0, Math.min(Math.trunc(input.offset), MAX_PRODUCT_SEARCH_OFFSET))
    : 0;
  if (offset === 0 && isCachedCategoryQuery(query)) {
    const listed = await loadCachedCategoryListings(query.aisle, query.sort === "name" ? "name" : "match");
    return { items: listed.items, total: listed.total, totalExact: true, rateLimited: false, timedOut: listed.timedOut };
  }
  const releaseConcurrency = tryAcquireSearchSlot();
  if (!releaseConcurrency) return { items: [], total: 0, totalExact: true, rateLimited: true, timedOut: false };
  try {
    if (!(await takeCatalogSlot())) return { items: [], total: 0, totalExact: true, rateLimited: true, timedOut: false };
    const result = await listProducts(query, offset);
    return {
      items: result.items,
      total: result.total,
      totalExact: result.totalExact,
      rateLimited: false,
      timedOut: result.timedOut,
    };
  } finally {
    releaseConcurrency();
  }
}
