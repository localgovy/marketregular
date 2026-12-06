import "server-only";

import type Stripe from "stripe";
import { allocateReturned, type CartLine } from "@/lib/app-cart-allocate";
import { sendOrderMail } from "@/lib/order-mail";
import {
  checkoutAmountMatches,
  confirmationDeadline,
  introUntilFromFirstPaid,
  stallCheckoutBinds,
  stallMailTo,
  torontoDate,
} from "@/lib/selling";
import { getStripe } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";

type VendorCharge = {
  id: string;
  purchase_id: string;
  vendor_id: string;
  status: string;
  subtotal_cents: number;
  service_fee_cents: number;
  commission_cents: number;
  commission_bps: number;
  flat_fee_cents: number;
  service_fee_refunded: boolean;
  stripe_account_id: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
};

function service() {
  return createServiceClient();
}

function intentId(value: Stripe.Checkout.Session["payment_intent"] | Stripe.Charge["payment_intent"]) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

function lineStatus(chargeCents: number, refundedCents: number, previous: string) {
  if (previous === "reserved" || previous === "cancelled" || previous === "expired" || previous === "pending") {
    return previous;
  }
  if (refundedCents >= chargeCents && chargeCents > 0) return "refunded";
  if (refundedCents > 0) return "partially_refunded";
  return previous === "refund_pending" ? "paid" : previous;
}

async function chargeByIntent(paymentIntent: string) {
  const db = service();
  if (!db) throw new Error("vendor refund was not recorded");
  const { data, error } = await db
    .from("vendor_charges")
    .select(
      "id, purchase_id, vendor_id, status, subtotal_cents, service_fee_cents, commission_cents, commission_bps, flat_fee_cents, service_fee_refunded, stripe_account_id, stripe_checkout_session_id, stripe_payment_intent_id",
    )
    .eq("stripe_payment_intent_id", paymentIntent)
    .maybeSingle();
  if (error) throw new Error("vendor refund was not recorded");
  return (data as VendorCharge | null) ?? null;
}

async function linesFor(chargeId: string): Promise<CartLine[]> {
  const db = service();
  if (!db) throw new Error("vendor refund was not recorded");
  const { data, error } = await db
    .from("orders")
    .select("id, charge_cents, refunded_cents, status, created_at")
    .eq("vendor_charge_id", chargeId)
    .order("created_at", { ascending: true });
  if (error) throw new Error("vendor refund was not recorded");
  return (data ?? []).flatMap((row) => {
    if (typeof row.id !== "string") return [];
    return [
      {
        id: row.id,
        chargeCents: Number(row.charge_cents ?? 0),
        refundedCents: Number(row.refunded_cents ?? 0),
        status: typeof row.status === "string" ? row.status : "paid",
      },
    ];
  });
}

export async function cartLineRefundCents(vendorChargeId: string, orderId: string) {
  const db = service();
  if (!db) return null;
  const { data: charge } = await db
    .from("vendor_charges")
    .select("id, service_fee_cents, service_fee_refunded, stripe_account_id, stripe_payment_intent_id, status")
    .eq("id", vendorChargeId)
    .maybeSingle();
  if (!charge || typeof charge.stripe_payment_intent_id !== "string" || typeof charge.stripe_account_id !== "string") {
    return null;
  }
  const lines = await linesFor(vendorChargeId);
  const line = lines.find((item) => item.id === orderId);
  if (!line) return null;
  const remaining = line.chargeCents - line.refundedCents;
  if (remaining <= 0) return null;
  const othersOpen = lines.some(
    (item) => item.id !== orderId && item.chargeCents > item.refundedCents && item.status !== "cancelled",
  );
  const servicePart =
    !othersOpen && charge.service_fee_refunded !== true ? Number(charge.service_fee_cents ?? 0) : 0;
  return {
    amount: remaining + servicePart,
    paymentIntentId: charge.stripe_payment_intent_id,
    accountId: charge.stripe_account_id,
  };
}

