import { visiblePriceCents } from "@/lib/product-hits";
import { PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";

/** One response stays under the platform body cap with room to spare. */
export const AGENT_CATALOG_BYTE_CAP = 3 * 1024 * 1024;

/** Extra static parts, cut from memory at build time. Never a page per vendor. */
export const AGENT_CATALOG_MAX_PARTS = 4;

export type AgentCatalogMarket = { name: string; slug: string };

export type AgentCatalogItem = {
  name: string;
  priceCents: number | null;
  category: string | null;
};

export type AgentCatalogVendor = {
  name: string;
  slug: string;
  about: string | null;
  markets: AgentCatalogMarket[];
  items: AgentCatalogItem[];
};

export type AgentCatalogResult = {
  index: string;
  parts: string[];
  droppedAbout: boolean;
  withheldItems: boolean;
  bytes: number;
};

const HEADING = "# MarketRegular catalog\nPublished vendors and the items they sell.\n";

function utf8Length(value: string) {
  return new TextEncoder().encode(value).length;
}

function singleLine(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function formatPrice(cents: number) {
  return "$" + (cents / 100).toFixed(2);
}

function itemLine(item: AgentCatalogItem) {
  const bits = [singleLine(item.name)];
  if (item.priceCents != null) bits.push(formatPrice(item.priceCents));
  if (item.category) bits.push(singleLine(item.category));
  return bits.join(" — ");
}

function vendorUrl(origin: string, slug: string) {
  return `${origin}/vendors/${encodeURIComponent(slug)}`;
}

function marketUrl(origin: string, slug: string) {
  return `${origin}/markets/${encodeURIComponent(slug)}`;
}

function renderVendors(
  vendors: readonly AgentCatalogVendor[],
  origin: string,
  flags: { about: boolean; items: boolean },
) {
  if (!vendors.length) return HEADING;
  const lines = [HEADING.trimEnd(), ""];
  for (const vendor of vendors) {
    lines.push(`# ${singleLine(vendor.name)}`);
    const about = vendor.about?.trim();
    if (flags.about && about) lines.push(about);
    for (const market of vendor.markets) {
      lines.push(`- Markets: ${singleLine(market.name)} ${marketUrl(origin, market.slug)}`);
    }
    if (flags.items) {
      for (const item of vendor.items) lines.push(`- ${itemLine(item)}`);
    }
    lines.push(`- Stall: ${vendorUrl(origin, vendor.slug)}`, "");
  }
  return lines.join("\n").trimEnd() + "\n";
}

function renderPartIndex(origin: string, count: number) {
  const lines = [HEADING.trimEnd(), ""];
  for (let index = 1; index <= count; index += 1) {
    lines.push(`- [${index}](${origin}/agents/catalog/${index})`);
  }
  return lines.join("\n") + "\n";
}

function packVendors(
  vendors: readonly AgentCatalogVendor[],
  origin: string,
  byteCap: number,
  maxParts: number,
) {
  const parts: string[] = [];
  let batch: AgentCatalogVendor[] = [];
  const flush = () => {
    if (!batch.length) return;
    parts.push(renderVendors(batch, origin, { about: false, items: true }));
    batch = [];
  };
  for (const vendor of vendors) {
    const next = [...batch, vendor];
    if (utf8Length(renderVendors(next, origin, { about: false, items: true })) <= byteCap) {
      batch = next;
      continue;
    }
    if (!batch.length) return null;
    flush();
    if (parts.length >= maxParts) return null;
    if (utf8Length(renderVendors([vendor], origin, { about: false, items: true })) > byteCap) {
      return null;
    }
    batch = [vendor];
  }
  if (batch.length) {
    if (parts.length >= maxParts) return null;
    flush();
  }
  if (parts.length < 2 || parts.length > maxParts) return null;
  return parts;
}

function sortedVendors(vendors: readonly AgentCatalogVendor[]) {
  return [...vendors].sort(
    (a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug),
  );
}

/**
 * Markdown for shopping assistants. Stored names and prices only.
 * Shrinks the body before it will split, and never throws when the roster is large.
 */
export function buildAgentCatalog(
  vendors: readonly AgentCatalogVendor[],
  origin: string,
  options?: { byteCap?: number; maxParts?: number },
): AgentCatalogResult {
  const byteCap = options?.byteCap ?? AGENT_CATALOG_BYTE_CAP;
  const maxParts = options?.maxParts ?? AGENT_CATALOG_MAX_PARTS;
  const rows = sortedVendors(vendors);
  const withAbout = renderVendors(rows, origin, { about: true, items: true });
  const bytes = utf8Length(withAbout);
  if (bytes <= byteCap) {
    return { index: withAbout, parts: [], droppedAbout: false, withheldItems: false, bytes };
  }

  const noAbout = renderVendors(rows, origin, { about: false, items: true });
  if (utf8Length(noAbout) <= byteCap) {
    return { index: noAbout, parts: [], droppedAbout: true, withheldItems: false, bytes };
  }

  const parts = packVendors(rows, origin, byteCap, maxParts);
  if (parts) {
    return {
      index: renderPartIndex(origin, parts.length),
      parts,
      droppedAbout: true,
      withheldItems: false,
      bytes,
    };
  }

  const brief = renderVendors(rows, origin, { about: false, items: false });
  if (utf8Length(brief) <= byteCap) {
    return { index: brief, parts: [], droppedAbout: true, withheldItems: true, bytes };
  }
  return { index: HEADING, parts: [], droppedAbout: true, withheldItems: true, bytes };
}

/** Price and category as the stall page already shows them. Alcohol prices stay off. */
export function toCatalogItem(
  name: string,
  category: string | null | undefined,
  priceCents: number | null,
): AgentCatalogItem {
  const slug = category?.trim() || null;
  const label =
    slug && slug in PRODUCT_CATEGORY_LABELS
      ? PRODUCT_CATEGORY_LABELS[slug as ProductCategory]
      : slug;
  return {
    name,
    priceCents: visiblePriceCents(slug, priceCents),
    category: label,
  };
}
