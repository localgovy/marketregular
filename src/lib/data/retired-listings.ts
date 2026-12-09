import "server-only";

import { connection } from "next/server";
import { listingRedirectDestination } from "@/data/listing-redirects";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

/**
 * Retired public URLs are listed in listing-redirects.ts / next.config.ts so
 * crawlers get a 308 without probing live drafts (that would 301 vs 404 and
 * leak unpublished slugs). A miss also reads listing_slug_aliases, which the
 * rename trigger keeps as one hop. These helpers stay a last resort if a slug
 * still reaches the page.
 */
const PUBLIC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function retiredListingTarget(kind: "market" | "vendor", slug: string): Promise<string | null> {
  const prefix = kind === "market" ? "/markets" : "/vendors";
  const baked = listingRedirectDestination(`${prefix}/${slug}`);
  if (baked) return baked;
  if (!PUBLIC_SLUG.test(slug) || slug.length > 80) return null;
  await connection();
  const supabase = createPublicSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("listing_slug_aliases")
    .select("to_slug")
    .eq("kind", kind)
    .eq("from_slug", slug)
    .maybeSingle();
  if (error) {
    console.error(`${kind} alias`, error.message);
    return null;
  }
  const next = typeof data?.to_slug === "string" ? data.to_slug : "";
  if (!PUBLIC_SLUG.test(next) || next.length > 80 || next === slug) return null;
  return `${prefix}/${next}`;
}

export function retiredMarketTarget(slug: string): Promise<string | null> {
  return retiredListingTarget("market", slug);
}

export function retiredVendorTarget(slug: string): Promise<string | null> {
  return retiredListingTarget("vendor", slug);
}
