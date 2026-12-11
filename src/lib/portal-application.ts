import { isMarketPortalPath, isVendorPortalPath } from "@/lib/onboarding";
import type { ClaimTarget, PortalApplication } from "@/types/database";

export const PORTAL_ORG_COOKIE = "mr-portal-org";
export const PORTAL_ORG_MAX = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function portalOrgCookieOptions() {
  return {
    httpOnly: true,
    path: "/",
    maxAge: 60 * 60,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}

export function portalRequestId(value: unknown) {
  const id = typeof value === "string" ? value.trim() : "";
  return UUID.test(id) ? id.toLowerCase() : null;
}

export function portalKind(value: unknown): ClaimTarget | null {
  return value === "vendor" || value === "market" ? value : null;
}

/**
 * A request with no listing yet is still waiting.
 * A request for a listing this account already edits is not.
 */
export function portalRequestAwaitingAssignment(
  requestedTargetId: string | null | undefined,
  ownedIds: readonly string[],
) {
  if (!requestedTargetId) return true;
  return !ownedIds.includes(requestedTargetId);
}

/** Portal index, keeping a listing request on the query string. */
export function portalHomePath(kind: ClaimTarget, requestId?: string | null) {
  const base = kind === "market" ? "/market" : "/vendor";
  const id = portalRequestId(requestId);
  return id ? `${base}?request=${id}` : base;
}

export function portalRequestFromPath(next: string) {
  const url = new URL(next, "https://return.invalid");
  if (url.origin !== "https://return.invalid") return null;
  const kind = portalKind(url.pathname.slice(1).replace(/\/$/, ""));
  const requestId = portalRequestId(url.searchParams.get("request"));
  return kind && requestId ? { kind, requestId } : null;
}

/** Portal index only. An editor path is not a place to file an organization. */
export function portalHomeKind(next: string): ClaimTarget | null {
  try {
    const url = new URL(next, "https://return.invalid");
    if (url.origin !== "https://return.invalid") return null;
    const bare = url.pathname.replace(/\/+$/, "") || "/";
    if (bare === "/vendor") return "vendor";
    if (bare === "/market") return "market";
    return null;
  } catch {
    return null;
  }
}

export type PortalAuthFinishPlan = {
  markPassword: boolean;
  listing: { kind: ClaimTarget; requestId: string } | null;
  signup: PortalSignupIntent | null;
  organization: { kind: ClaimTarget; organizationName: string } | null;
};

/** What a Google or email callback should file. A listing wins over a staged organization. */
export function portalAuthFinishPlan(
  next: string,
  appMetadata: unknown,
  stagedOrganization: string | null,
): PortalAuthFinishPlan {
  const listing = portalRequestFromPath(next);
  const signup = readPortalSignupIntent(appMetadata);
  const home = portalHomeKind(next);
  const bare = next.split(/[?#]/, 1)[0] ?? next;
  const organizationName = listing || !home ? null : clipOrganizationName(stagedOrganization);
  return {
    markPassword: isVendorPortalPath(bare) || isMarketPortalPath(bare),
    listing,
    signup,
    organization: organizationName && home ? { kind: home, organizationName } : null,
  };
}

export function portalSignupDestination(
  intent: Pick<PortalSignupIntent, "kind" | "requestId">,
  failed: boolean,
) {
  const path = portalHomePath(intent.kind, intent.requestId);
  if (!failed) return path;
  return `${path}${path.includes("?") ? "&" : "?"}error=request#request`;
}

export function portalApplicationNext(
  application: Pick<PortalApplication, "kind" | "status" | "assigned_target_id">,
  ownedIds: ReadonlySet<string>,
) {
  const home = portalHomePath(application.kind);
  if (application.status === "approved") {
    const id = application.assigned_target_id;
    return id && ownedIds.has(id)
      ? { status: "Approved", href: `${home}/${id}`, label: "Edit listing" }
      : { status: "Previously approved", href: home, label: "Manage listings" };
  }
  return application.status === "rejected"
    ? { status: "Turned down", href: `${home}#request`, label: "See next steps" }
    : { status: "Awaiting review", href: `${home}#request`, label: "View request" };
}

export function clipOrganizationName(value: unknown) {
  const name = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, PORTAL_ORG_MAX);
  return name.length ? name : null;
}

export function encodePortalOrgCookie(name: string) {
  return encodeURIComponent(name);
}

export function decodePortalOrgCookie(value: string | undefined) {
  if (!value) return null;
  try {
    return clipOrganizationName(decodeURIComponent(value));
  } catch {
    return null;
  }
}

/** Stored on app_metadata until email confirmation files the request. Not used for access. */
export const PORTAL_SIGNUP_META = "portal_signup";

export type PortalSignupIntent = {
  kind: ClaimTarget;
  requestId: string | null;
  organizationName: string | null;
};

export function portalSignupRecord(
  kind: ClaimTarget,
  requestId: string | null,
  organizationName: string | null,
) {
  return {
    kind,
    request_id: requestId,
    organization_name: organizationName,
  };
}

export function readPortalSignupIntent(appMetadata: unknown): PortalSignupIntent | null {
  if (!appMetadata || typeof appMetadata !== "object") return null;
  const raw = (appMetadata as Record<string, unknown>)[PORTAL_SIGNUP_META];
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const kind = portalKind(record.kind);
  if (!kind) return null;
  const requestId = portalRequestId(record.request_id);
  const organizationName = requestId ? null : clipOrganizationName(record.organization_name);
  if (!requestId && !organizationName) return null;
  return { kind, requestId, organizationName };
}
