"use client";

import { useActionState, useId } from "react";
import Link from "next/link";
import { signUpWithPassword } from "@/app/actions/auth";
import { GoogleSignIn } from "@/components/google-sign-in";
import { isSupabaseConfigured } from "@/lib/constants";

type AuthResult = { error: string | null; message?: string } | void;

const fieldClass =
  "h-11 w-full rounded-sm border border-[#cfc6b6] bg-card px-3 text-base text-foreground outline-none";

const chalkButton =
  "inline-flex h-11 w-full items-center justify-center rounded-sm bg-chalk px-3.5 text-sm font-semibold text-board hover:bg-white";

export function HomeSignupCard({ signedIn = false }: { signedIn?: boolean }) {
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const confirmId = useId();

  async function signUpAction(_prev: AuthResult, formData: FormData) {
    formData.set("next", "/");
    return signUpWithPassword(formData);
  }

  const [state, submit, pending] = useActionState(signUpAction, undefined);

  if (signedIn) {
    return (
      <div className="self-start rounded-sm border border-chalk/20 bg-[#123b2c]/55 p-3.5">
        <p className="font-heading text-lg leading-tight font-semibold tracking-[-0.02em]">You&apos;re signed in.</p>
        <p className="mt-1.5 text-sm text-chalk/85">Save markets and come back to them on any browser.</p>
        <Link href="/saved" className={`${chalkButton} mt-3`}>
          See what you saved
        </Link>
      </div>
    );
  }

  if (!isSupabaseConfigured()) {
    return (
      <div className="self-start rounded-sm border border-chalk/20 bg-[#123b2c]/55 p-3.5">
        <p className="font-heading text-lg leading-tight font-semibold tracking-[-0.02em]">Create an account</p>
        <p className="mt-1.5 text-sm text-chalk/85">Accounts are still connecting. The directory is open.</p>
      </div>
    );
  }

  return (
    <div className="self-start rounded-sm border border-chalk/20 bg-[#123b2c]/55 p-3.5">
      <p className="mb-2.5 font-heading text-lg leading-tight font-semibold tracking-[-0.02em]">Create an account</p>
      <GoogleSignIn
        next="/"
        label="Sign up with Google"
        buttonClassName="h-11 rounded-sm border-transparent bg-chalk text-sm font-semibold text-board hover:bg-white"
      />
      <p className="my-2.5 text-sm text-chalk/80">or use email</p>
      <form action={submit} className="grid gap-2">
        <div className="grid gap-1">
          <label htmlFor={nameId} className="text-sm font-semibold">
            Name on posts
          </label>
          <input
            id={nameId}
            name="display_name"
            required
            minLength={2}
            maxLength={60}
            autoComplete="nickname"
            className={fieldClass}
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor={emailId} className="text-sm font-semibold">
            Email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.ca"
            className={fieldClass}
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor={passwordId} className="text-sm font-semibold">
            Password
          </label>
          <input
            id={passwordId}
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            className={fieldClass}
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor={confirmId} className="text-sm font-semibold">
            Confirm password
          </label>
          <input
            id={confirmId}
            name="confirm"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            className={fieldClass}
          />
        </div>
        <button type="submit" disabled={pending} className={chalkButton}>
          {pending ? "Creating…" : "Sign up"}
        </button>
        {state && "error" in state && state.error ? (
          <p className="text-sm font-semibold text-[#f4a090]">{state.error}</p>
        ) : null}
        {state && "message" in state && state.message ? (
          <p className="text-sm font-semibold">{state.message}</p>
        ) : null}
      </form>
      <p className="mt-2.5 text-sm text-chalk/80">
        By creating an account you agree to the{" "}
        <Link href="/terms" className="font-semibold text-chalk underline">
          Terms
        </Link>{" "}
        and the{" "}
        <Link href="/privacy" className="font-semibold text-chalk underline">
          Privacy policy
        </Link>
        .
      </p>
      <p className="mt-2 text-sm text-chalk/80">
        Already have an account?{" "}
        <Link href="/login?next=%2F" rel="nofollow" className="font-semibold text-chalk underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
