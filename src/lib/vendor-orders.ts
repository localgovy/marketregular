import "server-only";

import type Stripe from "stripe";
import { sendOrderMail } from "@/lib/order-mail";
import { sendRefundFailedAlert } from "@/lib/ops-mail";
import { chargeRefundFeeReady, readWebRefunds, settleWebRefundFee } from "@/lib/web-refund";
import {
  cartApplicationFeeRefund,
  cartFeeAfterRefund,
  cartRefundDecision,
  cartRefundState,
  refundMailKind,
  statusAfterRefund,
  type CartRefundInput,
} from "@/lib/vendor-order-refund";
import {
  CONFIRM_REMINDER_MS,
  confirmationDeadline,
  stallMailTo,
  torontoDate,
} from "@/lib/selling";
import { getStripe } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vendor-portal";

type ChargeRow = {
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
  paid_at: string | null;
  confirmed_at: string | null;
  declined_at: string | null;
  disputed_at: string | null;
  ready_at: string | null;
  picked_up_at: string | null;
  pickup_starts_at: string | null;
  pickup_ends_at: string | null;
  pickup_on: string | null;
  pickup_code: string | null;
  checkout_expires_at: string | null;
  created_at: string;
  refund_cause: string | null;
  refund_version: number;
  refund_attempt_id: string | null;
  refund_requested_at: string | null;
  refund_scope: string | null;
  refund_order_id: string | null;
  service_fee_refunded_cents: number;
  fee_pending: boolean;
  confirm_after: string | null;
  confirm_reminded_at: string | null;
  pickup_reminded_at: string | null;
  payment_application_fee_cents: number | null;
  refund_actor: string | null;
  refund_failed_at: string | null;
  refund_fee_attempt: { id: string; before: number; amount: number; at: string } | null;
  dispute_lost_cents: number;
};

type LineRow = {
  id: string;
  item_name: string;
  quantity: number;
  charge_cents: number;
  refunded_cents: number;
  status: string;
  buyer_email: string | null;
  pickup_name: string | null;
  market_name: string | null;
  fulfillment: string;
  created_at: string;
  seller_user_id: string | null;
};

function service() {
  return createServiceClient();
}

function torontoHour(now: Date) {
  return Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      hour: "numeric",
      hour12: false,
    }).format(now),
  );
}

function torontoTomorrow(now: Date) {
  const today = torontoDate(now);
  const [year, month, day] = today.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + 1));
  return next.toISOString().slice(0, 10);
}

export async function loadVendorOrder(chargeId: string) {
  const db = service();
  if (!db || !isUuid(chargeId)) return null;
  const charge = await db.from("vendor_charges").select("*").eq("id", chargeId).maybeSingle();
  if (charge.error) throw new Error("vendor order could not be read");
  if (!charge.data) return null;
  const lines = await db
    .from("orders")
    .select("id, item_name, quantity, charge_cents, refunded_cents, status, buyer_email, pickup_name, market_name, fulfillment, created_at, seller_user_id")
    .eq("vendor_charge_id", chargeId)
    .order("created_at")
    .order("id");
  if (lines.error) throw new Error("vendor order lines could not be read");
  return { charge: charge.data as ChargeRow, lines: (lines.data ?? []) as LineRow[] };
}

async function ownsVendorOrder(vendorId: string, chargeId: string, userId: string) {
  const loaded = await loadVendorOrder(chargeId);
  if (!loaded || loaded.charge.vendor_id !== vendorId) return null;
  const db = service();
  if (!db) return null;
  const vendor = await db.from("vendors").select("claimed_by").eq("id", vendorId).maybeSingle();
  if (vendor.error) throw new Error("vendor order could not be read");
  if (vendor.data?.claimed_by !== userId) return null;
  if (loaded.lines.some((line) => line.seller_user_id !== userId)) return null;
  return loaded;
}

