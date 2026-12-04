import Link from "next/link";
import { BackButton } from "@/components/back-button";
import { PasswordForm } from "@/components/password-form";
import { SignOutForm } from "@/components/sign-out-form";
import { Button } from "@/components/ui/button";
import { PASSWORD_RECOVERY_COOKIE, passwordChangeHref, passwordResetHref, safePath } from "@/lib/auth-redirect";
import { hasPasswordIdentity, mustSetPassword, recentlySignedIn, recoveryMatchesUser } from "@/lib/password-gate";
import { siteCopy } from "@/content/site-copy";
import { pageMeta } from "@/lib/seo";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/account/password"].title,
  path: "/account/password",
  description: siteCopy["/account/password"].description,
  index: false,
});

export default async function AccountPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [{ user }, jar, params] = await Promise.all([createAuthedServerClient(), cookies(), searchParams]);
  const next = safePath(params.next);
  if (!user) redirect(`/login?next=${encodeURIComponent(passwordChangeHref(next))}`);
  const recovery = recoveryMatchesUser(jar.get(PASSWORD_RECOVERY_COOKIE)?.value, user.id);
  const forced = mustSetPassword(user.app_metadata);
  const hasPassword = hasPasswordIdentity(user);
  const needsSignIn = !recovery && !forced && !hasPassword && !recentlySignedIn(user);
  const heading = recovery
    ? "Choose a new password"
    : forced || !hasPassword
      ? siteCopy["/account/password"].choose
      : siteCopy["/account/password"].h1;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      {forced ? null : <BackButton href="/account" />}
      <h1>{heading}</h1>
      <p className="type-lede mt-2 text-muted-foreground">
        {recovery
          ? "Your reset link is confirmed. Enter the password you want to use."
          : forced
            ? siteCopy["/account/password"].ledeForced
            : needsSignIn
              ? "Sign in again with Google, then you can set a password here."
              : !hasPassword
                ? "You can keep signing in with Google or use the password you set here."
                : siteCopy["/account/password"].lede}
      </p>
      {needsSignIn ? (
        <SignOutForm destination="password" className="mt-6">
          <Button type="submit">Sign in again</Button>
        </SignOutForm>
      ) : (
        <PasswordForm
          mode={recovery ? "recovery" : forced ? "first" : hasPassword ? "change" : "set"}
          next={next}
        />
      )}
      {!forced && hasPassword ? (
        <Link href={passwordResetHref(next)} className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
          {recovery ? "Request another reset link" : "Forgot your password?"}
        </Link>
      ) : null}
      {forced && !recovery ? (
        <SignOutForm className="mt-4" destination="reset">
          <Button type="submit" variant="outline">Sign out to request a reset link</Button>
        </SignOutForm>
      ) : null}
      {forced ? (
        <SignOutForm className="mt-6">
          <Button type="submit" variant="outline">
            {siteCopy["/account/password"].signOut}
          </Button>
        </SignOutForm>
      ) : null}
    </div>
  );
}
