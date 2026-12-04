import {
  authLoginError,
  authNextPath,
  authRedirect,
  createAuthRouteClient,
} from "@/lib/auth-callback";
import { callbackOrigin } from "@/lib/auth-redirect";
import { completePortalSignup, fileRequestedListing } from "@/lib/file-portal-application";
import { portalRequestId } from "@/lib/portal-application";
import { NextResponse, type NextRequest } from "next/server";

function requestedListing(next: string, origin: string) {
  let url: URL;
  try {
    url = new URL(next, origin);
  } catch {
    return null;
  }
  const kind = url.pathname === "/vendor" ? "vendor" : url.pathname === "/market" ? "market" : null;
  if (!kind) return null;
  const requestId = portalRequestId(url.searchParams.get("request"));
  if (!requestId) return null;
  return { kind, requestId } as const;
}

export async function GET(request: NextRequest) {
  const next = authNextPath(request);
  const origin = callbackOrigin(request);
  const code = request.nextUrl.searchParams.get("code");
  const oauthError =
    request.nextUrl.searchParams.get("error_description") ??
    request.nextUrl.searchParams.get("error");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");

  if (oauthError) return authLoginError(request, "oauth", next);

  if (tokenHash && !code) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/confirm";
    return NextResponse.redirect(url);
  }

  const redirectTo = new URL(next, origin);
  if (!code) {
    return authRedirect(request, redirectTo);
  }

  const { supabase, getResponse } = createAuthRouteClient(request, redirectTo);
  if (!supabase) return authLoginError(request, "session", next);

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (!error) {
    if (data.user) {
      try {
        await completePortalSignup(supabase, data.user);
        const listing = requestedListing(next, origin);
        if (listing) {
          await fileRequestedListing(supabase, data.user, listing.kind, listing.requestId);
        }
      } catch (err) {
        console.error("auth.portalSignup", err instanceof Error ? err.message : "file");
      }
    }
    return getResponse();
  }
  console.error("auth.exchange", error.code ?? "unknown");
  if (tokenHash) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/confirm";
    return NextResponse.redirect(url);
  }
  return authLoginError(request, "session", next);
}
