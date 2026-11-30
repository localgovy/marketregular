import "server-only";

// Registers the directory loader the build snapshot calls. The import itself does not query.
import "@/lib/data/catalog";
import { buildAgentCatalog, toCatalogItem, type AgentCatalogResult, type AgentCatalogVendor } from "@/lib/agent-catalog";
import { SITE_URL } from "@/lib/constants";
import { isProductionBuild, requireBuildSnapshot, type BuildSnapshot } from "@/lib/data/build-snapshot";

const HEADING = "# MarketRegular catalog\nPublished vendors and the items they sell.\n";

export function agentCatalogResponse(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "public, max-age=86400",
    },
  });
}

function vendorsFromSnapshot(snap: BuildSnapshot): AgentCatalogVendor[] {
  const markets = new Map(
    snap
      .records()
      .markets.filter((market) => market.status === "published")
      .map((market) => [market.id, market]),
  );
  const vendors: AgentCatalogVendor[] = [];
  for (const vendor of snap.records().vendors) {
    if (vendor.status !== "published" || !vendor.name?.trim() || !vendor.slug?.trim()) continue;
    const seen = new Set<string>();
    const halls: { name: string; slug: string }[] = [];
    for (const link of snap.linksForVendor(vendor.id)) {
      const market = markets.get(link.market_id);
      if (!market || seen.has(market.slug)) continue;
      seen.add(market.slug);
      halls.push({ name: market.name, slug: market.slug });
    }
    halls.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
    const items = snap
      .menusForVendor(vendor.id)
      .filter((item) => item.name?.trim())
      .map((item) => toCatalogItem(item.name, item.product_category, item.price_cents))
      .sort((a, b) => a.name.localeCompare(b.name) || a.category?.localeCompare(b.category ?? "") || 0);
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

async function loadVendors(): Promise<AgentCatalogVendor[]> {
  if (isProductionBuild()) {
    const snap = await requireBuildSnapshot();
    if (!snap) return [];
    return vendorsFromSnapshot(snap);
  }
  // Dev only. The production bundle drops this import, so a live server never reads the seed
  // and never opens a directory connection for this route.
  if (process.env.NODE_ENV !== "production") {
    const { localCatalogVendors } = await import("@/lib/agent-catalog-local");
    return localCatalogVendors();
  }
  return [];
}

let pending: Promise<AgentCatalogResult> | null = null;

export function loadAgentCatalogDocument(): Promise<AgentCatalogResult> {
  pending ??= loadDocument();
  return pending;
}

async function loadDocument(): Promise<AgentCatalogResult> {
  try {
    const vendors = await loadVendors();
    const doc = buildAgentCatalog(vendors, SITE_URL);
    if (doc.droppedAbout || doc.withheldItems) {
      console.warn("agent catalog", {
        bytes: doc.bytes,
        parts: doc.parts.length,
        droppedAbout: doc.droppedAbout,
        withheldItems: doc.withheldItems,
      });
    }
    return doc;
  } catch (error) {
    console.warn("agent catalog skipped", error instanceof Error ? error.message : "failed");
    return {
      index: HEADING,
      parts: [],
      droppedAbout: false,
      withheldItems: false,
      bytes: new TextEncoder().encode(HEADING).length,
    };
  }
}
