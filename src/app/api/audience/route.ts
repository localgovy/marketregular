import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isMachineVisitor } from "@/lib/abusive-crawler";
import {
  isAudienceSchemaMiss,
  isAudienceVisitorId,
  isListingAudienceFetch,
  isObviousCrawler,
  isPrefetchRequest,
  LISTING_AUDIENCE_COOKIE,
  parseAudienceRequest,
} from "@/lib/listing-audience";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

let audienceWritePaused = false;

function logAudience(message: string) {
  if (isAudienceSchemaMiss(message)) {
    if (audienceWritePaused) return;
    audienceWritePaused = true;
  }
  console.error("listing audience", message);
}

function noContent(visitorId?: string) {
  const response = new NextResponse(null, {
    status: 204,
    headers: { "cache-control": "no-store" },
  });
  if (visitorId) {
    response.cookies.set({
      name: LISTING_AUDIENCE_COOKIE,
      value: visitorId,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/audience",
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  return response;
}

function visitorHash(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

export async function POST(request: NextRequest) {
  const userAgent = request.headers.get("user-agent");
  if (
    isPrefetchRequest(request.headers) ||
    isMachineVisitor(userAgent) ||
    isObviousCrawler(userAgent)
  ) {
    return noContent();
  }
  if (!isListingAudienceFetch(request.headers.get("sec-fetch-site"))) return noContent();

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 400) return noContent();
    body = JSON.parse(raw);
  } catch {
    return noContent();
  }
  const event = parseAudienceRequest(body);
  if (!event) return noContent();

  const existing = request.cookies.get(LISTING_AUDIENCE_COOKIE)?.value ?? "";
  const fresh = !isAudienceVisitorId(existing);
  const visitorId = fresh ? randomUUID() : existing;

  if (!audienceWritePaused) {
    try {
      const supabase = createServiceClient();
      if (!supabase) return noContent(fresh ? visitorId : undefined);
      const table = event.kind === "market" ? "markets" : "vendors";
      const listing = await supabase
        .from(table)
        .select("id")
        .eq("slug", event.slug)
        .eq("status", "published")
        .maybeSingle();
      if (listing.error || !listing.data?.id) {
        if (listing.error) logAudience(listing.error.message);
        return noContent(fresh ? visitorId : undefined);
      }
      const recorded = await supabase.rpc("record_listing_traffic", {
        p_kind: event.kind,
        p_listing_id: listing.data.id,
        p_metric: event.event,
        p_visitor_hash: visitorHash(visitorId),
      });
      if (recorded.error) logAudience(recorded.error.message);
    } catch (error) {
      logAudience(error instanceof Error ? error.message : "failed");
    }
  }
  return noContent(fresh ? visitorId : undefined);
}
