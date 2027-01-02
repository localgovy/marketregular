import { BackButton } from "@/components/back-button";
import { SignOutForm } from "@/components/sign-out-form";
import { Button } from "@/components/ui/button";
import { confirmEmailContinue, verifyEmailOtp } from "@/app/actions/auth";
import { emailOtpType } from "@/lib/auth-callback";
import { AUTH_NEXT_COOKIE, authEmailNextPath, passwordResetHref, safePath } from "@/lib/auth-redirect";
import { siteCopy } from "@/content/site-copy";
import { pageMeta } from "@/lib/seo";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

export const metadata: Metadata = {
  ...pageMeta({
    title: siteCopy["/auth/confirm"].title,
    path: "/auth/confirm",
    description: siteCopy["/auth/confirm"].description,
    index: false,
  }),
  referrer: "no-referrer",
};

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    token_hash?: string;
    type?: string;
    next?: string;
    redirect_to?: string;
    ready?: string;
  }>;
}) {
  const [params, jar] = await Promise.all([searchParams, cookies()]);
  const next = safePath(params.next || authEmailNextPath(params.redirect_to) || jar.get(AUTH_NEXT_COOKIE)?.value);
  const recovery = params.type === "recovery";

  if (params.ready === "1") {
    const { user } = await createAuthedServerClient();
    if (!user?.email) redirect(recovery ? `${passwordResetHref(next)}&error=recovery` : "/login?error=session");
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <BackButton href={recovery ? passwordResetHref(next) : "/login"} />
        <h1>{recovery ? "Reset your password" : siteCopy["/auth/confirm"].h1}</h1>
        <p className="type-lede mt-2 mb-8 text-muted-foreground">{user.email}</p>
        <form action={confirmEmailContinue}>
          <input type="hidden" name="next" value={next} />
          {recovery ? <input type="hidden" name="type" value="recovery" /> : null}
          <Button type="submit" className="w-full">
            {siteCopy["/auth/confirm"].continue}
          </Button>
        </form>
        <SignOutForm className="mt-4">
          <Button type="submit" variant="outline" className="w-full">
            {siteCopy["/account/password"].signOut}
          </Button>
        </SignOutForm>
      </div>
    );
  }

  const tokenHash = typeof params.token_hash === "string" ? params.token_hash.trim() : "";
  const type = emailOtpType(params.type ?? null);
  const firstRecovery = type === "recovery";

  if (!tokenHash || !type) {
    redirect(firstRecovery ? `${passwordResetHref(next)}&error=recovery` : "/login?error=session");
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <BackButton href={firstRecovery ? passwordResetHref(next) : "/login"} />
      <h1>{firstRecovery ? "Reset your password" : siteCopy["/auth/confirm"].h1}</h1>
      <p className="type-lede mt-2 mb-8 text-muted-foreground">
        {firstRecovery ? "Continue to choose a new password." : siteCopy["/auth/confirm"].lede}
      </p>
      <form action={verifyEmailOtp}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="next" value={next} />
        <Button type="submit" className="w-full">
          {siteCopy["/auth/confirm"].continue}
        </Button>
      </form>
    </div>
  );
}
