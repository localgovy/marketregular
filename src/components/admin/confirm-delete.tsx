"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";

export function ConfirmDelete({
  action,
  label,
  confirm,
}: {
  action: (formData: FormData) => Promise<{ error: string | null } | void> | { error: string | null } | void;
  label: string;
  confirm: string;
}) {
  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string | null } | undefined, formData: FormData) => {
      const result = await action(formData);
      if (result && typeof result.error === "string") return { error: result.error };
      return { error: null };
    },
    undefined,
  );
  return (
    <form action={formAction} className="grid justify-items-start gap-2">
      <Button
        type="submit"
        variant="destructive"
        disabled={pending}
        onClick={(event) => {
          if (!window.confirm(confirm)) event.preventDefault();
        }}
      >
        {pending ? "Deleting…" : label}
      </Button>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
