import { NextResponse } from "next/server";
import { orderCookieName, orderLinkKey, orderLinkMatches, signOrderLink } from "@/lib/order-link";
import { orderCookieOptions } from "@/lib/order-access";
import { createServiceClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vendor-portal";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ purchaseId: string }> }) {
  const { purchaseId } = await context.params;
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const fail = NextResponse.redirect(new URL(`/orders/${purchaseId}/missing`, request.url), 303);
  fail.headers.set("Referrer-Policy", "no-referrer");
  fail.headers.set("Cache-Control", "no-store");
  if (!isUuid(purchaseId) || !token) return fail;
  const db = createServiceClient();
  if (!db) return fail;
  const { data } = await db.from("purchases").select("id, link_version").eq("id", purchaseId).maybeSingle();
  const version = Number(data?.link_version ?? 1);
  const expected = data ? signOrderLink(purchaseId, version, orderLinkKey()) : null;
  if (!expected || !orderLinkMatches(purchaseId, version, token)) return fail;
  const ok = NextResponse.redirect(new URL(`/orders/${purchaseId}`, request.url), 303);
  ok.headers.set("Referrer-Policy", "no-referrer");
  ok.headers.set("Cache-Control", "no-store");
  ok.cookies.set(orderCookieName(purchaseId), expected, orderCookieOptions(purchaseId));
  return ok;
}
