import "server-only";

import type Stripe from "stripe";
import { checkoutAmountMatches, introUntilFromFirstPaid, stallCheckoutBinds, torontoDate } from "@/lib/selling";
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
  stripe_account_id: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  pickup_starts_at?: string | null;
  pickup_ends_at?: string | null;
  pickup_code?: string | null;
  refund_cause?: string | null;
  refund_version?: number | null;
  confirmed_at?: string | null;
  paid_at?: string | null;
  payment_application_fee_cents?: number | null;
  fee_pending?: boolean | null;
};

function service() {
  return createServiceClient();
}

function intentId(value: Stripe.Checkout.Session["payment_intent"] | Stripe.Charge["payment_intent"]) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

async function chargeByIntent(paymentIntent: string) {
  const db = service();
  if (!db) throw new Error("vendor refund was not recorded");
  const { data, error } = await db
    .from("vendor_charges")
    .select("*")
    .eq("stripe_payment_intent_id", paymentIntent)
    .maybeSingle();
  if (error) throw new Error("vendor refund was not recorded");
  return (data as VendorCharge | null) ?? null;
}

export async function applyCartChargeReturn(
  charge: Stripe.Charge,
  returned: number,
  stripeAccount: string | null,
  lostCents = 0,
) {
  const paymentIntent = intentId(charge.payment_intent);
  if (!paymentIntent || returned <= 0) return false;
  const row = await chargeByIntent(paymentIntent);
  if (!row) return false;
  if (stripeAccount && row.stripe_account_id && stripeAccount !== row.stripe_account_id) {
    throw new Error("vendor refund was not recorded");
  }
  if (charge.currency?.toLowerCase() !== "cad") throw new Error("vendor refund was not recorded");
  if (lostCents > 0) {
    const db = service();
    if (!db) throw new Error("vendor refund was not recorded");
    const current = await db.from("vendor_charges").select("dispute_lost_cents").eq("id", row.id).maybeSingle();
    if (current.error) throw new Error("vendor refund was not recorded");
    const kept = Math.max(Number(current.data?.dispute_lost_cents ?? 0), lostCents);
    const saved = await db.from("vendor_charges").update({ dispute_lost_cents: kept }).eq("id", row.id);
    if (saved.error) throw new Error("vendor refund was not recorded");
  }
  const { reconcileVendorOrder } = await import("@/lib/vendor-orders");
  await reconcileVendorOrder(row.id);
  return true;
}

async function cartPaymentFacts(session: Stripe.Checkout.Session, stripeAccount: string | null) {
  const stripe = getStripe();
  const paymentIntent = intentId(session.payment_intent);
  if (!stripe || !paymentIntent) {
    return { paidAt: new Date().toISOString(), fee: null as number | null, email: checkoutEmail(session) };
  }
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent,
    { expand: ["latest_charge"] },
    stripeAccount ? { stripeAccount } : {},
  );
  const latest = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const paidAt = latest?.created ? new Date(latest.created * 1000).toISOString() : new Date().toISOString();
  let fee: number | null = intent.application_fee_amount === 0 ? 0 : null;
  const feeId = latest && typeof latest.application_fee === "string"
    ? latest.application_fee
    : latest && latest.application_fee && typeof latest.application_fee === "object"
      ? latest.application_fee.id
      : null;
  if (feeId) {
    try {
      fee = (await stripe.applicationFees.retrieve(feeId)).amount;
    } catch {
      fee = null;
    }
  }
  return { paidAt, fee, email: checkoutEmail(session) };
}

