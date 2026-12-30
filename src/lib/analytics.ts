import { SITE_URL } from "@/lib/constants";
import { IMPORT_DESK_PATH, IMPORT_FIXTURE_PATH } from "@/lib/imports/paths";

export const OAUTH_HASH_STORAGE_KEY = "mr-oauth-hash";

const REDACT_PARAMS = [
  "code",
  "token_hash",
  "id_token",
  "access_token",
  "refresh_token",
  "session_id",
  "t",
] as const;

export const ANALYTICS_REDACT_PARAMS = REDACT_PARAMS;

export function isAuthAnalyticsPath(pathname: string) {
  return pathname === "/auth" || pathname.startsWith("/auth/");
}

const IMPORT_EDITOR = /^\/(?:market|vendor)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner editors and the import window. Analytics stays off these paths. */
export function isImportAnalyticsPath(pathname: string) {
  return (
    pathname === IMPORT_DESK_PATH ||
    pathname.startsWith(`${IMPORT_DESK_PATH}/`) ||
    pathname === IMPORT_FIXTURE_PATH ||
    pathname.startsWith(`${IMPORT_FIXTURE_PATH}/`) ||
    IMPORT_EDITOR.test(pathname)
  );
}

/** Runs before hydration so the OAuth fragment is gone before analytics scripts. */
export const OAUTH_HASH_SCRUB_SCRIPT = `(function(){var p=location.pathname;if(p!=="/auth"&&p.indexOf("/auth/")!==0)return;var h=location.hash;if(!h||h==="#")return;history.replaceState(null,"",p+location.search);})();`;

export function sanitizeAnalyticsUrl(raw: string) {
  try {
    const url = new URL(raw, SITE_URL);
    if (isAuthAnalyticsPath(url.pathname) || isImportAnalyticsPath(url.pathname)) return null;
    url.hash = "";
    url.username = "";
    url.password = "";
    for (const key of REDACT_PARAMS) url.searchParams.delete(key);
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}
