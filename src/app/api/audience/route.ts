import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  isAudienceSchemaMiss,
  audienceWriteStatus,
  isAudienceVisitorId,
  isListingAudienceFetch,
  isObviousCrawler,
  isPrefetchRequest,
  LISTING_AUDIENCE_COOKIE,
  parseAudienceRequest,
} from "@/lib/listing-audience";
import { takeAudienceSlot } from "@/lib/mail-limit";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const SCHEMA_PAUSE_MS = 60_000;
let audienceWritePausedUntil = 0;

function audienceWritesPaused() {
  return Date.now() < audienceWritePausedUntil;
}

function logAudience(message: string) {
  if (isAudienceSchemaMiss(message)) audienceWritePausedUntil = Date.now() + SCHEMA_PAUSE_MS;
  console.error("listing audience", message);
}

function noContent(visitorId?: string, failed = false) {
  const response = new NextResponse(null, {
    status: audienceWriteStatus(failed),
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
    response.cookies.set({
      name: LISTING_AUDIENCE_COOKIE,
      value: "",
      path: "/api/audience",
      maxAge: 0,
    });
  }
  return response;
}

function visitorHash(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

export async function POST(request: NextRequest) {
  const userAgent = request.headers.get("user-agent");
  if (isPrefetchRequest(request.headers) || isObviousCrawler(userAgent)) {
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
  const ack = (failed = false) => noContent(fresh ? visitorId : undefined, failed);

  if (audienceWritesPaused()) return ack(true);
  if (!(await takeAudienceSlot())) return ack(true);

  try {
    const supabase = createServiceClient();
    if (!supabase) return ack();
    const table = event.kind === "market" ? "markets" : "vendors";
    const listing = await supabase
      .from(table)
      .select("id")
      .eq("slug", event.slug)
      .eq("status", "published")
      .maybeSingle();
    if (listing.error || !listing.data?.id) {
      if (listing.error) logAudience(listing.error.message);
      return ack(Boolean(listing.error));
    }
    const recorded = await supabase.rpc("record_listing_traffic", {
      p_kind: event.kind,
      p_listing_id: listing.data.id,
      p_metric: event.event,
      p_visitor_hash: visitorHash(visitorId),
    });
    if (recorded.error) {
      logAudience(recorded.error.message);
      return ack(true);
    }
  } catch (error) {
    logAudience(error instanceof Error ? error.message : "failed");
    return ack(true);
  }
  return ack();
}