export async function mailVendorOrder(
  chargeId: string,
  kind: "paid" | "reserved" | "confirmed" | "ready" | "declined" | "cancelled" | "refunded" | "expired" | "pickup" | "reminder",
  refundCents?: number,
) {
  const loaded = await loadVendorOrder(chargeId);
  if (!loaded?.lines.length) return;
  const db = service();
  if (!db) return;
  const { data: vendor, error } = await db
    .from("vendors")
    .select("name, slug, email, claimed_by")
    .eq("id", loaded.charge.vendor_id)
    .maybeSingle();
  if (error || !vendor || typeof vendor.name !== "string" || typeof vendor.slug !== "string") return;
  let ownerEmail: string | null = null;
  if (typeof vendor.claimed_by === "string") {
    try {
      const { data } = await db.auth.admin.getUserById(vendor.claimed_by);
      ownerEmail = data.user?.email ?? null;
    } catch {
      ownerEmail = null;
    }
  }
  const first = loaded.lines[0]!;
  const reserved = loaded.charge.status === "reserved" || first.status === "reserved" || loaded.lines.every((line) => line.charge_cents === 0);
  const purchase = await db.from("purchases").select("id, link_version").eq("id", loaded.charge.purchase_id).maybeSingle();
  try {
    await sendOrderMail({
      kind: reserved && kind === "paid" ? "reserved" : kind,
      order: {
        id: first.id,
        item_name: loaded.lines.length === 1 ? first.item_name : `${first.item_name} and ${loaded.lines.length - 1} more`,
        quantity: loaded.lines.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0),
        charge_cents: reserved ? 0 : loaded.lines.reduce((sum, line) => sum + Number(line.charge_cents ?? 0), 0),
        service_fee_cents: reserved ? 0 : Number(loaded.charge.service_fee_cents ?? 0),
        fulfillment: first.fulfillment,
        buyer_email: first.buyer_email,
        pickup_name: first.pickup_name,
        market_name: first.market_name,
        pickup_starts_at: loaded.charge.pickup_starts_at,
        status: loaded.charge.status,
      },
      vendorId: loaded.charge.vendor_id,
      vendorName: vendor.name,
      vendorSlug: vendor.slug,
      stallEmails: stallMailTo(ownerEmail, typeof vendor.email === "string" ? vendor.email : null),
      confirmBy: confirmationDeadline(loaded.charge.confirm_after ?? loaded.charge.paid_at),
      buyerUrl: purchase.data?.id
        ? { purchaseId: String(purchase.data.id), linkVersion: Number(purchase.data.link_version ?? 1) }
        : null,
      items: loaded.lines.map((line) => ({
        name: line.item_name,
        quantity: line.quantity,
        chargeCents: reserved ? 0 : line.charge_cents,
      })),
      hidePrice: reserved,
      refundCents: reserved ? null : refundCents ?? null,
    });
  } catch (err) {
    console.error("vendor order mail", kind, err instanceof Error ? err.message : "mail");
  }
}

export async function confirmVendorOrder(input: { vendorId: string; chargeId: string; userId: string }) {
  const db = service();
  if (!db) return { error: "Could not confirm that order." as const };
  const { data, error } = await db.rpc("confirm_cart_charge", {
    p_charge_id: input.chargeId,
    p_vendor_id: input.vendorId,
    p_user_id: input.userId,
    p_now: new Date().toISOString(),
  });
  if (error) return { error: "Could not confirm that order." as const };
  if (data === "already") return { error: null, message: "Confirmed." as const };
  if (data !== "confirmed") return { error: "That order can no longer be confirmed." as const };
  await mailVendorOrder(input.chargeId, "confirmed");
  return { error: null, message: "Confirmed." as const };
}

async function createClaimedRefund(chargeId: string) {
  const loaded = await loadVendorOrder(chargeId);
  if (!loaded?.charge.refund_attempt_id) return;
  if (!loaded.charge.stripe_payment_intent_id || !loaded.charge.stripe_account_id) {
    throw new Error("That payment is not ready to refund.");
  }
  const stripe = getStripe();
  if (!stripe) throw new Error("Payments are not available yet.");
  const scope = loaded.charge.refund_scope === "item" ? "item" : "order";
  const line = loaded.lines.find((row) => row.id === loaded.charge.refund_order_id);
  const itemCents = line ? line.charge_cents - line.refunded_cents : 0;
  const othersOpen = loaded.lines.some((row) => row.id !== line?.id && row.charge_cents > row.refunded_cents);
  const feeCents = scope === "order" || !othersOpen
    ? Math.max(0, loaded.charge.service_fee_cents - loaded.charge.service_fee_refunded_cents)
    : 0;
  const amount = scope === "item" ? itemCents + feeCents : undefined;
  await stripe.refunds.create(
    {
      payment_intent: loaded.charge.stripe_payment_intent_id,
      ...(amount != null ? { amount } : {}),
      metadata: {
        vendor_charge_id: chargeId,
        scope,
        order_id: line?.id ?? "",
        item_cents: String(scope === "item" ? itemCents : 0),
        fee_cents: String(feeCents),
        cause: loaded.charge.refund_cause ?? "vendor",
        mr_refund_attempt: loaded.charge.refund_attempt_id,
      },
    },
    {
      stripeAccount: loaded.charge.stripe_account_id,
      idempotencyKey: `cart-refund-${chargeId}-${loaded.charge.refund_attempt_id}`,
    },
  );
}

