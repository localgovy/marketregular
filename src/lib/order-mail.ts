import "server-only";

import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { formatPrice } from "@/lib/format";
import { sanitizeMailHeader } from "@/lib/mail-header";
import { orderLinkKey, signOrderLink } from "@/lib/order-link";
import { formatTorontoStamp, fulfillmentLabel } from "@/lib/selling";
import { Resend } from "resend";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export type OrderMailKind =
  | "paid"
  | "reserved"
  | "ready"
  | "confirmed"
  | "cancelled"
  | "declined"
  | "refunded"
  | "expired"
  | "pickup"
  | "reminder";

export type OrderMailInput = {
  kind: OrderMailKind;
  order: {
    id: string;
    item_name: string;
    quantity: number;
    charge_cents: number;
    service_fee_cents: number;
    fulfillment: string;
    buyer_email: string | null;
    pickup_name?: string | null;
    market_name?: string | null;
    pickup_starts_at?: string | null;
    status?: string;
  };
  vendorId: string;
  vendorName: string;
  vendorSlug: string;
  /** The owner's sign-in email first, then the public listing email. */
  stallEmails: string[];
  /** When an unconfirmed order is cancelled. */
  confirmBy?: string | null;
  /** Supplier details for the shopper's copy of a paid order or a reservation. */
  record?: {
    phone?: string | null;
    email?: string | null;
    place?: string | null;
    enteredOn?: string | null;
  } | null;
  buyerUrl?: { purchaseId: string; linkVersion: number } | null;
  items?: Array<{ name: string; quantity: number; chargeCents: number }>;
  hidePrice?: boolean;
  refundCents?: number | null;
};

function purchaseRecord(input: OrderMailInput, audience: "shopper" | "stall") {
  if (audience !== "shopper" || (input.kind !== "paid" && input.kind !== "reserved") || !input.record) {
    return [];
  }
  const contact = [input.record.phone?.trim(), input.record.email?.trim()].filter(Boolean).join(" · ");
  const entered = input.record.enteredOn?.trim() ? formatTorontoStamp(input.record.enteredOn) : null;
  return [
    `Sold by ${input.vendorName}.`,
    ...(contact ? [contact] : []),
    ...(input.record.place?.trim() ? [`Pickup is at ${input.record.place.trim()}. That is the place of this sale.`] : []),
    "Prices are in Canadian dollars.",
    ...(entered ? [`Entered on ${entered}.`] : []),
    `The refund rules are at ${SITE_URL}/terms.`,
  ];
}

function orderUrl(vendorSlug: string, orderId: string) {
  return `${SITE_URL}/vendors/${vendorSlug}/orders/${orderId}`;
}

function cartBuyerUrl(input: OrderMailInput) {
  if (!input.buyerUrl) return null;
  const token = signOrderLink(input.buyerUrl.purchaseId, input.buyerUrl.linkVersion, orderLinkKey());
  if (!token) return null;
  return `${SITE_URL}/orders/${input.buyerUrl.purchaseId}/open?t=${token}`;
}

/** The receipt page only opens for the buyer. Vendors confirm from the portal. */
function portalUrl(vendorId: string) {
  return `${SITE_URL}/vendor/${vendorId}?view=orders`;
}

function deadlineLine(reserved: boolean, by: string | null) {
  if (!by) return null;
  return reserved
    ? `Confirm or decline by ${by}. After that, the reservation is cancelled.`
    : `Confirm or decline by ${by}. After that, the order is cancelled and the shopper is refunded in full.`;
}

