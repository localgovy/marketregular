import { loadMyProfile } from "@/lib/my-profile";
import { cookieLooksLikeSupabaseAuth } from "@/lib/supabase/auth-cookie";
import { SIGNED_IN_HINT } from "@/lib/signed-in-hint";
import { supabaseAnonKey, supabaseCookieOptions, supabaseUrl } from "@/lib/supabase/env";
import { needsOnboarding, onboardingExemptPath, onboardingHref, skipsShopperOnboarding } from "@/lib/onboarding";
import { mustSetPassword, passwordChangeAllowed } from "@/lib/password-gate";
import { passwordChangeHref, safePath } from "@/lib/auth-redirect";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

function loginRedirect(request: NextRequest) {
  const next = safePath(`${request.nextUrl.pathname}${request.nextUrl.search}`);
  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = "/login";
  redirectUrl.search = `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(redirectUrl);
}

function copyCookies(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie);
  });
  return to;
}

function authOutage(error: { name?: string; status?: number } | null) {
  if (!error) return false;
  if (error.name === "AuthSessionMissingError") return false;
  if (error.status === 401 || error.status === 403) return false;
  return true;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = supabaseUrl();
  const key = supabaseAnonKey();
  if (!url || !key) return supabaseResponse;

  const path = request.nextUrl.pathname;
  const navigation = request.method === "GET" || request.method === "HEAD";
  const needsAuth = path.startsWith("/account");
  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookieLooksLikeSupabaseAuth(cookie.name));

  let wroteAuthCookie = false;
  const finish = (response: NextResponse) => {
    if (wroteAuthCookie) response.headers.set("Cache-Control", "private, no-store");
    return response;
  };

  if (!hasAuthCookie) {
    if (request.cookies.get(SIGNED_IN_HINT)) {
      supabaseResponse.cookies.set(SIGNED_IN_HINT, "", {
        ...supabaseCookieOptions(),
        maxAge: 0,
      });
    }
    if (!navigation || (!needsAuth && path !== "/onboarding")) return finish(supabaseResponse);
    return finish(copyCookies(supabaseResponse, loginRedirect(request)));
  }

  const supabase = createServerClient(url, key, {
    cookieOptions: supabaseCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        if (cookiesToSet.some(({ name }) => cookieLooksLikeSupabaseAuth(name) || name.includes("code-verifier"))) {
          wroteAuthCookie = true;
        }
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (hasAuthCookie && authOutage(authError)) {
    if (path !== "/account/retry" && (needsAuth || path === "/onboarding")) {
      const dest = new URL("/account/retry", request.nextUrl.origin);
      return finish(copyCookies(supabaseResponse, NextResponse.redirect(dest)));
    }
    return finish(supabaseResponse);
  }

  if (user && request.cookies.get(SIGNED_IN_HINT)?.value !== "1") {
    supabaseResponse.cookies.set(SIGNED_IN_HINT, "1", {
      ...supabaseCookieOptions(),
      httpOnly: false,
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  if (!user && request.cookies.get(SIGNED_IN_HINT)) {
    supabaseResponse.cookies.set(SIGNED_IN_HINT, "", {
      ...supabaseCookieOptions(),
      maxAge: 0,
    });
  }

  if (user && mustSetPassword(user.app_metadata) && !passwordChangeAllowed(path)) {
    const next = navigation ? `${path}${request.nextUrl.search}` : "/account";
    const dest = new URL(passwordChangeHref(next), request.nextUrl.origin);
    return finish(copyCookies(supabaseResponse, NextResponse.redirect(dest, 303)));
  }

  if (!navigation) return finish(supabaseResponse);

  if (needsAuth && !user) {
    return finish(copyCookies(supabaseResponse, loginRedirect(request)));
  }

  if (user && !onboardingExemptPath(path)) {
    const { profile, error } = await loadMyProfile(supabase);
    if (error) {
      const dest = new URL("/account/retry", request.nextUrl.origin);
      return finish(copyCookies(supabaseResponse, NextResponse.redirect(dest)));
    }
    if (needsOnboarding(profile) && !(await skipsShopperOnboarding(supabase, profile))) {
      const dest = new URL(onboardingHref(`${path}${request.nextUrl.search}`), request.nextUrl.origin);
      return finish(copyCookies(supabaseResponse, NextResponse.redirect(dest)));
    }
  }

  return finish(supabaseResponse);
}
