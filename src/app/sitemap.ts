import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/constants";
import { listPublicBlogPosts } from "@/lib/blog";
import { listMarkets } from "@/lib/data/catalog";
import { listSitemapFindSlugs, listSitemapVendors } from "@/lib/data/sitemap-listings";
import { publicSitemapEntries, type SitemapEntry } from "@/lib/sitemap-entries";

export const revalidate = 3600;
/** Directory reads can miss on a cold cache after revalidatePath; give them time. */
export const maxDuration = 60;

function loc(entry: SitemapEntry): MetadataRoute.Sitemap[number] {
  return {
    url: entry.path === "/" ? SITE_URL : `${SITE_URL}${entry.path}`,
    ...(entry.lastModified ? { lastModified: entry.lastModified } : {}),
    ...(entry.changeFrequency ? { changeFrequency: entry.changeFrequency } : {}),
    ...(entry.priority != null ? { priority: entry.priority } : {}),
  };
}

async function directoryListings() {
  const [markets, vendors, guides] = await Promise.allSettled([
    listMarkets(), listSitemapVendors(), listSitemapFindSlugs(),
  ]);
  if (markets.status === "rejected") {
    console.error("sitemap markets", markets.reason instanceof Error ? markets.reason.message : "failed");
  }
  if (vendors.status === "rejected") {
    console.error("sitemap vendors", vendors.reason instanceof Error ? vendors.reason.message : "failed");
  }
  if (guides.status === "rejected") {
    console.error("sitemap product guides", guides.reason instanceof Error ? guides.reason.message : "failed");
  }
  return {
    markets: markets.status === "fulfilled" ? markets.value : [],
    vendors: vendors.status === "fulfilled" ? vendors.value : [],
    findSlugs: guides.status === "fulfilled" ? guides.value : [],
  };
}

function publicPosts() {
  try {
    return listPublicBlogPosts();
  } catch (error) {
    console.error("sitemap blog", error instanceof Error ? error.message : "failed");
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return publicSitemapEntries({
    ...await directoryListings(),
    posts: publicPosts(),
  }).map(loc);
}
