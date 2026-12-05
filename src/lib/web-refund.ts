import type Stripe from "stripe";
import { REFUND_PENDING_GRACE_MS } from "@/lib/selling";

type Refund = Pick<Stripe.Refund, "id" | "status" | "amount" | "metadata" | "created">;

export async function readWebRefunds(stripe: Stripe, paymentIntent: string, accountId: string) {
  const refunds: Refund[] = [];
  for await (const refund of stripe.refunds.list(
    { payment_intent: paymentIntent, limit: 100 },
    { stripeAccount: accountId },
  )) refunds.push(refund);
  return refunds;
}

export function webRefundDecision(input: {
  refunds: readonly Refund[];
  expected: number;
  chargeRefunded: number;
  attemptId: string | null;
  orderId: string;
  requestedAt: string | null;
  now?: number;
}) {
  const refunds = [...new Map(input.refunds.map((refund) => [refund.id, refund])).values()];
  const settled = Math.min(input.expected, refunds.reduce(
    (sum, refund) => sum + (refund.status === "succeeded" ? refund.amount : 0), 0,
  ));
  const mine = refunds.find((refund) =>
    input.attemptId &&
    refund.metadata?.mr_refund_attempt === input.attemptId &&
    refund.metadata?.order_id === input.orderId,
  );
  if (settled >= input.expected) return { settled, action: "complete" } as const;
  if (refunds.some(({ status }) => status !== "succeeded" && status !== "failed" && status !== "canceled")) {
    return { settled, action: "wait" } as const;
  }
  // Neither an old failure nor a legacy refund without a claim marker can
  // release this claim. Compare with the charge before asking for the remainder.
  if (input.chargeRefunded !== settled) return { settled, action: "wait" } as const;
  if (mine?.status === "failed" || mine?.status === "canceled") {
    return { settled, action: "release", refundId: mine.id } as const;
  }
  if (mine || !input.attemptId || !refundReplayWindow(input.requestedAt, input.now)) {
    return { settled, action: "review" } as const;
  }
  return { settled, action: "create" } as const;
}

/** A pending or newly succeeded card refund can still fail. Do not return the platform fee yet. */
export function chargeRefundFeeReady(
  refunds: readonly { status: string; created?: number }[],
  now = Date.now(),
) {
  if (refunds.some((refund) => refund.status !== "succeeded" && refund.status !== "failed" && refund.status !== "canceled")) {
    return false;
  }
  const succeeded = refunds.filter((refund) => refund.status === "succeeded");
  if (!succeeded.length) return true;
  const newest = Math.max(...succeeded.map((refund) => refund.created ?? Number.POSITIVE_INFINITY));
  return Number.isFinite(newest) && now - newest * 1000 >= REFUND_PENDING_GRACE_MS;
}

// Stripe may prune an idempotency key after 24 hours. Do not retry an
// unresolved request past that window using a key that may no longer exist.
export function refundReplayWindow(requestedAt: string | null, now = Date.now()) {
  const at = requestedAt ? Date.parse(requestedAt) : NaN;
  return Number.isFinite(at) && now - at < 23 * 60 * 60 * 1000;
}

export async function requestWebRefund(stripe: Stripe, input: {
  accountId: string;
  paymentIntent: string;
  orderId: string;
  attemptId: string;
}) {
  // Omitting amount requests the remaining balance and keeps the parameters
  // identical if the request times out and must be replayed.
  await stripe.refunds.create({
    payment_intent: input.paymentIntent,
    metadata: { order_id: input.orderId, mr_refund_attempt: input.attemptId },
  }, {
    stripeAccount: input.accountId,
    idempotencyKey: `web-refund-${input.orderId}-${input.attemptId}`,
  });
}

export type FeeRefundAttempt = { id: string; before: number; amount: number; at: string };

export async function settleWebRefundFee(input: {
  read: () => Promise<{ returned: number; due: number }>;
  start: (before: number, amount: number) => Promise<FeeRefundAttempt | null>;
  complete: (attempt: FeeRefundAttempt) => Promise<void>;
  send: (attempt: FeeRefundAttempt) => Promise<void>;
  attempt: FeeRefundAttempt | null;
}) {
  const state = await input.read();
  const attempt = input.attempt ?? (state.due > 0 ? await input.start(state.returned, state.due) : null);
  if (!attempt) return state.due === 0;
  if (state.returned < attempt.before + attempt.amount) {
    if (!refundReplayWindow(attempt.at)) throw new Error("application fee refund needs review");
    await input.send(attempt);
    // On a timeout or crash the work stays queued; a later run checks the fee
    // balance before replaying the same amount and key.
    const updated = await input.read();
    if (updated.returned < attempt.before + attempt.amount) return false;
  }
  await input.complete(attempt);
  return (await input.read()).due === 0;
}
