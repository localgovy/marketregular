import { cookies } from "next/headers";
import { BackButton } from "@/components/back-button";
import { LoginForm } from "@/components/login-form";
import { safePath } from "@/lib/auth-redirect";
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
import { pageMeta } from "@/lib/seo";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

export const maxDuration = 30;

export const metadata: Metadata = pageMeta({
  title: siteCopy["/login"].title,
  path: "/login",
  description: siteCopy["/login"].description,
  index: false,
});

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reset?: string }>;
}) {
  const { next: raw, error: oauthError, reset } = await searchParams;
  const next = safePath(raw);
  const resetting = reset === "1";
  const jar = await cookies();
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
