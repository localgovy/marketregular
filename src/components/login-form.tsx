"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { requestPasswordReset, signInWithPassword } from "@/app/actions/auth";
import { GoogleSignIn } from "@/components/google-sign-in";
import { CaretLeftMark } from "@/components/marks";
import { AuthLegalNote } from "@/components/auth-legal-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { siteCopy } from "@/content/site-copy";
import { isSupabaseConfigured } from "@/lib/constants";

type AuthResult = { error: string | null; message?: string } | void;

function signupHref(next: string) {
  return next && next !== "/account" ? `/signup?next=${encodeURIComponent(next)}` : "/signup";
}

export function LoginForm({
  next = "/account",
  oauthError,
  showCreate = true,
}: {
  next?: string;
  oauthError?: string;
  showCreate?: boolean;
}) {
  const configured = isSupabaseConfigured();
  const router = useRouter();
  const pathname = usePathname();
  const [forgot, setForgot] = useState(false);
  const [queryError, setQueryError] = useState(oauthError ?? null);

  useEffect(() => {
    if (!oauthError) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("error")) return;
    params.delete("error");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [oauthError, pathname, router]);

  async function passwordAction(_prev: AuthResult, formData: FormData) {
    setQueryError(null);
    formData.set("next", next);
    return signInWithPassword(formData);
  }
  async function resetAction(_prev: AuthResult, formData: FormData) {
    return requestPasswordReset(formData);
  }

  const [passState, passSubmit, passPending] = useActionState(passwordAction, undefined);
  const [resetState, resetSubmit, resetPending] = useActionState(resetAction, undefined);

  if (!configured) {
    return (
      <div className="rounded-xl bg-card p-6 ring-1 ring-foreground/10">
        <p className="type-column">{siteCopy["/login"].accountsConnecting}</p>
        <p className="mt-2 text-sm text-muted-foreground">{siteCopy["/login"].directoryOpen}</p>
      </div>
    );
  }

  if (forgot) {
    return (
      <form action={resetSubmit} className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          {siteCopy["/login"].resetCaption}
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor="reset-email">{siteCopy["/login"].email}</Label>
          <Input id="reset-email" name="email" type="email" required autoComplete="section-login email" />
        </div>
        <Button type="submit" disabled={resetPending}>
          {resetPending ? siteCopy["/login"].sending : siteCopy["/login"].sendReset}
        </Button>
        <button
          type="button"
          aria-label={siteCopy["every page"].back}
          className="-ml-1 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/[0.06] active:bg-foreground/[0.1]"
          onClick={() => setForgot(false)}
        >
          <CaretLeftMark size="row" />
        </button>
        {resetState && "error" in resetState && resetState.error ? (
          <p className="text-sm text-destructive">{resetState.error}</p>
        ) : null}
        {resetState && "message" in resetState && resetState.message ? (
          <p className="text-sm text-primary">{resetState.message}</p>
        ) : null}
      </form>
    );
  }

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <GoogleSignIn next={next} />
        <AuthLegalNote mode="signin" />
      </div>

      <p className="text-sm text-muted-foreground">{siteCopy["/login"].orEmail}</p>

      <form action={passSubmit} className="grid gap-3">
        {queryError ? <p className="text-sm text-destructive">{queryError}</p> : null}
        <div className="grid gap-1.5">
          <Label htmlFor="email">{siteCopy["/login"].email}</Label>
          <Input id="email" name="email" type="email" required autoComplete="section-login email" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">{siteCopy["/login"].password}</Label>
          <Input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="section-login current-password"
          />
        </div>
        <Button type="submit" disabled={passPending}>
          {passPending ? siteCopy["/login"].signingIn : siteCopy["/login"].submit}
        </Button>
        <button
          type="button"
          className="justify-self-start text-sm font-medium hover:underline"
          onClick={() => setForgot(true)}
        >
          {siteCopy["/login"].forgot}
        </button>
        {passState && "error" in passState && passState.error ? (
          <p className="text-sm text-destructive">{passState.error}</p>
        ) : null}
      </form>

      {showCreate ? (
        <p className="text-sm text-muted-foreground">
          {siteCopy["/login"].noAccount}{" "}
          <Link
            href={signupHref(next)}
            rel="nofollow"
            className="font-medium text-foreground hover:underline"
          >
            {siteCopy["/login"].createOne}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
