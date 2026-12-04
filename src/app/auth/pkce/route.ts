import {
  authLoginError,
  authNextPath,
  authRedirect,
  createAuthRouteClient,
} from "@/lib/auth-callback";
import { callbackOrigin, PASSWORD_RECOVERY_COOKIE, passwordRecoveryCookie, passwordResetHref } from "@/lib/auth-redirect";
import { finishPortalAuth } from "@/lib/file-portal-application";
import { signedInDestination } from "@/lib/signed-in-destination";
import { NextResponse, type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const next = authNextPath(request);
  const origin = callbackOrigin(request);
  const code = request.nextUrl.searchParams.get("code");
  const oauthError =
    request.nextUrl.searchParams.get("error_description") ??
    request.nextUrl.searchParams.get("error");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const recovering = request.nextUrl.searchParams.get("flow") === "recovery";

  if (tokenHash) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/confirm";
    return NextResponse.redirect(url);
  }
  // Recovery uses a verified recovery OTP, not a redirect hint or an OAuth session.
  if (recovering) {
    return authRedirect(request, `${passwordResetHref(next)}&error=recovery`);
  }
  if (oauthError) return authLoginError(request, "oauth", next);

  const redirectTo = new URL(next, origin);
  if (!code) {
    return authRedirect(request, redirectTo);
  }

  const { supabase, getResponse } = createAuthRouteClient(request, redirectTo);
  if (!supabase) return authLoginError(request, "session", next);

  const flowId = request.nextUrl.searchParams.get("sb_flow_id");
  const { data, error } = await supabase.auth.exchangeCodeForSession(
    code,
    flowId ? { flowId } : undefined,
  );
  if (!error) {
    const destination = data.user ? await finishPortalAuth(supabase, data.user, next) : next;
    const response = getResponse(data.user ? await signedInDestination(supabase, data.user, destination) : destination);
    response.cookies.set(PASSWORD_RECOVERY_COOKIE, "", passwordRecoveryCookie(0));
    return response;
  }
  console.error("auth.exchange", error.code ?? "unknown");
  return authLoginError(request, "session", next);
}