async function refundSequence(input: {
  chargeId: string;
  scope: "order" | "item";
  orderId?: string | null;
  cause: "shopper" | "vendor";
  actor: "shopper" | "vendor" | "platform" | "no_show";
}) {
  const loaded = await loadVendorOrder(input.chargeId);
  if (!loaded) return { error: "That order is missing." as const };
  if (loaded.charge.status === "reserved") {
    const db = service();
    if (!db) return { error: "Could not cancel that reservation." as const };
    const cancelled = await db.rpc("cancel_cart_reservation", {
      p_charge_id: input.chargeId,
      p_actor: input.actor,
      p_cause: input.cause,
      p_now: new Date().toISOString(),
    });
    if (cancelled.error) throw new Error("reservation could not be cancelled");
    if (cancelled.data !== true) return { error: "That order can no longer be changed." as const };
    await mailVendorOrder(input.chargeId, input.actor === "vendor" ? "declined" : input.actor === "platform" ? "expired" : "cancelled");
    return { error: null, message: "The reservation is cancelled. Nothing was charged." as const };
  }

  const db = service();
  if (!db) return { error: "Could not refund that order." as const };
  const claimed = await db.rpc("claim_cart_refund", {
    p_charge_id: input.chargeId,
    p_scope: input.scope,
    p_order_id: input.orderId ?? null,
    p_cause: input.cause,
    p_actor: input.actor,
  });
  if (claimed.error) throw new Error("refund could not be claimed");
  const attemptId = typeof claimed.data === "string" ? claimed.data : null;
  if (!attemptId) {
    const again = await loadVendorOrder(input.chargeId);
    if (again?.charge.status === "refund_pending") return { error: "A refund for this order is already in progress." as const };
    return { error: "That order can no longer be changed." as const };
  }

  try {
    await createClaimedRefund(input.chargeId);
  } catch (err) {
    console.error("vendor order refund", err instanceof Error ? err.message : "stripe");
  }
  await reconcileVendorOrder(input.chargeId);
  return { error: null, message: "The refund is on its way." as const };
}

export async function declineVendorOrder(input: { vendorId: string; chargeId: string; userId: string }) {
  const loaded = await ownsVendorOrder(input.vendorId, input.chargeId, input.userId);
  if (!loaded) return { error: "That order is not yours." as const };
  if (loaded.charge.confirmed_at) return { error: "This order is already confirmed." as const };
  return refundSequence({ chargeId: input.chargeId, scope: "order", cause: "vendor", actor: "vendor" });
}

export async function refundVendorOrder(input: {
  vendorId: string;
  chargeId: string;
  userId: string;
  orderId?: string;
  cause: "shopper" | "vendor";
}) {
  const loaded = await ownsVendorOrder(input.vendorId, input.chargeId, input.userId);
  if (!loaded) return { error: "That order is not yours." as const };
  if (!loaded.charge.confirmed_at) return { error: "Confirm or decline this order first." as const };
  return refundSequence({
    chargeId: input.chargeId,
    scope: input.orderId ? "item" : "order",
    orderId: input.orderId ?? null,
    cause: input.cause,
    actor: "vendor",
  });
}

