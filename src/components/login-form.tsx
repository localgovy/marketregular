"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { requestPasswordReset, signInWithPassword } from "@/app/actions/auth";
import { GoogleSignIn } from "@/components/google-sign-in";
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
  startWithReset = false,
}: {
  next?: string;
  oauthError?: string;
  showCreate?: boolean;
  startWithReset?: boolean;
}) {
  const configured = isSupabaseConfigured();
  const [forgot, setForgot] = useState(startWithReset);
  const [email, setEmail] = useState("");
  const [dismissedError, setDismissedError] = useState<string>();
  const queryError = oauthError !== dismissedError ? oauthError : null;

  async function passwordAction(_prev: AuthResult, formData: FormData) {
    setDismissedError(oauthError);
    formData.set("next", next);
    return signInWithPassword(formData);
  }
  async function resetAction(_prev: AuthResult, formData: FormData) {
    setDismissedError(oauthError);
    formData.set("next", next);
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
        {queryError ? <p role="alert" className="text-sm text-destructive">{queryError}</p> : null}
        <p className="text-sm text-muted-foreground">
          {siteCopy["/login"].resetCaption}
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor="reset-email">{siteCopy["/login"].email}</Label>
          <Input id="reset-email" name="email" type="email" required autoComplete="section-login email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <Button type="submit" disabled={resetPending}>
          {resetPending ? siteCopy["/login"].sending : siteCopy["/login"].sendReset}
        </Button>
        {startWithReset ? (
          <Link href={`/login?next=${encodeURIComponent(next)}`} className="justify-self-start text-sm font-medium underline">Sign in instead</Link>
        ) : (
          <button type="button" className="justify-self-start text-sm font-medium underline" onClick={() => setForgot(false)}>
            Sign in instead
          </button>
        )}
        {resetState && "error" in resetState && resetState.error ? (
          <p role="alert" className="text-sm text-destructive">{resetState.error}</p>
        ) : null}
        {resetState && "message" in resetState && resetState.message ? (
          <p role="status" className="text-sm text-primary">{resetState.message}</p>
        ) : null}
      </form>
    );
  }

  return (
    <div className="grid gap-8">
      <AuthLegalNote mode="signin" />
      <div className="grid gap-3">
        <GoogleSignIn next={next} />
      </div>

      <p className="text-sm text-muted-foreground">{siteCopy["/login"].orEmail}</p>

      <form action={passSubmit} className="grid gap-3">
        {queryError ? <p role="alert" className="text-sm text-destructive">{queryError}</p> : null}
        <div className="grid gap-1.5">
          <Label htmlFor="email">{siteCopy["/login"].email}</Label>
          <Input id="email" name="email" type="email" required autoComplete="section-login email" value={email} onChange={(event) => setEmail(event.target.value)} />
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
        <AuthLegalNote mode="signin" />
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
          <p role="alert" className="text-sm text-destructive">{passState.error}</p>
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
