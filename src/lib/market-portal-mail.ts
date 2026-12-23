import "server-only";

import {
  approvalMailerConfig,
  approvalSubject,
  cleanListingName,
  MARKET_BODY,
  MARKET_REVIEW,
  MARKET_WELCOME,
  renderFounderWelcomeEmail,
  type ApprovalMailEvent,
} from "@/lib/approval-mail";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { portalRequestId } from "@/lib/portal-application";
import { createServiceClient } from "@/lib/supabase/admin";
import { Resend } from "resend";

export type MarketPortalLetterOptions = {
  name?: string | null;
  event?: ApprovalMailEvent;
};

function marketDashboardPath(listingId?: string) {
  const id = portalRequestId(listingId);
  return id ? `/market/${id}` : "/market";
}

export function marketPortalLetter(
  password?: string,
  listingId?: string,
  options: MarketPortalLetterOptions = {},
) {
  const name = cleanListingName(options.name);
  const event = options.event ?? "approval";
  const assigned = event === "assignment";
  const dashboardPath = marketDashboardPath(listingId);
  const url = password
    ? `${SITE_URL}/login?next=${encodeURIComponent(portalRequestId(listingId) ? dashboardPath : "/account/password")}`
    : `${SITE_URL}${dashboardPath}`;
  const heading = name
    ? `You can now manage ${name} on ${SITE_NAME}.`
    : `You can now manage your market on ${SITE_NAME}.`;
  const approvalLabel = assigned ? "Management access has been granted" : "Your request has been approved";
  const preview = assigned
    ? "You can now manage your market, schedule and vendor directory."
    : "Your request has been approved. You can now manage your market, schedule and vendor directory.";
  const rendered = renderFounderWelcomeEmail({
    preview,
    approvalLabel,
    heading,
    name,
    paragraphs: [MARKET_WELCOME, MARKET_BODY, MARKET_REVIEW],
    password,
    passwordNote: password
      ? portalRequestId(listingId)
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

async function marketMailContext(listingId?: string) {
  const id = portalRequestId(listingId);
  if (!id) return { name: null as string | null };
  try {
    const supabase = createServiceClient();
    if (!supabase) return { name: null };
    const { data } = await supabase.from("markets").select("name").eq("id", id).maybeSingle();
    return { name: typeof data?.name === "string" ? data.name : null };
  } catch (error) {
    console.error("market portal mail lookup", error instanceof Error ? error.message : "lookup");
    return { name: null };
  }
}

export async function sendMarketPortalMail(
  email: string,
  password?: string,
  listingId?: string,
  event: ApprovalMailEvent = "approval",
): Promise<{ sent: boolean }> {
  const config = approvalMailerConfig();
  if (!config) return { sent: false };
  const context = await marketMailContext(listingId);
  const letter = marketPortalLetter(password, listingId, { ...context, event });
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
      console.error("market portal mail", error.name ?? "send");
      return { sent: false };
    }
    return { sent: true };
  } catch (error) {
    console.error("market portal mail", error instanceof Error ? error.message : "send");
    return { sent: false };
  }
}
