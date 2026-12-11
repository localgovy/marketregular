import "server-only";

import { createHash } from "node:crypto";
import { isAudienceSchemaMiss, isAudienceVisitorId, isObviousCrawler } from "@/lib/listing-audience";
import { MIN_PRODUCT_SEARCH_CHARS } from "@/lib/data/product-search";
import { storedSearchPhrase } from "@/lib/product-search-analytics";
import { foldSearchText } from "@/lib/search-text";
import { createServiceClient } from "@/lib/supabase/admin";

const SCHEMA_PAUSE_MS = 60_000;
const VENDOR_CAP = 40;
let writePausedUntil = 0;

function writesPaused() {
  return Date.now() < writePausedUntil;
}

function logWrite(message: string) {
  if (isAudienceSchemaMiss(message)) writePausedUntil = Date.now() + SCHEMA_PAUSE_MS;
  console.error("product search record", message);
}

function visitorHash(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

/** One aggregate write. Failures stay here and never change the search page. */
export async function recordProductSearch(input: {
  phrase: string;
  marketSlug: string | null;
  vendorSlugs: readonly string[];
  empty: boolean;
  visitorId: string;
  userAgent: string | null;
  prefetch: boolean;
}) {
  try {
    if (input.prefetch || isObviousCrawler(input.userAgent)) return;
    if (!isAudienceVisitorId(input.visitorId)) return;
    const phrase = storedSearchPhrase(input.phrase);
    if (!phrase || foldSearchText(phrase).length < MIN_PRODUCT_SEARCH_CHARS) return;
    if (writesPaused()) return;
    const supabase = createServiceClient();
    if (!supabase) return;
    const slugs = [...new Set(input.vendorSlugs.map((slug) => slug.trim().toLowerCase()).filter(Boolean))].slice(
      0,
      VENDOR_CAP,
    );
    const { error } = await supabase.rpc("record_product_search", {
      p_phrase: phrase,
      p_visitor_hash: visitorHash(input.visitorId),
      p_market_slug: input.marketSlug?.trim().toLowerCase() || null,
      p_vendor_slugs: slugs,
      p_empty: input.empty,
    });
    if (error) logWrite(error.message);
  } catch (error) {
    logWrite(error instanceof Error ? error.message : "failed");
  }
}