export async function markVendorOrder(input: {
  vendorId: string;
  chargeId: string;
  userId: string;
  step: "ready" | "picked_up";
}) {
  const db = service();
  if (!db) return { error: "Could not update that order." as const };
  const { data, error } = await db.rpc("set_cart_handover", {
    p_charge_id: input.chargeId,
    p_vendor_id: input.vendorId,
    p_user_id: input.userId,
    p_step: input.step,
    p_now: new Date().toISOString(),
  });
  if (error || data !== true) return { error: "Could not update that order." as const };
  if (input.step === "ready") await mailVendorOrder(input.chargeId, "ready");
  return { error: null, message: input.step === "ready" ? "Marked ready for pickup." : "Marked as picked up." };
}

export async function cancelPurchaseOrder(input: { purchaseId: string; chargeId: string }) {
  const loaded = await loadVendorOrder(input.chargeId);
  if (!loaded || loaded.charge.purchase_id !== input.purchaseId) return { error: "That order is missing." as const };
  if (loaded.charge.confirmed_at) return { error: "This order can no longer be cancelled here." as const };
  return refundSequence({ chargeId: input.chargeId, scope: "order", cause: "shopper", actor: "shopper" });
}

export async function reportOrderNoShow(input: { purchaseId: string; chargeId: string }) {
  const loaded = await loadVendorOrder(input.chargeId);
  if (!loaded || loaded.charge.purchase_id !== input.purchaseId) return { error: "That order is missing." as const };
  const now = Date.now();
  if (!loaded.charge.pickup_starts_at || !loaded.charge.pickup_ends_at) return { error: "That report is closed." as const };
  if (now < Date.parse(loaded.charge.pickup_starts_at) || now > Date.parse(loaded.charge.pickup_ends_at)) {
    return { error: "That report is closed." as const };
  }
  return refundSequence({ chargeId: input.chargeId, scope: "order", cause: "vendor", actor: "no_show" });
}

export async function cancelByMarketRegular(input: { chargeId: string; reason: string }) {
  void input.reason;
  const loaded = await loadVendorOrder(input.chargeId);
  if (!loaded) return { error: "That order is missing." as const };
  if (loaded.charge.status === "cancelled" || loaded.charge.status === "refunded") {
    return { error: null, message: "The refund is on its way." as const };
  }
  return refundSequence({ chargeId: input.chargeId, scope: "order", cause: "vendor", actor: "platform" });
}

function asRefunds(refunds: Array<Pick<Stripe.Refund, "id" | "status" | "amount" | "created" | "metadata">>): CartRefundInput[] {
  return refunds.map((refund) => ({
    id: refund.id,
    status: refund.status ?? "pending",
    amount: refund.amount,
    created: refund.created,
    metadata: refund.metadata ?? null,
  }));
}

