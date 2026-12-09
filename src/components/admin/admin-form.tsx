"use client";

import { createContext, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { AdminFormState } from "@/app/actions/admin";

const PendingContext = createContext(false);

export function AdminForm({
  action,
  className,
  children,
  resetOnSuccess = false,
}: {
  action: (prev: AdminFormState | undefined, formData: FormData) => Promise<AdminFormState>;
  className?: string;
  children: ReactNode;
  resetOnSuccess?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(action, undefined);
  useEffect(() => {
    if (resetOnSuccess && state?.error === null) formRef.current?.reset();
  }, [resetOnSuccess, state]);
  return (
    <form
      ref={formRef}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        formAction(new FormData(event.currentTarget));
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-full">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export function AdminSubmit({
  pendingLabel,
  children,
  disabled,
  ...props
}: React.ComponentProps<typeof Button> & { pendingLabel?: string }) {
  const pending = useContext(PendingContext);
  return (
    <Button {...props} type="submit" disabled={pending || disabled}>
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
