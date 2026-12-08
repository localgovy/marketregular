import "server-only";

import {
  parseListingAudienceReport,
  type ListingAudienceReport,
  type ListingKind,
} from "@/lib/listing-audience";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";

/** Owner session, or the service role after the admin gate.
 *  A weekly owner email should call `listing_audience_report` the same way, with the service role. */
export async function loadListingAudience(
  kind: ListingKind,
  listingId: string,
  access: "owner" | "admin" = "owner",
): Promise<ListingAudienceReport | null> {
  const supabase =
    access === "admin" ? createServiceClient() : (await createAuthedServerClient()).supabase;
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("listing_audience_report", {
    p_kind: kind,
    p_listing_id: listingId,
  });
  if (error) {
    console.error("listing audience", error.message);
    return null;
  }
  return parseListingAudienceReport(data);
}