function refundsForCharge(
  refunds: Array<Pick<Stripe.Refund, "id" | "status" | "amount" | "created" | "metadata">>,
  loaded: { charge: ChargeRow; lines: LineRow[] },
) {
  const listed = asRefunds(refunds);
  const lost = Number(loaded.charge.dispute_lost_cents ?? 0);
  if (lost <= 0) return listed;
  const chargeCents = loaded.lines.reduce((sum, line) => sum + line.charge_cents, 0) + loaded.charge.service_fee_cents;
  const already = listed.filter((refund) => refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
  const amount = Math.min(lost, Math.max(0, chargeCents - already));
  if (amount <= 0) return listed;
  return [...listed, { id: "dispute", status: "succeeded", amount, created: 0, metadata: { scope: "order" } }];
}

export async function reconcileVendorOrder(chargeId: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) throw new Error("vendor refund was not recorded");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const loaded = await loadVendorOrder(chargeId);
    if (!loaded?.charge.stripe_payment_intent_id || !loaded.charge.stripe_account_id) return;
    let refunds = await readWebRefunds(stripe, loaded.charge.stripe_payment_intent_id, loaded.charge.stripe_account_id);
    let counted = refundsForCharge(refunds, loaded);
    let state = cartRefundState({
      lines: loaded.lines.map((line) => ({ id: line.id, chargeCents: line.charge_cents })),
      serviceFeeCents: loaded.charge.service_fee_cents,
      refunds: counted,
    });
    let decision = cartRefundDecision({
      refunds: counted,
      attemptId: loaded.charge.refund_attempt_id,
      requestedAt: loaded.charge.refund_requested_at,
    });
    if (state.full && !state.pending && (decision === "create" || decision === "review")) decision = "settled";
    if (decision === "create" && loaded.charge.refund_attempt_id) {
      try {
        await createClaimedRefund(chargeId);
      } catch (err) {
        console.error("vendor order refund", err instanceof Error ? err.message : "stripe");
        return;
      }
      refunds = await readWebRefunds(stripe, loaded.charge.stripe_payment_intent_id, loaded.charge.stripe_account_id);
      counted = refundsForCharge(refunds, loaded);
      state = cartRefundState({
        lines: loaded.lines.map((line) => ({ id: line.id, chargeCents: line.charge_cents })),
        serviceFeeCents: loaded.charge.service_fee_cents,
        refunds: counted,
      });
      decision = cartRefundDecision({
        refunds: counted,
        attemptId: loaded.charge.refund_attempt_id,
        requestedAt: loaded.charge.refund_requested_at,
      });
      if (state.full && !state.pending && (decision === "create" || decision === "review")) decision = "settled";
    }
    const holding = state.pending || decision === "wait" || decision === "review";
    const payload = state.lines.map((line) => {
      const previous = loaded.lines.find((row) => row.id === line.id);
      const status = holding
        ? previous?.status ?? "paid"
        : statusAfterRefund(previous?.status ?? "paid", line.refundedCents, previous?.charge_cents ?? 0);
      return { id: line.id, refunded_cents: line.refundedCents, status };
    });
    const anyRefund = state.lines.some((line) => line.refundedCents > 0) || state.serviceFeeRefundedCents > 0;
    const chargeStatus = holding
      ? "refund_pending"
      : state.full
        ? "refunded"
        : anyRefund
          ? "partially_refunded"
          : statusAfterRefund(loaded.charge.status, 0, 1);
    const release = !holding && ["record", "release", "settled"].includes(decision);
    const unchanged = !loaded.charge.refund_attempt_id
      && loaded.charge.status === chargeStatus
      && loaded.charge.service_fee_refunded_cents === state.serviceFeeRefundedCents
      && payload.every((line) => {
        const previous = loaded.lines.find((row) => row.id === line.id);
        return previous?.refunded_cents === line.refunded_cents && previous.status === line.status;
      });
    if (unchanged) {
      if (loaded.charge.fee_pending || loaded.charge.refund_fee_attempt) await settleVendorOrderFee(chargeId);
      return;
    }
    const applied = await db.rpc("apply_cart_refund", {
      p_charge_id: chargeId,
      p_expected_version: loaded.charge.refund_version,
      p_lines: payload,
      p_service_cents: state.serviceFeeRefundedCents,
      p_charge_status: chargeStatus,
      p_release: release,
    });
    if (applied.error) throw new Error("vendor refund was not recorded");
    if (applied.data === false) continue;
    if (!holding) await settleVendorOrderFee(chargeId);
    const failedRefund = counted.some((refund) => refund.status === "failed" || refund.status === "canceled");
    if (decision === "release" || (failedRefund && !holding)) {
      const marked = await db.from("vendor_charges").update({ refund_failed_at: new Date().toISOString() }).eq("id", chargeId).is("refund_failed_at", null).select("id");
      if (marked.error) throw new Error("vendor refund was not recorded");
      if (marked.data?.length) await sendRefundFailedAlert({ id: chargeId, vendor_id: loaded.charge.vendor_id });
    }
    if (decision === "review" && !loaded.charge.refund_failed_at) {
      const marked = await db.from("vendor_charges").update({ refund_failed_at: new Date().toISOString() }).eq("id", chargeId).is("refund_failed_at", null).select("id");
      if (marked.error) throw new Error("vendor refund was not recorded");
      if (marked.data?.length) await sendRefundFailedAlert({ id: chargeId, vendor_id: loaded.charge.vendor_id }, undefined, true);
    }
    if (!holding) {
      const refunded = state.lines.reduce((sum, line) => sum + line.refundedCents, 0) + state.serviceFeeRefundedCents;
      const claimed = await db.rpc("claim_cart_refund_mail", { p_charge_id: chargeId, p_cents: refunded });
      if (claimed.error) throw new Error("vendor refund was not recorded");
      if (claimed.data === true && Number(loaded.charge.dispute_lost_cents ?? 0) <= 0) {
        await mailVendorOrder(
          chargeId,
          refundMailKind({ actor: loaded.charge.refund_actor, confirmed: Boolean(loaded.charge.confirmed_at) }),
          refunded,
        );
      }
    }
    return;
  }
  throw new Error("vendor refund was not recorded");
}

