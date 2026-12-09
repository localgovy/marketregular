import "server-only";

import { connection } from "next/server";
import { listingRedirectDestination } from "@/data/listing-redirects";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

/**
 * Retired public URLs are listed in listing-redirects.ts / next.config.ts so
 * crawlers get a 308 without probing live drafts (that would 301 vs 404 and
 * leak unpublished slugs). A vendor miss also reads listing_slug_aliases,
 * which the rename trigger keeps as one hop. These helpers stay a last resort
 * if a slug still reaches the page.
 */
const PUBLIC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function retiredMarketTarget(slug: string): Promise<string | null> {
  return listingRedirectDestination(`/markets/${slug}`);
}

export async function retiredVendorTarget(slug: string): Promise<string | null> {
  const baked = listingRedirectDestination(`/vendors/${slug}`);
  if (baked) return baked;
  if (!PUBLIC_SLUG.test(slug) || slug.length > 80) return null;
  await connection();
  const supabase = createPublicSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("listing_slug_aliases")
    .select("to_slug")
    .eq("kind", "vendor")
    .eq("from_slug", slug)
    .maybeSingle();
  if (error) {
    console.error("vendor alias", error.message);
    return null;
  }
  const next = typeof data?.to_slug === "string" ? data.to_slug : "";
  if (!PUBLIC_SLUG.test(next) || next.length > 80 || next === slug) return null;
  return `/vendors/${next}`;
}