export function orderLetter(input: OrderMailInput, audience: "shopper" | "stall") {
  const price = formatPrice(input.order.charge_cents) ?? "";
  const service = formatPrice(input.order.service_fee_cents);
  const how = fulfillmentLabel(input.order.fulfillment);
  const url = audience === "stall"
    ? portalUrl(input.vendorId)
    : cartBuyerUrl(input) ?? orderUrl(input.vendorSlug, input.order.id);
  const when = input.order.pickup_starts_at ? formatTorontoStamp(input.order.pickup_starts_at) : null;
  const by = input.confirmBy ? formatTorontoStamp(input.confirmBy) : null;
  const reserved = input.hidePrice || input.kind === "reserved" || input.order.status === "reserved";
  const deadline = audience === "stall" ? deadlineLine(reserved, by) : null;
  const itemLines = (input.items ?? []).map((item) =>
    reserved ? `${item.quantity} × ${item.name}` : `${item.quantity} × ${item.name} · ${formatPrice(item.chargeCents) ?? ""}`,
  );
  const priceLine = reserved
    ? "Pay at the vendor and show ID."
    : service
      ? `${input.order.quantity} · ${price} plus ${service} service fee · ${how}`
      : `${input.order.quantity} · ${price} · ${how}`;
  const lines =
    input.kind === "reminder"
      ? [
          reserved
            ? `A reservation for ${input.order.item_name} is waiting for you to confirm.`
            : `An order for ${input.order.item_name} is waiting for you to confirm.`,
          ...(deadline ? [deadline] : []),
          priceLine,
          url,
        ]
      : input.kind === "pickup"
      ? [
          when
            ? `Pickup for ${input.order.item_name} at ${input.vendorName} is ${when}.`
            : `Pickup for ${input.order.item_name} at ${input.vendorName} has a new time.`,
          priceLine,
          url,
        ]
      : input.kind === "ready"
      ? input.order.status === "reserved"
        ? [
            `${input.order.item_name} is ready for pickup at ${input.vendorName}. Pay at the vendor and show ID.`,
            priceLine,
            url,
          ]
        : [
            `${input.order.item_name} is ready for pickup at ${input.vendorName}.`,
            priceLine,
            url,
          ]
      : input.kind === "confirmed"
        ? [
            audience === "stall"
              ? `You confirmed ${input.order.item_name}.`
              : `${input.vendorName} confirmed ${input.order.item_name}.`,
            ...(when ? [`Pickup is ${when}.`] : []),
            priceLine,
            url,
          ]
      : input.kind === "declined"
        ? [
            reserved
              ? audience === "stall"
                ? `You declined ${input.order.item_name}. The reservation is cancelled. Nothing was charged.`
                : `${input.vendorName} cancelled ${input.order.item_name}. The reservation is cancelled. Nothing was charged.`
              : audience === "stall"
                ? `You declined ${input.order.item_name}. The shopper is refunded.`
                : `${input.vendorName} cancelled ${input.order.item_name}. You are refunded in full, including the service fee.`,
            priceLine,
            url,
          ]
      : input.kind === "refunded"
        ? [
            audience === "stall"
              ? `You refunded ${input.order.item_name}.`
              : reserved
                ? `${input.vendorName} refunded ${input.order.item_name}.`
                : `You are refunded ${formatPrice(input.refundCents ?? input.order.charge_cents) ?? ""}.`,
            priceLine,
            url,
          ]
      : input.kind === "expired"
        ? [
            audience === "stall"
              ? `${input.vendorName} did not confirm ${input.order.item_name} in time.`
              : reserved
                ? `${input.vendorName} did not confirm in time. The reservation is cancelled. Nothing was charged.`
                : `${input.vendorName} did not confirm in time. You are refunded in full.`,
            priceLine,
            url,
          ]
      : input.kind === "cancelled"
        ? [
            reserved
              ? audience === "stall"
                ? `A shopper cancelled the reservation for ${input.order.item_name}. Nothing was charged.`
                : `Your reservation at ${input.vendorName} is cancelled. Nothing was charged.`
              : audience === "stall"
                ? `A shopper cancelled ${input.order.item_name}.`
                : `Your order at ${input.vendorName} is cancelled.`,
            priceLine,
            url,
          ]
      : input.kind === "reserved"
        ? [
            audience === "stall"
              ? `A shopper reserved ${input.order.item_name}. They pay at the vendor and show ID.`
              : `Your reservation at ${input.vendorName} is in. Pay at the vendor and show ID. There is no card charge.`,
            ...(deadline ? [deadline] : []),
            priceLine,
            ...purchaseRecord(input, audience),
            url,
          ]
        : [
            audience === "stall"
              ? `A shopper paid for ${input.order.item_name}.`
              : `Your order at ${input.vendorName} is paid.`,
            ...(deadline ? [deadline] : []),
            priceLine,
            ...purchaseRecord(input, audience),
            url,
          ];
  const subject =
    input.kind === "reminder"
      ? by
        ? `Confirm ${input.order.item_name} by ${by}`
        : `Confirm ${input.order.item_name}`
      : input.kind === "pickup"
      ? `Pickup time for ${input.order.item_name}`
      : input.kind === "ready"
      ? `${input.order.item_name} is ready for pickup`
      : input.kind === "confirmed"
        ? `${input.order.item_name} is confirmed`
        : input.kind === "declined"
          ? `${input.order.item_name} was cancelled`
          : input.kind === "refunded"
            ? `${input.order.item_name} was refunded`
            : input.kind === "expired"
              ? `${input.order.item_name} was cancelled`
            : input.kind === "cancelled"
              ? `Cancelled order for ${input.order.item_name}`
        : input.kind === "reserved"
          ? `Reservation for ${input.order.item_name}`
          : `Order for ${input.order.item_name}`;
  const who = [
    input.order.pickup_name?.trim(),
    input.order.market_name?.trim(),
    input.kind === "pickup" ? null : when,
  ]
    .filter(Boolean)
    .join(" · ");
  const withItems = itemLines.length ? [lines[0], ...itemLines, ...lines.slice(1)] : lines;
  const body = who ? [withItems[0], who, ...withItems.slice(1)] : withItems;
  const text = body.join("\n\n");
  const html = `<!doctype html>
<html><body style="margin:0;background:#F1EDE3;color:#141414;font-family:ui-sans-serif,system-ui,sans-serif">
<div style="max-width:32rem;margin:0 auto;padding:24px">
<p style="margin:0 0 8px;font-size:14px;color:#5e5a53">${escapeHtml(SITE_NAME)}</p>
${body
  .map(
    (line, index) =>
      `<p style="margin:${index === 0 ? "0 0 16px" : "0 0 12px"};font-size:16px;line-height:1.5">${
        line === url ? `<a href="${escapeHtml(url)}" style="color:#141414">${escapeHtml(url)}</a>` : escapeHtml(line)
      }</p>`,
  )
  .join("")}
</div>
</body></html>`;
  return { subject: sanitizeMailHeader(subject), text, html };
}

