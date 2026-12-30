import {
  applicationFeeRefundCents,
  feeAfterRefund,
  type FeeParts,
  type FeeSchedule,
} from "@/lib/selling";
import { refundReplayWindow } from "@/lib/web-refund";

export type CartRefundLine = { id: string; chargeCents: number };

export type CartRefundInput = {
  id: string;
  status: string;
  amount: number;
  created: number;
  metadata: Record<string, string> | null;
};

export type CartRefundState = {
  lines: { id: string; refundedCents: number }[];
  serviceFeeRefundedCents: number;
  pending: boolean;
  full: boolean;
};

function whole(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} is outside the charge.`);
}

function take(left: number, room: number) {
  return Math.max(0, Math.min(left, room));
}

export function cartRefundState(input: {
  lines: CartRefundLine[];
  serviceFeeCents: number;
  refunds: CartRefundInput[];
}): CartRefundState {
  whole(input.serviceFeeCents, "Service fee");
  const lines = input.lines.map((line) => {
    whole(line.chargeCents, "Line");
    return { id: line.id, chargeCents: line.chargeCents, refundedCents: 0 };
  });
  const byId = new Map(lines.map((line) => [line.id, line]));
  const unique = [...new Map(input.refunds.map((refund) => [refund.id, refund])).values()];
  const pending = unique.some((refund) => refund.status === "pending" || refund.status === "requires_action");
  const succeeded = unique
    .filter((refund) => refund.status === "succeeded")
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));

  const applyUntagged = (amount: number) => {
    let left = amount;
    for (const line of lines) {
      const room = line.chargeCents - line.refundedCents;
      const used = take(left, room);
      line.refundedCents += used;
      left -= used;
    }
    return left;
  };

  let service = 0;
  for (const refund of succeeded) {
    const meta = refund.metadata ?? {};
    if (meta.scope === "item") {
      const line = byId.get(meta.order_id ?? "");
      const itemCents = Number(meta.item_cents ?? refund.amount);
      const feeCents = Number(meta.fee_cents ?? 0);
      if (line && Number.isInteger(itemCents) && itemCents > 0) {
        const used = take(itemCents, line.chargeCents - line.refundedCents);
        line.refundedCents += used;
      }
      if (Number.isInteger(feeCents) && feeCents > 0) {
        service = Math.min(input.serviceFeeCents, service + feeCents);
      }
      continue;
    }
    if (meta.scope === "order") continue;
    const leftover = applyUntagged(refund.amount);
    if (leftover > 0) service = Math.min(input.serviceFeeCents, service + leftover);
  }

  for (const refund of succeeded) {
    if ((refund.metadata ?? {}).scope !== "order") continue;
    const leftover = applyUntagged(refund.amount);
    if (leftover > 0) service = Math.min(input.serviceFeeCents, service + leftover);
  }

  const refundedItems = lines.reduce((sum, line) => sum + line.refundedCents, 0);
  const total = refundedItems + service;
  const charge = lines.reduce((sum, line) => sum + line.chargeCents, 0) + input.serviceFeeCents;
  const succeededTotal = succeeded.reduce((sum, refund) => sum + refund.amount, 0);
  if (succeededTotal > charge) throw new Error("Refund is outside the charge.");
  if (total > charge) throw new Error("Refund is outside the charge.");

  return {
    lines: lines.map((line) => ({ id: line.id, refundedCents: line.refundedCents })),
    serviceFeeRefundedCents: service,
    pending,
    full: refundedItems === lines.reduce((sum, line) => sum + line.chargeCents, 0) && service === input.serviceFeeCents,
  };
}

export function cartFeeAfterRefund(input: {
  subtotalCents: number;
  refundedSubtotalCents: number;
  schedule: FeeSchedule;
  serviceFeeCents: number;
  serviceFeeRefundedCents: number;
  cause: string | null;
}): FeeParts {
  const parts = feeAfterRefund({
    subtotalCents: input.subtotalCents,
    refundedSubtotalCents: input.refundedSubtotalCents,
    schedule: input.schedule,
    serviceFeeCents: input.serviceFeeCents,
    serviceFeeReturned: input.serviceFeeRefundedCents >= input.serviceFeeCents && input.serviceFeeCents > 0,
    retainPlatformFee: input.cause !== "vendor",
  });
  if (parts.voided) return parts;
  const kept = Math.max(0, input.serviceFeeCents - input.serviceFeeRefundedCents);
  return { ...parts, serviceFeeCents: kept };
}

export function cartApplicationFeeRefund(input: {
  applicationFeeCents: number;
  alreadyRefundedCents: number;
  subtotalCents: number;
  refundedSubtotalCents: number;
  schedule: FeeSchedule;
  serviceFeeCents: number;
  serviceFeeRefundedCents: number;
  cause: string | null;
}) {
  const parts = cartFeeAfterRefund(input);
  const stillDue = parts.voided ? 0 : parts.commissionCents + parts.flatCents + parts.serviceFeeCents;
  return Math.max(0, input.applicationFeeCents - input.alreadyRefundedCents - stillDue);
}

export function cartRefundDecision(input: {
  refunds: CartRefundInput[];
  attemptId: string | null;
  requestedAt: string | null;
  now?: number;
}): "record" | "settled" | "wait" | "release" | "create" | "review" {
  const unique = [...new Map(input.refunds.map((refund) => [refund.id, refund])).values()];
  const open = unique.some((refund) => refund.status === "pending" || refund.status === "requires_action");
  if (!input.attemptId) return open ? "wait" : "settled";
  const mine = unique.find((refund) => refund.metadata?.mr_refund_attempt === input.attemptId);
  if (open) return "wait";
  if (mine?.status === "succeeded") return "record";
  if (mine?.status === "failed" || mine?.status === "canceled") return "release";
  if (mine || !refundReplayWindow(input.requestedAt, input.now)) return "review";
  return "create";
}

export function statusAfterRefund(previous: string, refundedCents: number, chargeCents: number) {
  if (chargeCents > 0 && refundedCents >= chargeCents) return "refunded";
  if (refundedCents > 0) return "partially_refunded";
  return ["refund_pending", "partially_refunded", "refunded"].includes(previous) ? "paid" : previous;
}

export function refundMailKind(input: { actor: string | null; confirmed: boolean }) {
  if (input.actor === "shopper") return "cancelled" as const;
  if (input.actor === "vendor") return input.confirmed ? "refunded" as const : "declined" as const;
  if (input.actor === "platform") return "expired" as const;
  return "refunded" as const;
}

export { applicationFeeRefundCents };