function checkoutEmail(session: Stripe.Checkout.Session) {
  const email = session.customer_details?.email ?? session.customer_email;
  return typeof email === "string" && email.includes("@") ? email : null;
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
  const facts = await cartPaymentFacts(session, stripeAccount);
  const wasUnpaid = charge.status === "pending" || charge.status === "expired" || charge.status === "cancelled";
  const recorded = await db.rpc("record_cart_charge_paid", {
    p_charge_id: charge.id,
    p_session_id: session.id,
    p_payment_intent_id: paymentIntent,
    p_paid_at: facts.paidAt,
    p_application_fee_cents: facts.fee,
    p_buyer_email: facts.email,
  });
  if (recorded.error) throw new Error("vendor checkout was not recorded");
  const freshRead = await db.from("vendor_charges").select("*").eq("id", charge.id).maybeSingle();
  if (freshRead.error) throw new Error("vendor checkout was not recorded");
  const fresh = freshRead.data as VendorCharge | null;
  if (!fresh || (fresh.status !== "paid" && fresh.status !== "partially_refunded" && fresh.status !== "refund_pending" && fresh.status !== "refunded")) {
    if (wasUnpaid) throw new Error("vendor checkout was not recorded");
  }
  await recordCartFee(fresh ?? charge, facts.fee);
  await stampIntro(charge.vendor_id, facts.paidAt);
  if (fresh?.pickup_ends_at && Date.parse(fresh.pickup_ends_at) <= Date.now() && !fresh.confirmed_at) {
    const { cancelByMarketRegular } = await import("@/lib/vendor-orders");
    await cancelByMarketRegular({ chargeId: fresh.id, reason: "closed" });
    return;
  }
  if (fresh?.status === "cancelled" || charge.status === "cancelled") {
    const { cancelByMarketRegular } = await import("@/lib/vendor-orders");
    await cancelByMarketRegular({ chargeId: charge.id, reason: "late" });
    return;
  }
  if (wasUnpaid && recorded.data !== false) {
    const { sendCartMailQuietly } = await import("@/lib/cart-mail");
    await sendCartMailQuietly({ chargeId: charge.id });
  }
}

async function recordCartFee(charge: VendorCharge, actualFee: number | null) {
  const db = service();
  if (!db) throw new Error("vendor fee was not recorded");
  if ((charge.refund_version ?? 0) > 0) return;
  if (charge.status !== "paid") return;
  if (actualFee == null) {
    const pending = await db.from("vendor_charges").update({ fee_pending: true }).eq("id", charge.id).is("payment_application_fee_cents", null);
    if (pending.error) throw new Error("vendor fee was not recorded");
    return;
  }
  const percent = Math.max(0, Number(charge.commission_cents) - Number(charge.flat_fee_cents));
  const expected = percent + Number(charge.flat_fee_cents) + Number(charge.service_fee_cents);
  if (actualFee !== expected) {
    const pending = await db
      .from("vendor_charges")
      .update({ fee_pending: true, payment_application_fee_cents: actualFee })
      .eq("id", charge.id);
    if (pending.error) throw new Error("vendor fee was not recorded");
    return;
  }
  const recorded = await db.rpc("record_cart_fee", {
    p_charge_id: charge.id,
    p_version: 0,
    p_percent: percent,
    p_flat: Number(charge.flat_fee_cents),
    p_service: Number(charge.service_fee_cents),
    p_voided: false,
    p_earned_on: torontoDate(charge.paid_at ? new Date(charge.paid_at) : new Date()),
  });
  if (recorded.error) throw new Error("vendor fee was not recorded");
  const saved = await db
    .from("vendor_charges")
    .update({ payment_application_fee_cents: actualFee })
    .eq("id", charge.id);
  if (saved.error) throw new Error("vendor fee was not recorded");
}

async function stampIntro(vendorId: string, paidAt: string) {
  const db = service();
  if (!db) return;
  const { error } = await db
    .from("vendor_fee_overrides")
    .update({ intro_until: introUntilFromFirstPaid(new Date(paidAt)) })
    .eq("vendor_id", vendorId)
    .is("intro_until", null);
  if (error) throw new Error("vendor fee was not recorded");
}

export async function mailCartReservation(chargeId: string) {
  const { sendCartMailQuietly } = await import("@/lib/cart-mail");
  await sendCartMailQuietly({ chargeId });
}

