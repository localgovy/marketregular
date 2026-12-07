import "server-only";

import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { sanitizeMailHeader } from "@/lib/mail-header";
import { Resend } from "resend";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function paymentsNext(vendorId?: string) {
  if (!vendorId) return "";
  return `Set up payments from Payments. Stripe asks for your identity and a bank account so you can be paid. ${SITE_NAME} does not see the bank account number or the identity document. You can add items and markets before Stripe finishes.`;
}

export function vendorPortalLetter(password?: string, vendorId?: string) {
  const sellingPath = vendorId ? `/vendor/${vendorId}?view=payments` : null;
  const selling = sellingPath ? `${SITE_URL}${sellingPath}` : null;
  const url = password
    ? `${SITE_URL}/login?next=${encodeURIComponent(sellingPath ?? "/account/password")}`
    : (selling ?? `${SITE_URL}/vendor`);
  const next = paymentsNext(vendorId);
  const text = password
    ? [
        "Your vendor is assigned. Sign in with this one-time password, then choose your own.",
        `Password: ${password}`,
        next,
        selling ?? "",
        url,
      ]
        .filter(Boolean)
        .join("\n\n")
    : ["Your vendor is assigned. Sign in to update the name, menu, and the markets you sell at.", next, url]
        .filter(Boolean)
        .join("\n\n");
  const paymentsHtml = next
    ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${escapeHtml(next)}</p>`
    : "";
  const sellingHtml =
    selling && password
      ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.5"><a href="${escapeHtml(selling)}" style="color:#141414">${escapeHtml(selling)}</a></p>`
      : "";
  const html = password
    ? `<!doctype html>
<html><body style="margin:0;background:#F1EDE3;color:#141414;font-family:ui-sans-serif,system-ui,sans-serif">
<div style="max-width:32rem;margin:0 auto;padding:24px">
<p style="margin:0 0 8px;font-size:14px;color:#5e5a53">${SITE_NAME}</p>
<h1 style="margin:0 0 16px;font-size:22px;font-weight:600">Your vendor is ready to edit</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Your vendor is assigned. Sign in with this one-time password, then choose your own.</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Password: ${escapeHtml(password)}</p>
${paymentsHtml}
${sellingHtml}
<p style="margin:0"><a href="${escapeHtml(url)}" style="color:#141414">${escapeHtml(url)}</a></p>
</div>
</body></html>`
    : `<!doctype html>
<html><body style="margin:0;background:#F1EDE3;color:#141414;font-family:ui-sans-serif,system-ui,sans-serif">
<div style="max-width:32rem;margin:0 auto;padding:24px">
<p style="margin:0 0 8px;font-size:14px;color:#5e5a53">${SITE_NAME}</p>
<h1 style="margin:0 0 16px;font-size:22px;font-weight:600">Your vendor is ready to edit</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Your vendor is assigned. Sign in to update the name, menu, and the markets you sell at.</p>
${paymentsHtml}
<p style="margin:0"><a href="${escapeHtml(url)}" style="color:#141414">${escapeHtml(url)}</a></p>
</div>
</body></html>`;
  return {
    url,
    text,
    html,
    subject: sanitizeMailHeader(`Your vendor on ${SITE_NAME}`),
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

export async function sendVendorPortalMail(
  email: string,
  password?: string,
  vendorId?: string,
): Promise<{ sent: boolean }> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from) return { sent: false };
  const letter = vendorPortalLetter(password, vendorId);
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
      console.error("vendor portal mail", error.name ?? "send");
      return { sent: false };
    }
    return { sent: true };
  } catch (error) {
    console.error("vendor portal mail", error instanceof Error ? error.message : "send");
    return { sent: false };
  }
}
