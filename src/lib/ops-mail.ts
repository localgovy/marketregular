import "server-only";

import { Resend } from "resend";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/constants";

/** A refund Stripe rejected, or one the sweep had to give up on. */
export async function sendRefundFailedAlert(
  order: { id: string; vendor_id: string },
  refundId?: string,
  needsReview = false,
) {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from) return false;
  const text = [
    `A refund for order ${order.id} (vendor ${order.vendor_id}) ${needsReview ? "needs review" : "failed"}.`,
    "Check the payment and refund history in Stripe before issuing another refund.",
    "An unresolved refund stays in progress until Stripe confirms the outcome.",
  ].join("\n\n");
  try {
    const { error } = await new Resend(key).emails.send({
      from,
      to: CONTACT_EMAIL,
      subject: `${SITE_NAME} refund ${needsReview ? "needs review" : "did not go through"}`,
      text,
    }, refundId ? { idempotencyKey: `refund-${needsReview ? "review" : "failed"}-${order.id}-${refundId}` } : undefined);
    if (error) {
      console.error("refund failed alert", error.name ?? "send");
      return false;
    }
    return true;
  } catch (error) {
    console.error("refund failed alert", order.id, error instanceof Error ? error.name : "send");
    return false;
  }
}

/** The hourly sweep sends this each run until Stripe accepts the key again. */
export async function sendStripeKeyAlert(problem: "missing" | "rejected") {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from) return;
  const first =
    problem === "missing"
      ? `STRIPE_SECRET_KEY is not set on the live ${SITE_NAME} site.`
      : `Stripe turned away STRIPE_SECRET_KEY on the live ${SITE_NAME} site.`;
  const text = [
    first,
    "Checkout, refunds, and payment setup fail until it is fixed. Unconfirmed orders cannot be refunded.",
    "Copy the live secret key from Stripe, set STRIPE_SECRET_KEY for Production in Vercel, then redeploy.",
    "This mail repeats each hour until the key works.",
  ].join("\n\n");
  try {
    const { error } = await new Resend(key).emails.send({
      from,
      to: CONTACT_EMAIL,
      subject: `${SITE_NAME} payments are down: Stripe key`,
      text,
    });
    if (error) console.error("stripe key alert", error.name ?? "send");
  } catch (error) {
    console.error("stripe key alert", error instanceof Error ? error.message : "send");
  }
}
