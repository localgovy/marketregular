import "server-only";

import { cookies } from "next/headers";
import { orderCookieName, orderLinkMatches } from "@/lib/order-link";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/vendor-portal";

export async function canOpenPurchase(purchaseId: string) {
  if (!isUuid(purchaseId)) return false;
  const db = createServiceClient();
  if (!db) return false;
  const { data, error } = await db.from("purchases").select("buyer_id, link_version").eq("id", purchaseId).maybeSingle();
  if (error || !data) return false;
  const { user } = await createAuthedServerClient();
  if (user && data.buyer_id === user.id) return true;
  const jar = await cookies();
  const value = jar.get(orderCookieName(purchaseId))?.value ?? "";
  return orderLinkMatches(purchaseId, Number(data.link_version ?? 1), value);
}

export function orderCookieOptions(purchaseId: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: `/orders/${purchaseId}`,
    maxAge: 60 * 60 * 24 * 30,
  };
}