export async function deliverOrderMail(
  to: string,
  letter: { subject: string; text: string; html: string },
  idempotencyKey?: string,
): Promise<"sent" | "invalid"> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!to.includes("@")) return "invalid";
  if (!key || !from) throw new Error("order mail is not configured");
  const resend = new Resend(key);
  const { error } = await resend.emails.send({
    from,
    to,
    subject: letter.subject,
    text: letter.text,
    html: letter.html,
  }, idempotencyKey ? { idempotencyKey } : undefined);
  if (error) {
    const name = error.name ?? "";
    if (name === "invalid_idempotent_request") return "sent";
    throw new Error(name || "order mail failed");
  }
  return "sent";
}

async function deliver(to: string, letter: { subject: string; text: string; html: string }) {
  try {
    await deliverOrderMail(to, letter);
  } catch (error) {
    console.error("order mail", error instanceof Error ? error.message : "send");
  }
}

export async function sendOrderMail(input: OrderMailInput) {
  const shopper = input.order.buyer_email;
  if (shopper && input.kind !== "reminder") await deliver(shopper, orderLetter(input, "shopper"));
  if (input.kind === "ready" || input.kind === "pickup") return;
  const letter = orderLetter(input, "stall");
  for (const email of input.stallEmails) await deliver(email, letter);
}
