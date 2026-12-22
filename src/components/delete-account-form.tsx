"use client";

import { useActionState } from "react";
import { SignOutForm } from "@/components/sign-out-form";
import { deleteAccount } from "@/app/actions/auth";
import { clearImportDeskStorage } from "@/lib/imports/desk-channel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Result = { error: string | null; reauthenticate?: boolean } | void;

export function DeleteAccountForm({ hasPassword, recentSignIn }: { hasPassword: boolean; recentSignIn: boolean }) {
  const [state, action, pending] = useActionState(
    async (_prev: Result, formData: FormData) => {
      clearImportDeskStorage();
      return deleteAccount(formData);
    },
    undefined,
  );

  if (!hasPassword && (!recentSignIn || state?.reauthenticate)) {
    return (
      <SignOutForm destination="delete" className="mt-3 grid justify-items-start gap-2">
        <p className="text-sm text-muted-foreground">Sign in again with Google to confirm it’s you.</p>
        <Button type="submit" variant="outline">Sign in again</Button>
      </SignOutForm>
    );
  }

  return (
    <form action={action} className="mt-3 grid max-w-sm gap-3">
      {hasPassword ? (
        <>
          <Label htmlFor="delete-current">Current password</Label>
          <Input id="delete-current" name="current_password" type="password" autoComplete="current-password" required />
        </>
      ) : null}
      <Label htmlFor="delete-confirm">Type delete to confirm</Label>
      <Input id="delete-confirm" name="confirm" autoComplete="off" required />
      <Button type="submit" variant="destructive" className="w-fit" disabled={pending}>
        {pending ? "Deleting…" : "Delete account"}
      </Button>
      {state && "error" in state && state.error ? (
        <p role="alert" className="text-sm text-destructive">{state.error}</p>
      ) : null}
    </form>
  );
}
