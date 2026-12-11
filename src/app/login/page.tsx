import { cookies } from "next/headers";
import { BackButton } from "@/components/back-button";
import { LoginForm } from "@/components/login-form";
import { AUTH_NEXT_COOKIE } from "@/lib/auth-redirect";
import { getCurrentProfile } from "@/lib/data/catalog";
import { loginQueryError } from "@/lib/public-error";
import {
  isStallCheckoutPath,
  onboardingExemptPath,
  onboardingHref,
  skipsShopperOnboarding,
} from "@/lib/onboarding";
import { cookieLooksLikeSupabaseAuth } from "@/lib/supabase/auth-cookie";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { siteCopy } from "@/content/site-copy";
import { loginPageIndexable, loginReturnPath, pageMeta } from "@/lib/seo";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

export const maxDuration = 30;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reset?: string }>;
}): Promise<Metadata> {
  const query = await searchParams;
  return pageMeta({
    title: siteCopy["/login"].title,
    path: "/login",
    description: siteCopy["/login"].description,
    index: loginPageIndexable(query),
    follow: true,
  });
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reset?: string }>;
}) {
  const { next: raw, error: oauthError, reset } = await searchParams;
  const jar = await cookies();
  const next = loginReturnPath({
    next: raw,
    reset,
    cookie: jar.get(AUTH_NEXT_COOKIE)?.value,
  });
  const resetting = reset === "1";
  const authed = jar.getAll().some((cookie) => cookieLooksLikeSupabaseAuth(cookie.name));
  if (authed && !resetting) {
    const [profile, session] = await Promise.all([
      getCurrentProfile(),
      createAuthedServerClient(),
    ]);
    if (profile) {
      const skip =
        onboardingExemptPath(next.split(/[?#]/, 1)[0]) ||
        (session.supabase ? await skipsShopperOnboarding(session.supabase, profile) : false);
      redirect(skip ? next : onboardingHref(next));
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <BackButton href={next === "/account" ? "/" : next} />
      <h1>{resetting ? "Reset your password" : siteCopy["/login"].h1}</h1>
      {!resetting ? (
        <p className="type-lede mt-2 mb-8 text-muted-foreground">
          {isStallCheckoutPath(next) ? siteCopy["/login"].ledeCheckout : siteCopy["/login"].lede}
        </p>
      ) : null}
      <div className={resetting ? "mt-4" : undefined}>
        <LoginForm
          key={resetting ? "reset" : "sign-in"}
          next={next}
          oauthError={loginQueryError(oauthError)}
          startWithReset={resetting}
        />
      </div>
    </div>
  );
}
