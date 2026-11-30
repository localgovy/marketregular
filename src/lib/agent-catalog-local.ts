import {
  menusFor,
  seedMarketVendors,
  seedMarkets,
  seedVendors,
  toPublicMarket,
  toPublicVendor,
} from "@/data/directory";
import { toCatalogItem, type AgentCatalogVendor } from "@/lib/agent-catalog";

/** Bundled seed for local dev. Production reads the build snapshot instead. */
export function localCatalogVendors(): AgentCatalogVendor[] {
  const markets = new Map(
    seedMarkets.map(toPublicMarket).filter((market) => market.status === "published").map((market) => [market.id, market]),
  );
  const hallsByVendor = new Map<string, { name: string; slug: string }[]>();
  for (const link of seedMarketVendors) {
    const market = markets.get(link.market_id);
    if (!market) continue;
    const list = hallsByVendor.get(link.vendor_id) ?? [];
    if (!list.some((hall) => hall.slug === market.slug)) {
      list.push({ name: market.name, slug: market.slug });
    }
    hallsByVendor.set(link.vendor_id, list);
  }

  const vendors: AgentCatalogVendor[] = [];
  for (const seed of seedVendors) {
    const vendor = toPublicVendor(seed);
    if (vendor.status !== "published" || !vendor.name.trim() || !vendor.slug.trim()) continue;
    const halls = [...(hallsByVendor.get(vendor.id) ?? [])].sort(
      (a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug),
    );
    const items = menusFor(vendor.id)
      .filter((item) => item.name.trim())
      .map((item) => toCatalogItem(item.name, item.product_category, item.price_cents))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!halls.length && !items.length) continue;
    vendors.push({
      name: vendor.name,
      slug: vendor.slug,
      about: vendor.about?.trim() || null,
      markets: halls,
      items,
    });
  }
  return vendors;
}
