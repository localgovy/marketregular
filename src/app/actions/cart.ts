"use server";

import { cookies } from "next/headers";
import { isHumanRequest } from "@/lib/bot-check";
import { clientIp, hashMailKey, MAIL_LIMITS } from "@/lib/mail-limit";
import { canOpenPurchase, orderCookieOptions } from "@/lib/order-access";
import { orderCookieName, orderLinkKey, signOrderLink } from "@/lib/order-link";
import { stripeCheckoutRedirect } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { requireWritableUser, writableUserError } from "@/lib/writable-user";
import { cancelPurchaseOrder, reportOrderNoShow } from "@/lib/vendor-orders";
import { payWebCharge, quoteWebCart, startWebCart } from "@/lib/web-cart";
import { isUuid } from "@/lib/vendor-portal";

export async function placeOrderAction(payload: unknown) {
  if (!(await isHumanRequest())) return { error: "Could not start checkout.", purchaseId: null, conflicts: [], url: null };
  const parsed = payload && typeof payload === "object" ? payload : null;
  if (!parsed) return { error: "That cart is missing.", purchaseId: null, conflicts: [], url: null };
  const body = parsed as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const db = createServiceClient();
  if (!db) return { error: "Checkout is not available right now.", purchaseId: null, conflicts: [], url: null };
  const ip = await clientIp();
  const ipKey = hashMailKey(`checkout-ip:${ip}`);
  const ipSlot = await db.rpc("take_mail_slot", {
    p_kind: "checkout_ip",
    p_keys: [ipKey],
    p_hour_limit: MAIL_LIMITS.checkout_ip.hour,
    p_day_limit: MAIL_LIMITS.checkout_ip.day,
  });
  if (ipSlot.error) return { error: "Checkout is not available right now.", purchaseId: null, conflicts: [], url: null };
  if (ipSlot.data !== true) return { error: "Too many checkout attempts. Try again later.", purchaseId: null, conflicts: [], url: null };
  const emailKey = hashMailKey(`checkout:${email}`);
  const emailSlot = email
    ? await db.rpc("take_mail_slot", { p_kind: "checkout", p_keys: [emailKey], p_hour_limit: MAIL_LIMITS.checkout.hour, p_day_limit: MAIL_LIMITS.checkout.day })
    : { data: false, error: null };
  if (emailSlot.error || emailSlot.data !== true) {
    const { releaseMailSlot } = await import("@/lib/mail-limit");
    await releaseMailSlot(db, "checkout_ip", [ipKey]);
    return {
      error: emailSlot.error ? "Checkout is not available right now." : "Too many checkout attempts. Try again later.",
      purchaseId: null,
      conflicts: [],
      url: null,
    };
  }
  const quoted = await quoteWebCart(payload);
  if (quoted.error) return { error: quoted.error, purchaseId: null, conflicts: quoted.conflicts, url: null };
  const { user } = await createAuthedServerClient();
  if (user) {
    const owed = writableUserError(user);
    if (owed && owed !== "Sign in first.") {
      return { error: owed, purchaseId: null, conflicts: [], url: null };
    }
  }
  const started = await startWebCart({ payload, buyerId: user?.id ?? null, quoted });
  if (started.purchaseId) {
    const { data } = await db.from("purchases").select("link_version").eq("id", started.purchaseId).maybeSingle();
    const token = signOrderLink(started.purchaseId, Number(data?.link_version ?? 1), orderLinkKey());
    if (token) {
      const jar = await cookies();
      jar.set(orderCookieName(started.purchaseId), token, orderCookieOptions(started.purchaseId));
    }
    const pending = await db
      .from("vendor_charges")
      .select("id, status, subtotal_cents")
      .eq("purchase_id", started.purchaseId)
      .eq("status", "pending");
    const paid = (pending.data ?? []).filter((row) => Number(row.subtotal_cents ?? 0) > 0);
    if (!pending.error && paid.length === 1 && typeof paid[0]?.id === "string") {
      const access = await canOpenPurchase(started.purchaseId);
      const payment = await payWebCharge({
        purchaseId: started.purchaseId,
        chargeId: paid[0].id,
        buyerId: user?.id ?? null,
        access,
      });
      const checkout = payment.url ? stripeCheckoutRedirect(payment.url) : null;
      if (checkout) return { error: null, purchaseId: started.purchaseId, conflicts: [], url: checkout };
    }
  }
  return { ...started, url: null };
}

export async function payOrderAction(purchaseId: string, chargeId: string) {
  const { user } = await createAuthedServerClient();
  if (user) {
    const owed = writableUserError(user);
    if (owed && owed !== "Sign in first.") return { status: "error" as const, url: null, error: owed, conflicts: [] };
  }
  const access = await canOpenPurchase(purchaseId);
  if (!access) return { status: "error" as const, url: null, error: "That order is missing.", conflicts: [] };
  const paid = await payWebCharge({ purchaseId, chargeId, buyerId: null, access });
  if (paid.status === "paid") return { status: "paid" as const, url: null, error: null, conflicts: [] };
  if (paid.status === "changed") return { status: "changed" as const, url: null, error: paid.error, conflicts: paid.conflicts ?? [] };
  const checkout = paid.url ? stripeCheckoutRedirect(paid.url) : null;
  if (!checkout) return { status: "error" as const, url: null, error: paid.error ?? "Could not open payment.", conflicts: [] };
  return { status: "redirect" as const, url: checkout, error: null, conflicts: [] };
}

export async function cancelOrderAction(purchaseId: string, chargeId: string) {
  const { user } = await createAuthedServerClient();
  if (user) {
    const owed = writableUserError(user);
    if (owed && owed !== "Sign in first.") return { error: owed };
  }
  if (!(await canOpenPurchase(purchaseId))) return { error: "That order is missing." };
  return cancelPurchaseOrder({ purchaseId, chargeId });
}

export async function reportNoShowAction(purchaseId: string, chargeId: string) {
  const { user } = await createAuthedServerClient();
  if (user) {
    const owed = writableUserError(user);
    if (owed && owed !== "Sign in first.") return { error: owed };
  }
  if (!(await canOpenPurchase(purchaseId))) return { error: "That order is missing." };
  return reportOrderNoShow({ purchaseId, chargeId });
}

export async function saveOrderToAccountAction(purchaseId: string) {
  const gate = await requireWritableUser();
  if (gate.error || !gate.user || !isUuid(purchaseId)) return { error: gate.error ?? "Sign in first." };
  const user = gate.user;
  if (!(await canOpenPurchase(purchaseId))) return { error: "That order is missing." };
  const db = createServiceClient();
  if (!db) return { error: "Could not save that order." };
  const purchase = await db.from("purchases").update({ buyer_id: user.id }).eq("id", purchaseId).is("buyer_id", null);
  if (purchase.error) return { error: "Could not save that order." };
  const orders = await db.from("orders").update({ buyer_id: user.id }).eq("purchase_id", purchaseId).is("buyer_id", null);
  if (orders.error) return { error: "Could not save that order." };
  return { error: null };
}
