import { unstable_cache } from "next/cache";
import { connection } from "next/server";
import { getVendorBySlug } from "@/lib/data/catalog";
import { DIRECTORY_TAG } from "@/lib/directory-cache";
import { LAUNCH_CITY } from "@/lib/launch";
import { sellsLine } from "@/lib/listing-copy";
import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

/**
 * Drawn when a share crawler asks, then kept for a day.
 * A static image here would be painted once per stall during the build.
 * `connection()` is the request-time API that keeps this off the prerender.
 */
export const dynamic = "force-dynamic";
export const revalidate = 86400;

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Vendor on MarketRegular";

const loadVendorOg = unstable_cache(
  async (slug: string) => {
    const vendor = await getVendorBySlug(slug);
    if (!vendor) return null;
    const halls = vendor.markets;
    const first = halls[0];
    const sells = sellsLine(vendor.tags, 3);
    return {
      kicker: `${LAUNCH_CITY} farmers' market vendor`,
      title: vendor.name,
      plate: sells || undefined,
      lines: [
        first
          ? halls.length > 1
            ? `${first.name} and ${halls.length - 1} more`
            : first.name
          : "",
        vendor.menus.length
          ? `${vendor.menus.length} menu ${vendor.menus.length === 1 ? "item" : "items"}`
          : "",
      ].filter(Boolean),
    };
  },
  ["vendor-og-v1"],
  { revalidate: 86400, tags: [DIRECTORY_TAG] },
);

const loadVendorOgPng = unstable_cache(
  async (slug: string) => {
    const card = await loadVendorOg(slug);
    const image = await ogCard(
      card ?? {
        kicker: `${LAUNCH_CITY} market vendors`,
        title: "Vendor",
        lines: [],
      },
    );
    return Buffer.from(await image.arrayBuffer()).toString("base64");
  },
  ["vendor-og-png-v1"],
  { revalidate: 86400, tags: [DIRECTORY_TAG] },
);

export default async function VendorOgImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  const png = await loadVendorOgPng(slug);
  return new Response(Buffer.from(png, "base64"), {
    headers: {
      "content-type": OG_CONTENT_TYPE,
      "cache-control": "public, max-age=86400",
    },
  });
}