export async function expireStallCartCheckout(session: Stripe.Checkout.Session) {
  if (session.metadata?.kind !== "stall_cart_charge") return;
  const chargeId = session.metadata.vendor_charge_id;
  if (!chargeId) return;
  const db = service();
  if (!db) throw new Error("vendor checkout was not recorded");
  const { data, error } = await db
    .from("vendor_charges")
    .select("id, stripe_checkout_session_id, status")
    .eq("id", chargeId)
    .maybeSingle();
  if (error) throw new Error("vendor checkout was not recorded");
  if (!data || data.stripe_checkout_session_id !== session.id || data.status !== "pending") return;
  const expired = await db.rpc("expire_cart_charge", { p_charge_id: chargeId, p_session_id: session.id });
  if (expired.error) throw new Error("vendor checkout was not recorded");
}

export async function expireCartChargeSession(chargeId: string, sessionId?: string) {
  const db = service();
  const stripe = getStripe();
  if (!db) return { paid: false };
  const { data: charge, error } = await db
    .from("vendor_charges")
    .select("id, status, stripe_account_id, stripe_checkout_session_id")
    .eq("id", chargeId)
    .maybeSingle();
  if (error) throw new Error("vendor checkout could not be closed");
  const target = sessionId ?? (typeof charge?.stripe_checkout_session_id === "string" ? charge.stripe_checkout_session_id : null);
  if (!charge || !target || typeof charge.stripe_account_id !== "string" || !stripe) {
    return { paid: charge?.status === "paid" };
  }
  try {
    const session = await stripe.checkout.sessions.expire(target, {}, { stripeAccount: charge.stripe_account_id });
    if (session.payment_status === "paid") {
      await recordStallCartCheckout(session, charge.stripe_account_id);
      return { paid: true };
    }
  } catch {
    const session = await stripe.checkout.sessions.retrieve(target, {}, { stripeAccount: charge.stripe_account_id });
    if (session.payment_status === "paid") {
      await recordStallCartCheckout(session, charge.stripe_account_id);
      return { paid: true };
    }
    if (session.status === "open") throw new Error("vendor checkout could not be closed");
  }
  if (charge.stripe_checkout_session_id === target && charge.status === "pending") {
    const expired = await db.rpc("expire_cart_charge", { p_charge_id: chargeId, p_session_id: target });
    if (expired.error) throw new Error("vendor checkout could not be closed");
  }
  return { paid: false };
}

export async function reconcileOpenCartCheckouts() {
  const { sweepVendorOrders } = await import("@/lib/vendor-orders");
  return sweepVendorOrders();
}

export async function markCartDispute(charge: Stripe.Charge, stripeAccount: string | null, at: string) {
  const paymentIntent = intentId(charge.payment_intent);
  if (!paymentIntent) return false;
  const row = await chargeByIntent(paymentIntent);
  if (!row) return false;
  if (stripeAccount && row.stripe_account_id && stripeAccount !== row.stripe_account_id) return false;
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const lines = await db
    .from("orders")
    .update({ disputed_at: at })
    .eq("vendor_charge_id", row.id)
    .is("disputed_at", null);
  if (lines.error) throw new Error("dispute was not recorded");
  const chargeWrite = await db.from("vendor_charges").update({ disputed_at: at }).eq("id", row.id).is("disputed_at", null);
  if (chargeWrite.error) throw new Error("dispute was not recorded");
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
  const lines = await db.from("orders").update({ disputed_at: null }).eq("vendor_charge_id", row.id);
  if (lines.error) throw new Error("dispute was not recorded");
  const chargeWrite = await db.from("vendor_charges").update({ disputed_at: null }).eq("id", row.id);
  if (chargeWrite.error) throw new Error("dispute was not recorded");
  if (restartConfirm) {
    const now = new Date().toISOString();
    const restartCharge = await db
      .from("vendor_charges")
      .update({ confirm_after: now, confirm_reminded_at: null })
      .eq("id", row.id)
      .is("confirmed_at", null)
      .in("status", ["paid", "partially_refunded", "reserved"]);
    if (restartCharge.error) throw new Error("dispute was not recorded");
    const restartLines = await db
      .from("orders")
      .update({ confirm_after: now, confirm_reminded_at: null })
      .eq("vendor_charge_id", row.id)
      .is("confirmed_at", null)
      .in("status", ["paid", "partially_refunded", "reserved"]);
    if (restartLines.error) throw new Error("dispute was not recorded");
  }
  return true;
}