async function settleVendorOrderFee(chargeId: string) {
  const loaded = await loadVendorOrder(chargeId);
  if (!loaded) return;
  if (!loaded.charge.fee_pending && !loaded.charge.refund_fee_attempt) return;
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db || !loaded.charge.stripe_payment_intent_id || !loaded.charge.stripe_account_id) return;
  const refunds = await readWebRefunds(stripe, loaded.charge.stripe_payment_intent_id, loaded.charge.stripe_account_id);
  if (!chargeRefundFeeReady(refunds)) return;
  const intent = await stripe.paymentIntents.retrieve(
    loaded.charge.stripe_payment_intent_id,
    { expand: ["latest_charge"] },
    { stripeAccount: loaded.charge.stripe_account_id },
  );
  const latest = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const feeId = latest && typeof latest.application_fee === "string"
    ? latest.application_fee
    : latest && latest.application_fee && typeof latest.application_fee === "object"
      ? latest.application_fee.id
      : null;
  if (!feeId) return;
  const refundedSubtotal = loaded.lines.reduce((sum, line) => sum + line.refunded_cents, 0);
  const done = await settleWebRefundFee({
    attempt: loaded.charge.refund_fee_attempt,
    async read() {
      const fee = await stripe.applicationFees.retrieve(feeId);
      return {
        returned: fee.amount_refunded,
        due: cartApplicationFeeRefund({
          applicationFeeCents: fee.amount,
          alreadyRefundedCents: fee.amount_refunded,
          subtotalCents: loaded.charge.subtotal_cents,
          refundedSubtotalCents: refundedSubtotal,
          schedule: { commissionBps: loaded.charge.commission_bps, flatCents: loaded.charge.flat_fee_cents },
          serviceFeeCents: loaded.charge.service_fee_cents,
          serviceFeeRefundedCents: loaded.charge.service_fee_refunded_cents,
          cause: loaded.charge.refund_cause,
        }),
      };
    },
    async start(before, amount) {
      const attempt = { id: crypto.randomUUID(), before, amount, at: new Date().toISOString() };
      const saved = await db.from("vendor_charges").update({ refund_fee_attempt: attempt })
        .eq("id", chargeId).is("refund_fee_attempt", null).eq("refund_version", loaded.charge.refund_version).select("id");
      if (saved.error) throw new Error("application fee refund could not be claimed");
      return saved.data?.length ? attempt : null;
    },
    async send(attempt) {
      await stripe.applicationFees.createRefund(feeId, { amount: attempt.amount }, {
        idempotencyKey: `cart-fee-${attempt.id}`,
      });
    },
    async complete(attempt) {
      const cleared = await db.from("vendor_charges").update({ refund_fee_attempt: null })
        .eq("id", chargeId).eq("refund_fee_attempt->>id", attempt.id);
      if (cleared.error) throw new Error("application fee refund could not be completed");
    },
  });
  if (!done) return;
  const parts = cartFeeAfterRefund({
    subtotalCents: loaded.charge.subtotal_cents,
    refundedSubtotalCents: refundedSubtotal,
    schedule: { commissionBps: loaded.charge.commission_bps, flatCents: loaded.charge.flat_fee_cents },
    serviceFeeCents: loaded.charge.service_fee_cents,
    serviceFeeRefundedCents: loaded.charge.service_fee_refunded_cents,
    cause: loaded.charge.refund_cause,
  });
  const recorded = await db.rpc("record_cart_fee", {
    p_charge_id: chargeId,
    p_version: loaded.charge.refund_version,
    p_percent: parts.commissionCents,
    p_flat: parts.flatCents,
    p_service: parts.serviceFeeCents,
    p_voided: parts.voided,
    p_earned_on: torontoDate(loaded.charge.paid_at ? new Date(loaded.charge.paid_at) : new Date()),
  });
  if (recorded.error) throw new Error("vendor fee was not recorded");
}