export async function applyCartChargeReturn(
  charge: Stripe.Charge,
  returned: number,
  stripeAccount: string | null,
) {
  const paymentIntent = intentId(charge.payment_intent);
  if (!paymentIntent || returned <= 0) return false;
  const row = await chargeByIntent(paymentIntent);
  if (!row) return false;
  if (stripeAccount && row.stripe_account_id && stripeAccount !== row.stripe_account_id) {
    throw new Error("vendor refund was not recorded");
  }
  if (charge.currency?.toLowerCase() !== "cad") throw new Error("vendor refund was not recorded");
  const lines = await linesFor(row.id);
  const allocated = allocateReturned(
    lines,
    Number(row.service_fee_cents ?? 0),
    row.service_fee_refunded === true,
    returned,
  );
  const db = service();
  if (!db) throw new Error("vendor refund was not recorded");
  for (const line of allocated.lines) {
    const previous = lines.find((item) => item.id === line.id);
    if (!previous || line.refundedCents === previous.refundedCents) continue;
    const status = lineStatus(line.chargeCents, line.refundedCents, previous.status);
    const { error } = await db
      .from("orders")
      .update({ refunded_cents: line.refundedCents, status })
      .eq("id", line.id)
      .eq("vendor_charge_id", row.id);
    if (error) throw new Error("vendor refund was not recorded");
  }
  const fully =
    allocated.serviceRefunded &&
    allocated.lines.every((line) => line.refundedCents >= line.chargeCents);
  const any = allocated.lines.some((line) => line.refundedCents > 0);
  const { error } = await db
    .from("vendor_charges")
    .update({
      service_fee_refunded: allocated.serviceRefunded,
      status: fully ? "refunded" : any ? "partially_refunded" : row.status,
    })
    .eq("id", row.id);
  if (error) throw new Error("vendor refund was not recorded");
  if (fully) {
    await db.from("platform_fees").update({ voided: true }).eq("vendor_charge_id", row.id);
    await refundApplicationFee(charge);
  }
  return true;
}

async function refundApplicationFee(charge: Stripe.Charge) {
  const stripe = getStripe();
  if (!stripe || !charge.application_fee) return;
  const feeId = typeof charge.application_fee === "string" ? charge.application_fee : charge.application_fee.id;
  const fee = await stripe.applicationFees.retrieve(feeId);
  const left = fee.amount - fee.amount_refunded;
  if (left <= 0) return;
  await stripe.applicationFees.createRefund(
    feeId,
    { amount: left },
    { idempotencyKey: `app-fee-cart-${charge.id}` },
  );
}

export async function recordStallCartCheckout(session: Stripe.Checkout.Session, stripeAccount: string | null) {
  if (session.metadata?.kind !== "stall_cart_charge") return;
  if (session.payment_status !== "paid") return;
  const chargeId = session.metadata.vendor_charge_id;
  if (!chargeId) throw new Error("vendor checkout was not recorded");
  const db = service();
  if (!db) throw new Error("vendor checkout was not recorded");
  const { data, error } = await db.from("vendor_charges").select("*").eq("id", chargeId).maybeSingle();
  if (error || !data) throw new Error("vendor checkout was not recorded");
  const charge = data as VendorCharge;
  const expected = Number(charge.subtotal_cents) + Number(charge.service_fee_cents);
  if (!checkoutAmountMatches(session.currency, session.amount_subtotal, session.amount_total, expected)) {
    throw new Error("vendor checkout amount mismatch");
  }
  if (
    !stallCheckoutBinds({
      storedSessionId: charge.stripe_checkout_session_id,
      sessionId: session.id,
      eventAccount: stripeAccount,
      vendorAccount: charge.stripe_account_id,
    })
  ) {
    throw new Error("vendor checkout session mismatch");
  }
  const paymentIntent = intentId(session.payment_intent);
  const wasUnpaid = charge.status === "pending" || charge.status === "expired";
  if (wasUnpaid) {
    const paidAt = new Date().toISOString();
    const { error: chargeError } = await db
      .from("vendor_charges")
      .update({
        status: "paid",
        paid_at: paidAt,
        stripe_payment_intent_id: paymentIntent,
      })
      .eq("id", charge.id)
      .in("status", ["pending", "expired"]);
    if (chargeError) throw new Error("vendor checkout was not recorded");
    const { data: orders, error: orderError } = await db
      .from("orders")
      .update({ status: "paid", paid_at: paidAt })
      .eq("vendor_charge_id", charge.id)
      .in("status", ["pending", "expired"])
      .select("id, item_name, quantity, charge_cents, service_fee_cents, fulfillment, buyer_email, pickup_name, market_name, status");
    if (orderError) throw new Error("vendor checkout was not recorded");
    await recordCartFee(charge);
    await stampIntro(charge.vendor_id, paidAt);
    await mailPaid(charge.vendor_id, orders ?? []);
  } else {
    await recordCartFee(charge);
  }
}

