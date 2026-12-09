import { unstable_cache } from "next/cache";
import { connection } from "next/server";
import { getMarketBySlug } from "@/lib/data/catalog";
import { DIRECTORY_TAG } from "@/lib/directory-cache";
import { LAUNCH_CITY } from "@/lib/launch";
import { marketPlaceLine, scheduleDaysLine, sellsLine } from "@/lib/listing-copy";
import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

/**
 * Drawn when a share crawler asks, then kept for a day.
 * A static image here would be painted once per market during the build.
 * `connection()` is the request-time API that keeps this off the prerender.
 */
export const dynamic = "force-dynamic";
export const revalidate = 86400;

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Market on MarketRegular";

const loadMarketOg = unstable_cache(
  async (slug: string) => {
    const market = await getMarketBySlug(slug);
    if (!market) return null;
    const stalls = market.vendors.length;
    const sells = sellsLine(market.tags, 3);
    return {
      kicker: `${market.city} farmers' market`,
      title: market.name,
      plate: scheduleDaysLine(market.schedules, 1) || undefined,
      lines: [
        marketPlaceLine(market.address, market.city),
        stalls
          ? `${stalls} ${stalls === 1 ? "vendor" : "vendors"}${sells ? ` · ${sells}` : ""}`
          : sells,
      ].filter(Boolean),
    };
  },
  ["market-og-v1"],
  { revalidate: 86400, tags: [DIRECTORY_TAG] },
);

const loadMarketOgPng = unstable_cache(
  async (slug: string) => {
    const card = await loadMarketOg(slug);
    const image = await ogCard(
      card ?? {
        kicker: `${LAUNCH_CITY} farmers' markets`,
        title: "Market",
        lines: [],
      },
    );
    return Buffer.from(await image.arrayBuffer()).toString("base64");
  },
  ["market-og-png-v1"],
  { revalidate: 86400, tags: [DIRECTORY_TAG] },
);

export default async function MarketOgImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  const png = await loadMarketOgPng(slug);
  return new Response(Buffer.from(png, "base64"), {
    headers: {
      "content-type": OG_CONTENT_TYPE,
      "cache-control": "public, max-age=86400",
    },
  });
}
