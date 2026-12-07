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

export function vendorInviteLetter(input: {
  marketName: string;
  message: string;
  when: string;
  vendorId: string;
  marketSlug: string;
  claimed: boolean;
}) {
  const inbox = `${SITE_URL}/vendor/${input.vendorId}?view=inbox`;
  const claim = `${SITE_URL}/vendor?request=${input.vendorId}`;
  const market = input.marketSlug ? `${SITE_URL}/markets/${input.marketSlug}` : "";
  const next = input.claimed
    ? "Accept or decline in your vendor inbox."
    : "Create your vendor account to accept. The invitation will be in your inbox after the account is assigned.";
  const url = input.claimed ? inbox : claim;
  const text = [input.message, input.when, next, market, url].filter(Boolean).join("\n\n");
  const marketHtml = market
    ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.5"><a href="${escapeHtml(market)}" style="color:#141414">${escapeHtml(market)}</a></p>`
    : "";
  const html = `<!doctype html>
<html><body style="margin:0;background:#F1EDE3;color:#141414;font-family:ui-sans-serif,system-ui,sans-serif">
<div style="max-width:32rem;margin:0 auto;padding:24px">
<p style="margin:0 0 8px;font-size:14px;color:#5e5a53">${SITE_NAME}</p>
<h1 style="margin:0 0 16px;font-size:22px;font-weight:600">${escapeHtml(input.marketName)} invited you</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;white-space:pre-wrap">${escapeHtml(input.message)}</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;white-space:pre-wrap">${escapeHtml(input.when)}</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${escapeHtml(next)}</p>
${marketHtml}
<p style="margin:0"><a href="${escapeHtml(url)}" style="color:#141414">${escapeHtml(url)}</a></p>
</div>
</body></html>`;
  return {
    text,
    html,
    subject: sanitizeMailHeader(`${input.marketName} invited you on ${SITE_NAME}`),
  };
}

export async function sendVendorInviteMail(
  email: string,
  input: Parameters<typeof vendorInviteLetter>[0],
): Promise<{ sent: boolean }> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from || !email.includes("@")) return { sent: false };
  const letter = vendorInviteLetter(input);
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
      console.error("vendor invite mail", error.name ?? "send");
      return { sent: false };
    }
    return { sent: true };
  } catch (error) {
    console.error("vendor invite mail", error instanceof Error ? error.message : "send");
    return { sent: false };
  }
}