async function recordCartFee(charge: VendorCharge) {
  const db = service();
  if (!db) return;
  const percent = Math.max(0, Number(charge.commission_cents) - Number(charge.flat_fee_cents));
  const row = {
    vendor_id: charge.vendor_id,
    order_id: null,
    vendor_charge_id: charge.id,
    percent_cents: percent,
    flat_cents: Number(charge.flat_fee_cents),
    service_fee_cents: Number(charge.service_fee_cents),
    voided: false,
    collected_on_charge: true,
    earned_on: torontoDate(),
  };
  const { error } = await db.from("platform_fees").insert(row);
  if (error && error.code !== "23505") throw new Error("vendor fee was not recorded");
}

async function stampIntro(vendorId: string, paidAt: string) {
  const db = service();
  if (!db) return;
  await db
    .from("vendor_fee_overrides")
    .update({ intro_until: introUntilFromFirstPaid(new Date(paidAt)) })
    .eq("vendor_id", vendorId)
    .is("intro_until", null);
}

async function mailPaid(
  vendorId: string,
  orders: Array<{
    id: string;
    item_name: string;
    quantity: number;
    charge_cents: number;
    service_fee_cents: number;
    fulfillment: string;
    buyer_email: string | null;
    pickup_name?: string | null;
    market_name?: string | null;
    status?: string;
  }>,
) {
  const db = service();
  if (!db || !orders.length) return;
  const { data: vendor } = await db.from("vendors").select("name, slug, email, claimed_by").eq("id", vendorId).maybeSingle();
  if (!vendor || typeof vendor.name !== "string" || typeof vendor.slug !== "string") return;
  let ownerEmail: string | null = null;
  if (typeof vendor.claimed_by === "string") {
    try {
      const { data } = await db.auth.admin.getUserById(vendor.claimed_by);
      ownerEmail = data.user?.email ?? null;
    } catch {
      ownerEmail = null;
    }
  }
  const stallEmails = stallMailTo(ownerEmail, typeof vendor.email === "string" ? vendor.email : null);
  for (const order of orders) {
    try {
      await sendOrderMail({
        kind: "paid",
        order,
        vendorId,
        vendorName: vendor.name,
        vendorSlug: vendor.slug,
        stallEmails,
        confirmBy: confirmationDeadline(new Date().toISOString()),
      });
    } catch (err) {
      console.error("cart order mail", err instanceof Error ? err.message : "mail");
    }
  }
}

export async function expireStallCartCheckout(session: Stripe.Checkout.Session) {
  if (session.metadata?.kind !== "stall_cart_charge") return;
  const chargeId = session.metadata.vendor_charge_id;
  if (!chargeId) return;
  const db = service();
  if (!db) return;
  const { data } = await db
    .from("vendor_charges")
    .select("id, stripe_checkout_session_id, status")
    .eq("id", chargeId)
    .maybeSingle();
  if (!data || data.stripe_checkout_session_id !== session.id || data.status !== "pending") return;
  await db.from("vendor_charges").update({ status: "expired" }).eq("id", chargeId).eq("status", "pending");
  await db.from("orders").update({ status: "expired" }).eq("vendor_charge_id", chargeId).eq("status", "pending");
}

export async function markCartDispute(charge: Stripe.Charge, stripeAccount: string | null, at: string) {
  const paymentIntent = intentId(charge.payment_intent);
  if (!paymentIntent) return false;
  const row = await chargeByIntent(paymentIntent);
  if (!row) return false;
  if (stripeAccount && row.stripe_account_id && stripeAccount !== row.stripe_account_id) return false;
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const { error } = await db
    .from("orders")
    .update({ disputed_at: at })
    .eq("vendor_charge_id", row.id)
    .is("disputed_at", null);
  if (error) throw new Error("dispute was not recorded");
  return true;
}

export async function clearCartDispute(
  charge: Stripe.Charge,
  stripeAccount: string | null,
  restartConfirm = false,
) {
  const paymentIntent = intentId(charge.payment_intent);
  if (!paymentIntent) return false;
  const row = await chargeByIntent(paymentIntent);
  if (!row) return false;
  if (stripeAccount && row.stripe_account_id && stripeAccount !== row.stripe_account_id) return false;
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const { error } = await db.from("orders").update({ disputed_at: null }).eq("vendor_charge_id", row.id);
  if (error) throw new Error("dispute was not recorded");
  if (restartConfirm) {
    const { error: restartError } = await db
      .from("orders")
      .update({ confirm_after: new Date().toISOString(), confirm_reminded_at: null })
      .eq("vendor_charge_id", row.id)
      .is("confirmed_at", null)
      .in("status", ["paid", "partially_refunded", "reserved"]);
    if (restartError) throw new Error("dispute was not recorded");
  }
  return true;
}
