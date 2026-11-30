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
const HEADING_PREFIX = HEADING.trimEnd();
const encoder = new TextEncoder();

function utf8Length(value: string) {
  return encoder.encode(value).length;
}

/** Bytes of the document `joinBlocks` returns for these stall blocks. */
function documentBytes(blockBytes: readonly number[]) {
  if (!blockBytes.length) return utf8Length(HEADING);
  let total = utf8Length(HEADING_PREFIX) + 2 + 1;
  for (let index = 0; index < blockBytes.length; index += 1) {
    if (index) total += 2;
    total += blockBytes[index];
  }
  return total;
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

function vendorBlock(
  vendor: AgentCatalogVendor,
  origin: string,
  flags: { about: boolean; items: boolean },
) {
  const lines = [`# ${singleLine(vendor.name)}`];
  const about = vendor.about?.trim();
  if (flags.about && about) lines.push(about);
  for (const market of vendor.markets) {
    lines.push(`- Markets: ${singleLine(market.name)} ${marketUrl(origin, market.slug)}`);
  }
  if (flags.items) {
    for (const item of vendor.items) lines.push(`- ${itemLine(item)}`);
  }
  lines.push(`- Stall: ${vendorUrl(origin, vendor.slug)}`);
  return lines.join("\n");
}

function joinBlocks(blocks: readonly string[]) {
  if (!blocks.length) return HEADING;
  return `${HEADING_PREFIX}\n\n${blocks.join("\n\n")}\n`;
}

function renderPartIndex(origin: string, count: number) {
  const lines = [HEADING.trimEnd(), ""];
  for (let index = 1; index <= count; index += 1) {
    lines.push(`- [${index}](${origin}/agents/catalog/${index})`);
  }
  return lines.join("\n") + "\n";
}

/**
 * Each stall block is measured once. Re-rendering the growing part for every
 * stall allocated gigabytes during prerender and the catalog route timed out.
 */
function packBlocks(blocks: readonly string[], byteCap: number, maxParts: number) {
  const sizes = blocks.map((block) => utf8Length(block));
  const parts: string[] = [];
  let start = 0;
  let count = 0;
  let batchBytes = 0;
  const flush = (end: number) => {
    if (end <= start) return;
    parts.push(joinBlocks(blocks.slice(start, end)));
    start = end;
    count = 0;
    batchBytes = 0;
  };
  for (let index = 0; index < blocks.length; index += 1) {
    const nextBytes =
      count === 0
        ? utf8Length(HEADING_PREFIX) + 2 + sizes[index] + 1
        : batchBytes + 2 + sizes[index];
    if (nextBytes <= byteCap) {
      batchBytes = nextBytes;
      count += 1;
      continue;
    }
    if (count === 0) return null;
    flush(index);
    if (parts.length >= maxParts) return null;
    const alone = utf8Length(HEADING_PREFIX) + 2 + sizes[index] + 1;
    if (alone > byteCap) return null;
    batchBytes = alone;
    count = 1;
  }
  if (count > 0) {
    if (parts.length >= maxParts) return null;
    flush(blocks.length);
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
  const withAbout = rows.map((vendor) => vendorBlock(vendor, origin, { about: true, items: true }));
  const bytes = documentBytes(withAbout.map((block) => utf8Length(block)));
  if (bytes <= byteCap) {
    return {
      index: joinBlocks(withAbout),
      parts: [],
      droppedAbout: false,
      withheldItems: false,
      bytes,
    };
  }

  const noAbout = rows.map((vendor) => vendorBlock(vendor, origin, { about: false, items: true }));
  if (documentBytes(noAbout.map((block) => utf8Length(block))) <= byteCap) {
    return {
      index: joinBlocks(noAbout),
      parts: [],
      droppedAbout: true,
      withheldItems: false,
      bytes,
    };
  }

  const parts = packBlocks(noAbout, byteCap, maxParts);
  if (parts) {
    return {
      index: renderPartIndex(origin, parts.length),
      parts,
      droppedAbout: true,
      withheldItems: false,
      bytes,
    };
  }

  const brief = rows.map((vendor) => vendorBlock(vendor, origin, { about: false, items: false }));
  if (documentBytes(brief.map((block) => utf8Length(block))) <= byteCap) {
    return {
      index: joinBlocks(brief),
      parts: [],
      droppedAbout: true,
      withheldItems: true,
      bytes,
    };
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
