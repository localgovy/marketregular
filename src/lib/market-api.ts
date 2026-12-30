import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import { reservesAtStall } from "@/lib/product-hits";
import { publishesVendorRoster } from "@/lib/vendor-roster";

function json(body: unknown, status = 200, cache?: string) {
  return Response.json(body, { status, headers: cache ? { "cache-control": cache } : undefined });
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SORTS = new Set(["ranked", "name", "low", "high"]);
const MARKET_CACHE = "public, s-maxage=60, stale-while-revalidate=300";

function hidden(slug: string) {
  return !publishesVendorRoster(slug);
}

async function slot(kind: "market_products", key: string) {
  const { createServiceClient } = await import("@/lib/supabase/admin");
  const { clientIp, hashMailKey, checkMailSlot } = await import("@/lib/mail-limit");
  const db = createServiceClient();
  if (!db) return { db: null, state: "error" as const };
  const ip = await clientIp();
  const state = await checkMailSlot(db, kind, [hashMailKey(`${key}:${ip}`)]);
  return { db, state };
}

export async function marketProductsResponse(request: Request, slug: string) {
  if (!SLUG.test(slug) || hidden(slug)) return json({ error: "That market is missing." }, 404);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 80);
  const sort = url.searchParams.get("sort") || "ranked";
  const category = url.searchParams.get("cat");
  if (category && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category)) {
    return json({ error: "That category is not available." }, 400);
  }
  if (!SORTS.has(sort)) return json({ error: "That sort is not available." }, 400);
  const dayRaw = url.searchParams.get("day");
  const day = dayRaw == null || dayRaw === "" || dayRaw === "all" ? null : Number(dayRaw);
  if (day != null && (!Number.isInteger(day) || day < 0 || day > 6)) {
    return json({ error: "That day is not available." }, 400);
  }
  const checked = await slot("market_products", "market-products");
  if (!checked.db) return json({ error: "More products could not be loaded. Try again." }, 503);
  if (checked.state === "limited") return json({ error: "Too many product pages from this connection." }, 429);
  if (checked.state === "error") return json({ error: "More products could not be loaded. Try again." }, 503);
  const { data, error } = await checked.db.rpc("list_market_products", {
    p_market_slug: slug,
    p_vendor_slug: url.searchParams.get("v") || null,
    p_category: category || null,
    p_q: q,
    p_has_photo: url.searchParams.get("photo") === "1",
    p_has_price: url.searchParams.get("price") === "1",
    p_pickup: url.searchParams.get("pickup") === "1",
    p_sort: sort,
    p_after: url.searchParams.get("after") || null,
    p_lim: 24,
    p_day: day,
  });
  if (error) return json({ error: "More products could not be loaded. Try again." }, 503);
  const items = (data ?? []).map((row: Record<string, unknown>) => {
    const alcohol = reservesAtStall(
      typeof row.product_category === "string" ? row.product_category : null,
      row.contains_alcohol === true,
    );
    return {
      id: row.menu_id,
      name: row.item_name,
      category: row.product_category,
      priceCents: alcohol ? null : row.price_cents,
      vendorName: row.vendor_name,
      vendorSlug: row.vendor_slug,
      imageUrl: menuItemPhotoUrl(typeof row.image_url === "string" ? row.image_url : null, String(row.menu_id ?? "")),
      description: row.description,
      canBuy: row.can_buy === true,
      containsAlcohol: alcohol,
      cursor: row.cursor,
    };
  });
  const total = typeof data?.[0]?.total_count === "number" ? data[0].total_count : items.length;
  return json({ items, total }, 200, MARKET_CACHE);
}

export async function marketVendorsResponse(request: Request, slug: string) {
  if (!SLUG.test(slug) || hidden(slug)) return json({ error: "That market is missing." }, 404);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 80);
  const dayRaw = url.searchParams.get("day");
  const day = dayRaw == null || dayRaw === "" || dayRaw === "all" ? null : Number(dayRaw);
  if (day != null && (!Number.isInteger(day) || day < 0 || day > 6)) {
    return json({ error: "That day is not available." }, 400);
  }
  const checked = await slot("market_products", "market-vendors");
  if (!checked.db) return json({ error: "Vendors could not be loaded. Try again." }, 503);
  if (checked.state === "limited") return json({ error: "Too many searches from this connection." }, 429);
  if (checked.state === "error") return json({ error: "Vendors could not be loaded. Try again." }, 503);
  const { data, error } = await checked.db.rpc("search_market_vendors", {
    p_market_slug: slug,
    p_q: q,
    p_category: url.searchParams.get("cat") || null,
    p_day: day,
  });
  if (error) return json({ error: "Vendors could not be loaded. Try again." }, 503);
  type VendorHit = { slug: string; matchCount: number; items: Array<{ id: string; name: string; priceCents: number | null; imageUrl: string | null; canBuy: boolean }> };
  const vendors = new Map<string, VendorHit>();
  for (const row of data ?? []) {
    if (typeof row.vendor_slug !== "string") continue;
    const current: VendorHit = vendors.get(row.vendor_slug) ?? { slug: row.vendor_slug, matchCount: Number(row.match_count ?? 0), items: [] };
    if (typeof row.item_id === "string" && typeof row.item_name === "string") {
      current.items.push({
        id: row.item_id,
        name: row.item_name,
        priceCents: typeof row.price_cents === "number" ? row.price_cents : null,
        imageUrl: menuItemPhotoUrl(typeof row.image_url === "string" ? row.image_url : null, row.item_id),
        canBuy: row.can_buy === true,
      });
    }
    vendors.set(row.vendor_slug, current);
  }
  return json({ vendors: [...vendors.values()] }, 200, MARKET_CACHE);
}
