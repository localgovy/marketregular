import "server-only";

import { createHash } from "node:crypto";
import { deliverOrderMail, orderLetter, type OrderMailKind } from "@/lib/order-mail";
import { sendRefundFailedAlert } from "@/lib/ops-mail";
import { confirmationDeadline, stallMailTo } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";
import { loadVendorOrder } from "@/lib/vendor-orders";
import { refundMailKind } from "@/lib/vendor-order-refund";

type MailJob = {
  id: string;
  charge_id: string;
  kind: string;
  dedupe: string;
  actor: string | null;
  attempts: number;
  delivered: string[] | null;
  created_at: string;
};

function recipientHash(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function mailKind(job: MailJob, status: string, confirmed: boolean): OrderMailKind | "refund_failed" | "refund_review" {
  if (job.kind === "refund_failed" || job.kind === "refund_review") return job.kind;
  if (job.kind === "refunded") return refundMailKind({ actor: job.actor, confirmed });
  if (job.kind === "paid" && status === "reserved") return "reserved";
  return job.kind as OrderMailKind;
}

async function finish(jobId: string, result: "sent" | "skipped" | "defer" | "retry", error: string | null) {
  const db = createServiceClient();
  if (!db) throw new Error("cart mail database is unavailable");
  const done = await db.rpc("finish_cart_mail", {
    p_job_id: jobId,
    p_result: result,
    p_error: error,
    p_now: new Date().toISOString(),
  });
  if (done.error) throw new Error("cart mail could not be finished");
}

async function sendJob(job: MailJob) {
  const db = createServiceClient();
  if (!db) throw new Error("cart mail database is unavailable");
  const loaded = await loadVendorOrder(job.charge_id);
  if (!loaded?.lines.length) {
    await finish(job.id, "retry", "order could not be read");
    return;
  }
  const charge = loaded.charge;
  if (job.kind === "paid" && (charge.status === "cancelled" || charge.status === "refunded" || charge.status === "expired")) {
    await finish(job.id, "skipped", "order is no longer paid");
    return;
  }
  if (job.kind === "paid" && charge.status === "refund_pending") {
    await finish(job.id, "defer", "refund is still open");
    return;
  }
  if (job.kind === "reminder" && (charge.confirmed_at || charge.declined_at)) {
    await finish(job.id, "skipped", "order is no longer waiting");
    return;
  }
  const refunded = loaded.lines.reduce((sum, line) => sum + Number(line.refunded_cents ?? 0), 0) + Number(charge.service_fee_refunded_cents ?? 0);
  if (job.kind === "refunded" && (Number(charge.dispute_lost_cents ?? 0) > 0 || refunded <= Number(charge.refund_mailed_cents ?? 0))) {
    await finish(job.id, "skipped", "refund mail is not due");
    return;
  }

  if (job.kind === "refund_failed" || job.kind === "refund_review") {
    const alerted = await sendRefundFailedAlert(
      { id: charge.id, vendor_id: charge.vendor_id },
      job.dedupe,
      job.kind === "refund_review",
    );
    if (!alerted) {
      await finish(job.id, "retry", "alert was not sent");
      return;
    }
    await finish(job.id, "sent", null);
    return;
  }

  const vendor = await db.from("vendors").select("name, slug, email, claimed_by").eq("id", charge.vendor_id).maybeSingle();
  if (vendor.error || !vendor.data || typeof vendor.data.name !== "string" || typeof vendor.data.slug !== "string") {
    throw new Error("vendor could not be read");
  }
  let ownerEmail: string | null = null;
  if (typeof vendor.data.claimed_by === "string") {
    const { data } = await db.auth.admin.getUserById(vendor.data.claimed_by);
    ownerEmail = data.user?.email ?? null;
  }
  const first = loaded.lines[0]!;
  const reserved = charge.status === "reserved" || first.status === "reserved" || loaded.lines.every((line) => line.charge_cents === 0);
  const purchase = await db.from("purchases").select("id, link_version").eq("id", charge.purchase_id).maybeSingle();
  if (purchase.error) throw new Error("purchase could not be read");
  const kind = mailKind(job, charge.status, Boolean(charge.confirmed_at));
  if (kind === "refund_failed" || kind === "refund_review") return;
  const input = {
    kind,
    order: {
      id: first.id,
      item_name: loaded.lines.length === 1 ? first.item_name : `${first.item_name} and ${loaded.lines.length - 1} more`,
      quantity: loaded.lines.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0),
      charge_cents: reserved ? 0 : loaded.lines.reduce((sum, line) => sum + Number(line.charge_cents ?? 0), 0),
      service_fee_cents: reserved ? 0 : Number(charge.service_fee_cents ?? 0),
      fulfillment: first.fulfillment,
      buyer_email: first.buyer_email,
      pickup_name: first.pickup_name,
      market_name: first.market_name,
      pickup_starts_at: charge.pickup_starts_at,
      status: charge.status,
    },
    vendorId: charge.vendor_id,
    vendorName: vendor.data.name,
    vendorSlug: vendor.data.slug,
    stallEmails: stallMailTo(ownerEmail, typeof vendor.data.email === "string" ? vendor.data.email : null),
    confirmBy: confirmationDeadline(charge.confirm_after ?? charge.paid_at ?? charge.created_at),
    buyerUrl: purchase.data?.id
      ? { purchaseId: String(purchase.data.id), linkVersion: Number(purchase.data.link_version ?? 1) }
      : null,
    items: loaded.lines.map((line) => ({
      name: line.item_name,
      quantity: line.quantity,
      chargeCents: reserved ? 0 : line.charge_cents,
    })),
    hidePrice: reserved,
    refundCents: reserved ? null : job.kind === "refunded" ? refunded : null,
  };

  const recipients: Array<{ email: string; audience: "shopper" | "stall" }> = [];
  if (first.buyer_email && kind !== "reminder") recipients.push({ email: first.buyer_email, audience: "shopper" });
  if (kind !== "ready" && kind !== "pickup") {
    for (const email of input.stallEmails) recipients.push({ email, audience: "stall" });
  }
  const delivered = new Set(job.delivered ?? []);
  for (const recipient of recipients) {
    const hash = recipientHash(recipient.email);
    if (delivered.has(hash)) continue;
    const key = job.kind === "refunded"
      ? `cart-mail/${charge.id}/refunded/${refunded}/${hash}`
      : `cart-mail/${job.id}/${hash}`;
    const result = await deliverOrderMail(recipient.email, orderLetter(input, recipient.audience), key);
    if (result === "invalid") continue;
    const saved = await db.rpc("record_cart_mail_delivery", { p_job_id: job.id, p_recipient_hash: hash });
    if (saved.error) throw new Error("cart mail delivery could not be recorded");
    delivered.add(hash);
  }
  if (job.kind === "refunded") {
    const claimed = await db.rpc("claim_cart_refund_mail", { p_charge_id: charge.id, p_cents: refunded });
    if (claimed.error) throw new Error("refund mail could not be claimed");
  }
  await finish(job.id, "sent", null);
}

export async function sendCartMail(input: { chargeId?: string; vendorId?: string } = {}) {
  const db = createServiceClient();
  if (!db) throw new Error("cart mail database is unavailable");
  const claimed = await db.rpc("claim_cart_mail", {
    p_charge_id: input.chargeId ?? null,
    p_vendor_id: input.vendorId ?? null,
    p_limit: 20,
    p_now: new Date().toISOString(),
  });
  if (claimed.error) throw new Error("cart mail could not be claimed");
  const jobs = (Array.isArray(claimed.data) ? claimed.data : claimed.data ? [claimed.data] : []) as MailJob[];
  for (const job of jobs) {
    try {
      await sendJob(job);
    } catch (error) {
      await finish(job.id, "retry", error instanceof Error ? error.message : "send failed");
    }
  }
}

export async function sendCartMailQuietly(input: { chargeId?: string; vendorId?: string } = {}) {
  try {
    await sendCartMail(input);
  } catch (error) {
    console.error("cart mail", error instanceof Error ? error.message : "mail");
  }
}
