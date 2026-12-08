import "server-only";

import {
  isAudienceSchemaMiss,
  parseListingAudienceReport,
  type ListingAudienceReport,
  type ListingKind,
} from "@/lib/listing-audience";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";

let reportUnavailable = false;

function logReport(message: string) {
  if (isAudienceSchemaMiss(message)) {
    if (reportUnavailable) return;
    reportUnavailable = true;
  }
  console.error("listing audience", message);
}

/** Owner session, or the service role after the admin gate.
 *  A weekly owner email should call `listing_audience_report` the same way, with the service role. */
export async function loadListingAudience(
  kind: ListingKind,
  listingId: string,
  access: "owner" | "admin" = "owner",
): Promise<ListingAudienceReport | null> {
  if (reportUnavailable) return null;
  try {
    const supabase =
      access === "admin" ? createServiceClient() : (await createAuthedServerClient()).supabase;
    if (!supabase) return null;
    const { data, error } = await supabase.rpc("listing_audience_report", {
      p_kind: kind,
      p_listing_id: listingId,
    });
    if (error) {
      logReport(error.message);
      return null;
    }
    return parseListingAudienceReport(data);
  } catch (error) {
    logReport(error instanceof Error ? error.message : "failed");
    return null;
  }
}
