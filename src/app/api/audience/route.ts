import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  isAudienceVisitorId,
  isListingAudienceFetch,
  isObviousCrawler,
  isPrefetchRequest,
  LISTING_AUDIENCE_COOKIE,
  parseAudienceRequest,
} from "@/lib/listing-audience";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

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
      path: "/",
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  return response;
}

function visitorHash(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

export async function POST(request: NextRequest) {
  if (isPrefetchRequest(request.headers) || isObviousCrawler(request.headers.get("user-agent"))) {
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
    if (listing.error || !listing.data?.id) return noContent(fresh ? visitorId : undefined);
    const recorded = await supabase.rpc("record_listing_traffic", {
      p_kind: event.kind,
      p_listing_id: listing.data.id,
      p_metric: event.event,
      p_visitor_hash: visitorHash(visitorId),
    });
    if (recorded.error) console.error("listing audience", recorded.error.message);
  } catch (error) {
    console.error("listing audience", error instanceof Error ? error.message : "failed");
  }
  return noContent(fresh ? visitorId : undefined);
}