async function expireUnlinkedPending(charge: { id: string; created_at?: string; pickup_ends_at?: string | null; checkout_expires_at?: string | null }, now: Date) {
  const db = service();
  if (!db) return;
  const created = charge.created_at ? Date.parse(charge.created_at) : NaN;
  const closed = charge.pickup_ends_at && Date.parse(charge.pickup_ends_at) <= now.getTime();
  const expiredWindow = charge.checkout_expires_at && Date.parse(charge.checkout_expires_at) <= now.getTime();
  const stale = Number.isFinite(created) && now.getTime() - created >= 2 * 60 * 60 * 1000;
  if (!closed && !expiredWindow && !stale) return;
  const expired = await db.rpc("expire_cart_charge", { p_charge_id: charge.id, p_session_id: null });
  if (expired.error) throw new Error("vendor order sweep could not expire a charge");
}

export async function closeOpenCartPayments(vendorId: string) {
  const db = service();
  const stripe = getStripe();
  if (!db) throw new Error("vendor order sweep database is unavailable");
  let failures = 0;
  let after: string | null = null;
  for (;;) {
    let query = db
      .from("vendor_charges")
      .select("id, status, stripe_checkout_session_id, stripe_account_id")
      .eq("vendor_id", vendorId)
      .eq("status", "pending")
      .order("id")
      .limit(40);
    if (after) query = query.gt("id", after);
    const page = await query;
    if (page.error) throw new Error("vendor order sweep could not read charges");
    const rows = page.data ?? [];
    if (!rows.length) break;
    for (const row of rows) {
      after = String(row.id);
      try {
        if (typeof row.stripe_checkout_session_id === "string" && typeof row.stripe_account_id === "string" && stripe) {
          let session = await stripe.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, { stripeAccount: row.stripe_account_id });
          if (session.status === "open") {
            try {
              session = await stripe.checkout.sessions.expire(row.stripe_checkout_session_id, {}, { stripeAccount: row.stripe_account_id });
            } catch {
              session = await stripe.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, { stripeAccount: row.stripe_account_id });
            }
          }
          if (session.payment_status === "paid") {
            const { recordStallCartCheckout } = await import("@/lib/app-cart-payments");
            await recordStallCartCheckout(session, row.stripe_account_id);
          } else if (session.status === "expired") {
            const expired = await db.rpc("expire_cart_charge", { p_charge_id: row.id, p_session_id: row.stripe_checkout_session_id });
            if (expired.error) throw new Error("vendor checkout could not be closed");
          }
        } else {
          const expired = await db.rpc("expire_cart_charge", { p_charge_id: row.id, p_session_id: null });
          if (expired.error) throw new Error("vendor checkout could not be closed");
        }
      } catch (err) {
        failures += 1;
        console.error("vendor cart pause", row.id, err instanceof Error ? err.message : "failed");
      }
    }
    if (rows.length < 40) break;
  }
  return failures;
}

type SweepQuery = {
  eq: (column: string, value: unknown) => SweepQuery;
  is: (column: string, value: unknown) => SweepQuery;
  in: (column: string, values: unknown[]) => SweepQuery;
  not: (column: string, operator: string, value: unknown) => SweepQuery;
  gt: (column: string, value: unknown) => SweepQuery;
};

async function sweepPages(
  db: NonNullable<ReturnType<typeof service>>,
  vendorId: string | undefined,
  build: (query: SweepQuery) => SweepQuery,
  visit: (row: Record<string, unknown>) => Promise<void>,
) {
  let failures = 0;
  let after: string | null = null;
  for (;;) {
    let query = db
      .from("vendor_charges")
      .select("id, status, stripe_checkout_session_id, stripe_account_id, confirmed_at, pickup_ends_at, pickup_on, paid_at, confirm_after, fee_pending, pickup_reminded_at, confirm_reminded_at, checkout_expires_at, created_at, disputed_at, declined_at, refund_failed_at")
      .order("id")
      .limit(40);
    query = build(query as unknown as SweepQuery) as unknown as typeof query;
    if (vendorId) query = query.eq("vendor_id", vendorId);
    if (after) query = query.gt("id", after);
    const page = await query;
    if (page.error) throw new Error("vendor order sweep could not read charges");
    const rows = page.data ?? [];
    if (!rows.length) break;
    for (const row of rows) {
      after = String(row.id);
      try {
        await visit(row as Record<string, unknown>);
      } catch (err) {
        failures += 1;
        console.error("vendor order sweep", row.id, err instanceof Error ? err.message : "failed");
      }
    }
    if (rows.length < 40) break;
  }
  return failures;
}

