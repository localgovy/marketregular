import { portalRequestId } from "@/lib/portal-application";
import type { ClaimTarget } from "@/types/database";

type DecidedStatus = "approved" | "rejected";
type NoticeDelivery = "sent" | "failed";

export function decidedApplicationHref(id: string, notice: NoticeDelivery) {
  const application = portalRequestId(id);
  return application ? `/admin/applications?application=${application}&notice=${notice}` : "/admin/applications";
}

export function portalDecisionNotice(kind: ClaimTarget, status: DecidedStatus, delivery: NoticeDelivery) {
  const decision = status === "approved"
    ? `Approved. The ${kind} was assigned to their account.`
    : "Request turned down.";
  return {
    decision,
    delivery: delivery === "sent" ? "Notification email sent." : "The notification email did not send.",
  };
}

/** Delivery is separate from the decision; neither a failed send nor a retry writes ownership. */
export async function deliverPortalDecisionNotice(
  recipient: () => Promise<string | null | undefined>,
  send: (email: string) => Promise<{ sent: boolean }>,
): Promise<NoticeDelivery> {
  try {
    const email = await recipient();
    return email && (await send(email)).sent ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
