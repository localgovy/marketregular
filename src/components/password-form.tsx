"use client";

import { useActionState } from "react";
import { updatePassword } from "@/app/actions/auth";
import { SignOutForm } from "@/components/sign-out-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Result = { error: string | null; reauthenticate?: boolean } | void;

export function PasswordForm({ mode, next }: { mode: "change" | "first" | "recovery" | "set"; next: string }) {
  const [state, action, pending] = useActionState(
    async (_prev: Result, formData: FormData) => updatePassword(formData),
    undefined,
  );
  if (state?.reauthenticate) {
    return (
      <SignOutForm destination="password" className="mt-6 grid justify-items-start gap-2">
        <p role="alert" className="text-sm text-destructive">{state.error}</p>
        <Button type="submit">Sign in again</Button>
      </SignOutForm>
    );
  }

  return (
    <form action={action} className="mt-8 grid gap-3">
      <input type="hidden" name="next" value={next} />
      {mode === "change" || mode === "first" ? (
        <div className="grid gap-1.5">
          <Label htmlFor="current_password">Current password</Label>
          <Input
            id="current_password"
            name="current_password"
            type="password"
            autoComplete="current-password"
            required
          />
          {mode === "first" ? <p className="text-sm text-muted-foreground">Use the one-time password from the email.</p> : null}
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="password">New password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="confirm">Confirm password</Label>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
        />
      </div>
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : "Save password"}
      </Button>
      {state && "error" in state && state.error ? (
        <p role="alert" className="text-sm text-destructive">{state.error}</p>
      ) : null}
    </form>
  );
}
