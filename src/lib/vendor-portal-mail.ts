import "server-only";

import {
  approvalMailerConfig,
  approvalSubject,
  cleanListingName,
  escapeHtml,
  renderFounderWelcomeEmail,
  VENDOR_BODY,
  VENDOR_COMMERCE,
  VENDOR_WELCOME,
  type ApprovalMailEvent,
} from "@/lib/approval-mail";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { sanitizeMailHeader } from "@/lib/mail-header";
import { VENDOR_SALES_OPEN } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";
import { stripeConnectConfigured } from "@/lib/stripe";
import { Resend } from "resend";

export type VendorPortalLetterOptions = {
  name?: string | null;
  event?: ApprovalMailEvent;
  commerceEligible?: boolean;
};

function vendorDashboardPath(vendorId?: string) {
  return vendorId ? `/vendor/${vendorId}` : "/vendor";
}

export function vendorPortalLetter(
  password?: string,
  vendorId?: string,
  options: VendorPortalLetterOptions = {},
) {
  const name = cleanListingName(options.name);
  const event = options.event ?? "approval";
  const assigned = event === "assignment";
  const dashboardPath = vendorDashboardPath(vendorId);
  const url = password
    ? `${SITE_URL}/login?next=${encodeURIComponent(vendorId ? dashboardPath : "/account/password")}`
    : `${SITE_URL}${dashboardPath}`;
  const heading = name
    ? `You can now manage ${name} on ${SITE_NAME}.`
    : `You can now manage your vendor profile on ${SITE_NAME}.`;
  const approvalLabel = assigned ? "Management access has been granted" : "Your request has been approved";
  const preview = assigned
    ? "You can now manage your profile, products and markets."
    : "Your request has been approved. You can now manage your profile, products and markets.";
  const commerce = options.commerceEligible === true ? VENDOR_COMMERCE : "";
  const paragraphs = [VENDOR_WELCOME, VENDOR_BODY, commerce].filter(Boolean);
  const rendered = renderFounderWelcomeEmail({
    preview,
    approvalLabel,
    heading,
    name,
    paragraphs,
    password,
    passwordNote: password
      ? vendorId
        ? "After you choose a password, you can open your dashboard."
        : "After you choose a password, sign in again to open your dashboard."
      : undefined,
    ctaLabel: password ? "Sign in to get started" : "Open your dashboard",
    ctaUrl: url,
  });
  return {
    url,
    text: rendered.text,
    html: rendered.html,
    preview: rendered.preview,
    subject: approvalSubject(name),
  };
}

export function sellingReadyLetter(vendorId: string) {
  const url = `${SITE_URL}/vendor/${vendorId}?view=payments`;
  const text = [
    "Selling is on for your vendor.",
    `Stripe, not ${SITE_NAME}, asks for your identity and bank account. Stripe needs them so you can be paid, and so a buyer's card statement shows your vendor.`,
    `${SITE_NAME} does not see the bank account number or the identity document.`,
    "After Stripe finishes checking, add a market that’s on the site and offer an item for pickup or preorder. A buyer can pay only then.",
    url,
  ].join("\n\n");
  const html = `<!doctype html>
<html><body style="margin:0;background:#F1EDE3;color:#141414;font-family:ui-sans-serif,system-ui,sans-serif">
<div style="max-width:32rem;margin:0 auto;padding:24px">
<p style="margin:0 0 8px;font-size:14px;color:#5e5a53">${SITE_NAME}</p>
<h1 style="margin:0 0 16px;font-size:22px;font-weight:600">Selling is on for your vendor</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Stripe, not ${SITE_NAME}, asks for your identity and bank account. Stripe needs them so you can be paid, and so a buyer's card statement shows your vendor.</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${SITE_NAME} does not see the bank account number or the identity document.</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">After Stripe finishes checking, add a market that’s on the site and offer an item for pickup or preorder. A buyer can pay only then.</p>
<p style="margin:0"><a href="${escapeHtml(url)}" style="color:#141414">${escapeHtml(url)}</a></p>
</div>
</body></html>`;
  return {
    url,
    text,
    html,
    subject: sanitizeMailHeader("Selling is on for your vendor"),
  };
}

export async function sendSellingReadyMail(email: string, vendorId: string): Promise<{ sent: boolean }> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from || !email.includes("@")) return { sent: false };
  const letter = sellingReadyLetter(vendorId);
  try {
    const resend = new Resend(key);
    const { error } = await resend.emails.send({
      from,
      to: email,
      subject: letter.subject,
      text: letter.text,
      html: letter.html,
    });
    if (error) {
      console.error("selling ready mail", error.name ?? "send");
      return { sent: false };
    }
    return { sent: true };
  } catch (error) {
    console.error("selling ready mail", error instanceof Error ? error.message : "send");
    return { sent: false };
  }
}

async function vendorMailContext(vendorId?: string) {
  if (!vendorId) return { name: null as string | null, commerceEligible: false };
  try {
    const supabase = createServiceClient();
    if (!supabase) return { name: null, commerceEligible: false };
    const { data } = await supabase
      .from("vendors")
      .select("name, selling_approved")
      .eq("id", vendorId)
      .maybeSingle();
    return {
      name: typeof data?.name === "string" ? data.name : null,
      commerceEligible:
        VENDOR_SALES_OPEN && data?.selling_approved === true && stripeConnectConfigured(),
    };
  } catch (error) {
    console.error("vendor portal mail lookup", error instanceof Error ? error.message : "lookup");
    return { name: null, commerceEligible: false };
  }
}

export async function sendVendorPortalMail(
  email: string,
  password?: string,
  vendorId?: string,
  event: ApprovalMailEvent = "approval",
): Promise<{ sent: boolean }> {
  const config = approvalMailerConfig();
  if (!config) return { sent: false };
  const context = await vendorMailContext(vendorId);
  const letter = vendorPortalLetter(password, vendorId, { ...context, event });
  try {
    const resend = new Resend(config.key);
    const { error } = await resend.emails.send({
      from: config.from,
      to: email,
      replyTo: config.replyTo,
      subject: letter.subject,
      text: letter.text,
      html: letter.html,
    });
    if (error) {
      console.error("vendor portal mail", error.name ?? "send");
      return { sent: false };
    }
    return { sent: true };
  } catch (error) {
    console.error("vendor portal mail", error instanceof Error ? error.message : "send");
    return { sent: false };
  }
}
