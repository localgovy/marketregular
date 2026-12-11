import { SITE_URL } from "@/lib/constants";
import { isTrustedSiteHost } from "@/lib/site-host";

const SAFE_PATH = /^\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%_\-]*$/;

export const AUTH_NEXT_COOKIE = "mr-auth-next";
/** Long enough for a Google account picker. The header cookie uses the same window. */
export const AUTH_NEXT_MAX_AGE = 60 * 60;
export const PASSWORD_RECOVERY_COOKIE = "mr-password-recovery";

export function passwordRecoveryCookie(maxAge: number) {
  return {
    httpOnly: true,
    path: "/",
    maxAge,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}

export function safePath(next: unknown, fallback = "/account") {
  if (typeof next !== "string") return fallback;
  const value = next.trim();
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || value.includes("://")) return fallback;
  if (!SAFE_PATH.test(value)) return fallback;
  const parsed = new URL(value, "https://return.invalid");
  if (parsed.origin !== "https://return.invalid" || parsed.pathname.startsWith("//")) return fallback;
  const bare = parsed.pathname.replace(/\/+$/, "");
  // A next of /login or /signup sends a signed-in visit back to the same page.
  if (fallback && (bare === "/login" || bare === "/signup" || bare === "/auth" || bare.startsWith("/auth/"))) return fallback;
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function authEmailCallbackUrl(origin: string, next: string, recovery = false) {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("next", safePath(next));
  if (recovery) url.searchParams.set("flow", "recovery");
  return url.toString();
}

/** Email templates carry Supabase's allow-listed callback. Only read an internal next path from it. */
export function authEmailNextPath(embedded: unknown) {
  if (typeof embedded !== "string" || embedded.length > 2048) return null;
  try {
    const url = new URL(embedded);
    if (url.pathname !== "/auth/callback" || !isTrustedSiteHost(url.hostname) || !["https:", "http:"].includes(url.protocol)) return null;
    const next = url.searchParams.get("next");
    return next === null ? null : safePath(next);
  } catch {
    return null;
  }
}

export function passwordResetHref(next: unknown) {
  const path = safePath(next);
  return `/login?reset=1${path === "/account" ? "" : `&next=${encodeURIComponent(path)}`}`;
}

export function passwordChangeHref(next: unknown) {
  const path = safePath(next);
  return path === "/account" || path.split(/[?#]/, 1)[0] === "/account/password"
    ? "/account/password"
    : `/account/password?next=${encodeURIComponent(path)}`;
}

export function authNextCookie(next: string) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${AUTH_NEXT_COOKIE}=${encodeURIComponent(safePath(next))}; Path=/; Max-Age=${AUTH_NEXT_MAX_AGE}; SameSite=Lax${secure}`;
}

export function readAuthNextCookie() {
  if (typeof document === "undefined") return null;
  const prefix = `${AUTH_NEXT_COOKIE}=`;
  const part = document.cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix));
  if (!part) return null;
  try {
    return safePath(decodeURIComponent(part.slice(prefix.length)));
  } catch {
    return null;
  }
}

export function clearAuthNextCookie() {
  if (typeof document === "undefined") return;
  document.cookie = `${AUTH_NEXT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function isTrustedAuthHost(hostname: string) {
  return isTrustedSiteHost(hostname);
}

/** Stay on the host that handled the callback when that host is ours. */
export function callbackOrigin(request: { nextUrl: URL }) {
  const { hostname, origin } = request.nextUrl;
  if (!isTrustedAuthHost(hostname)) return authOrigin();
  if (hostname === "localhost" || hostname === "127.0.0.1") return origin;
  const host = hostname === "marketregular.com" ? "www.marketregular.com" : hostname;
  return `https://${host}`;
}

/** Magic-link / OAuth redirect origin. Never taken from forwarded Host headers. */
export function authOrigin() {
  if (process.env.NODE_ENV === "development") {
    const raw = process.env.NEXT_PUBLIC_SITE_URL;
    if (raw) {
      try {
        const url = new URL(raw);
        if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
          return url.origin;
        }
      } catch {
        // use the local default
      }
    }
    return "http://localhost:3000";
  }
  return SITE_URL;
}