export async function sweepVendorOrders(now = new Date(), vendorId?: string) {
  const db = service();
  const stripe = getStripe();
  if (!db) throw new Error("vendor order sweep database is unavailable");
  const reminderDay = torontoTomorrow(now);
  const afterFive = torontoHour(now) >= 17;
  let failures = 0;

  failures += await sweepPages(db, vendorId, (query) => query.eq("status", "pending"), async (row) => {
    if (typeof row.stripe_checkout_session_id === "string" && typeof row.stripe_account_id === "string" && stripe) {
      const session = await stripe.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, { stripeAccount: row.stripe_account_id });
      if (session.payment_status === "paid") {
        const { recordStallCartCheckout } = await import("@/lib/app-cart-payments");
        await recordStallCartCheckout(session, row.stripe_account_id);
      } else if (session.status === "expired") {
        const expired = await db.rpc("expire_cart_charge", { p_charge_id: row.id, p_session_id: row.stripe_checkout_session_id });
        if (expired.error) throw new Error("vendor order sweep could not expire a charge");
      }
    } else if (!row.stripe_checkout_session_id) {
      await expireUnlinkedPending(row as { id: string; created_at?: string; pickup_ends_at?: string | null; checkout_expires_at?: string | null }, now);
    }
  });

  failures += await sweepPages(db, vendorId, (query) => query.eq("status", "refund_pending"), async (row) => {
    const failedAt = typeof row.refund_failed_at === "string" ? Date.parse(row.refund_failed_at) : NaN;
    if (Number.isFinite(failedAt) && now.getTime() - failedAt < 24 * 60 * 60 * 1000) return;
    await reconcileVendorOrder(String(row.id));
  });

  failures += await sweepPages(db, vendorId, (query) => query.eq("fee_pending", true), async (row) => {
    await settleVendorOrderFee(String(row.id));
  });

  failures += await sweepPages(
    db,
    vendorId,
    (query) => query.is("confirmed_at", null).is("declined_at", null).in("status", ["paid", "partially_refunded", "reserved"]),
    async (row) => {
      if (row.disputed_at) return;
      const failedAt = typeof row.refund_failed_at === "string" ? Date.parse(row.refund_failed_at) : NaN;
      if (Number.isFinite(failedAt) && now.getTime() - failedAt < 24 * 60 * 60 * 1000) return;
      const anchor = (typeof row.confirm_after === "string" && row.confirm_after)
        || (typeof row.paid_at === "string" && row.paid_at)
        || (typeof row.created_at === "string" && row.created_at)
        || null;
      const expired = Boolean(anchor && Date.parse(anchor) + 24 * 60 * 60 * 1000 <= now.getTime());
      const closed = Boolean(typeof row.pickup_ends_at === "string" && Date.parse(row.pickup_ends_at) <= now.getTime());
      if (expired || closed) {
        await cancelByMarketRegular({ chargeId: String(row.id), reason: closed ? "closed" : "expired" });
      } else if (anchor && !row.confirm_reminded_at && Date.parse(anchor) + CONFIRM_REMINDER_MS <= now.getTime()) {
        const marked = await db
          .from("vendor_charges")
          .update({ confirm_reminded_at: now.toISOString() })
          .eq("id", row.id)
          .is("confirm_reminded_at", null)
          .is("confirmed_at", null)
          .select("id");
        if (marked.error) throw new Error("vendor reminder could not be recorded");
        if (marked.data?.length) await mailVendorOrder(String(row.id), "reminder");
      }
    },
  );

  if (afterFive) {
    failures += await sweepPages(
      db,
      vendorId,
      (query) => query.not("confirmed_at", "is", null).eq("pickup_on", reminderDay).is("pickup_reminded_at", null).in("status", ["paid", "reserved", "partially_refunded"]),
      async (row) => {
        const marked = await db
          .from("vendor_charges")
          .update({ pickup_reminded_at: now.toISOString() })
          .eq("id", row.id)
          .is("pickup_reminded_at", null)
          .select("id");
        if (marked.error) throw new Error("pickup reminder could not be recorded");
        if (marked.data?.length) await mailVendorOrder(String(row.id), "pickup");
      },
    );
  }

  return failures;
}
