import { CONTACT_EMAIL, CONTACT_NAME, SITE_NAME, SITE_URL, SITE_WORDMARK_GREEN } from "@/lib/constants";
import { sanitizeMailAddress, sanitizeMailHeader } from "@/lib/mail-header";
import { isTrustedSiteHost } from "@/lib/site-host";

export const APPROVAL_FROM_NAME = "Noah from MarketRegular";
export const APPROVAL_REPLY_TO = CONTACT_EMAIL;

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const PAPER = "#f4f1ea";
const INK = "#1c1916";
const MUTED = "#5e5a53";
const GREEN = "#3a6558";
const CHALK = "#f3eee4";
const BORDER = "#ddd6c8";
const CARD = "#faf7f0";

export type ApprovalMailEvent = "approval" | "assignment";

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Brand files must be on the live host. Mail clients cannot load localhost. */
export function approvalEmailOrigin() {
  try {
    const host = new URL(SITE_URL).hostname;
    if (isTrustedSiteHost(host) && host !== "localhost" && host !== "127.0.0.1") return SITE_URL;
  } catch {
    /* fall through */
  }
  return "https://www.marketregular.com";
}

export function cleanListingName(value: string | null | undefined) {
  const name = String(value ?? "")
    .replace(/[\r\n\0\v\f\u0085\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > 200) return name ? name.slice(0, 200).trim() : null;
  return name;
}

export function approvalSubject(name: string | null) {
  return sanitizeMailHeader(name ? `Welcome to ${SITE_NAME}, ${name}!` : `Welcome to ${SITE_NAME}!`);
}

export function approvalFromAddress(resendFrom: string) {
  const trimmed = resendFrom.trim();
  const angled = trimmed.match(/<([^>]+)>/);
  const address = sanitizeMailAddress(angled?.[1] ?? trimmed);
  if (!address.includes("@")) return null;
  return `${APPROVAL_FROM_NAME} <${address}>`;
}

export function approvalMailerConfig() {
  const key = process.env.RESEND_API_KEY?.trim();
  const fromEnv = process.env.RESEND_FROM?.trim();
  if (!key || !fromEnv) return null;
  const from = approvalFromAddress(fromEnv);
  if (!from) return null;
  return { key, from, replyTo: APPROVAL_REPLY_TO };
}

function emphasizeName(heading: string, name: string | null) {
  const safe = escapeHtml(heading);
  if (!name) return safe;
  const needle = escapeHtml(name);
  return safe.replace(needle, `<strong>${needle}</strong>`);
}

function paragraphs(lines: string[]) {
  return lines
    .filter(Boolean)
    .map(
      (line) =>
        `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${INK};">${escapeHtml(line)}</p>`,
    )
    .join("");
}

export function renderFounderWelcomeEmail(input: {
  preview: string;
  approvalLabel: string;
  heading: string;
  name: string | null;
  paragraphs: string[];
  password?: string;
  passwordNote?: string;
  ctaLabel: string;
  ctaUrl: string;
}) {
  const origin = approvalEmailOrigin();
  const wordmark = `${origin}${SITE_WORDMARK_GREEN}`;
  const preview = sanitizeMailHeader(input.preview, 140);
  const passwordBlock = input.password
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border:1px solid ${BORDER};background:${CARD};">
  <tr>
    <td style="padding:14px 16px;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};">
      <p style="margin:0 0 8px;">Sign in with this one-time password, then choose your own.</p>
      <p style="margin:0 0 8px;font-weight:600;">Password: ${escapeHtml(input.password)}</p>
      ${input.passwordNote ? `<p style="margin:0;">${escapeHtml(input.passwordNote)}</p>` : ""}
    </td>
  </tr>
</table>`
    : "";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(SITE_NAME)}</title>
<style>
  @media only screen and (max-width: 480px) {
    .email-pad { padding-left: 20px !important; padding-right: 20px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${PAPER};color:${INK};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAPER};">
<tr>
<td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;width:100%;">
<tr>
<td class="email-pad" style="background:${PAPER};padding:28px 28px 32px;">
  <p style="margin:0 0 22px;">
    <img src="${escapeHtml(wordmark)}" width="148" height="22" alt="${escapeHtml(SITE_NAME)}" style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:100%;">
  </p>
  <p style="margin:0 0 10px;font-family:${FONT};font-size:14px;line-height:1.4;color:${GREEN};">${escapeHtml(input.approvalLabel)}</p>
  <h1 style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:600;color:${INK};">${emphasizeName(input.heading, input.name)}</h1>
  ${paragraphs(input.paragraphs)}
  ${passwordBlock}
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px;border-collapse:separate;">
    <tr>
      <td bgcolor="${GREEN}" style="background:${GREEN};border-radius:2px;">
        <a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;padding:14px 22px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:${CHALK};text-decoration:none;">${escapeHtml(input.ctaLabel)}</a>
      </td>
    </tr>
  </table>
  <p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${INK};">${escapeHtml(APPROVAL_CLOSING)}</p>
  <p style="margin:0;font-family:${FONT};font-size:16px;line-height:1.45;color:${INK};"><strong>${escapeHtml(CONTACT_NAME)}</strong><br><span style="color:${MUTED};font-size:14px;">Founder, ${escapeHtml(SITE_NAME)}</span></p>
  <div style="margin-top:28px;padding-top:16px;border-top:1px solid ${BORDER};">
    <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">${escapeHtml(SITE_NAME)} · Toronto<br>
      <a href="mailto:${escapeHtml(CONTACT_EMAIL)}" style="color:${MUTED};text-decoration:underline;">${escapeHtml(CONTACT_EMAIL)}</a>
      · <a href="${escapeHtml(origin)}/privacy" style="color:${MUTED};text-decoration:underline;">Privacy</a>
      · <a href="${escapeHtml(origin)}/terms" style="color:${MUTED};text-decoration:underline;">Terms</a>
    </p>
  </div>
</td>
</tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td>
</tr>
</table>
</body>
</html>`;

  const text = [
    input.approvalLabel,
    input.heading,
    ...input.paragraphs,
    input.password ? "Sign in with this one-time password, then choose your own." : "",
    input.password ? `Password: ${input.password}` : "",
    input.password && input.passwordNote ? input.passwordNote : "",
    `${input.ctaLabel}: ${input.ctaUrl}`,
    APPROVAL_CLOSING,
    `${CONTACT_NAME}\nFounder, ${SITE_NAME}`,
    `${SITE_NAME} · ${CONTACT_EMAIL}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { html, text, preview };
}

export const APPROVAL_CLOSING =
  "If you have any questions, need a hand getting started, or have ideas for how we can improve MarketRegular, just reply to this email. I'd love to hear from you.";

export const VENDOR_WELCOME = "Welcome to MarketRegular! I'm glad to have you on board.";
export const VENDOR_BODY =
  "From your dashboard, you can update your business profile, manage your products and pricing, and add the markets you attend so shoppers know what you offer and where to find you.";
export const VENDOR_COMMERCE =
  "You can also set up online pre-orders, allowing customers to order ahead and pick up directly from your stall.";
export const MARKET_WELCOME = "Welcome to MarketRegular! I'm glad to have you on board.";
export const MARKET_BODY =
  "From your dashboard, you can update your market information, manage your vendor directory, and explore tools to help you attract new vendors and reach more shoppers.";
export const MARKET_REVIEW =
  "I'd recommend starting with a quick review of your listing so shoppers can easily discover your vendors, see what's coming up, and plan their next visit.";
