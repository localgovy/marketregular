"use client";

import { useActionState } from "react";
import { submitPortalApplication } from "@/app/actions/portal-application";
import { AuthLegalNote } from "@/components/auth-legal-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ClaimTarget } from "@/types/database";

type Result = { error: string | null; message?: string } | undefined;

export function PortalRequestForm({
  kind,
  request,
  organizationDefault,
  instead,
}: {
  kind: ClaimTarget;
  request: { id: string; name: string } | null;
  organizationDefault?: string | null;
  instead?: boolean;
}) {
  const stall = kind === "vendor";
  const [state, action, pending] = useActionState(
    async (_prev: Result, formData: FormData) => submitPortalApplication(formData),
    undefined,
  );

  if (state?.message) {
    return <p role="status" className="text-base">{state.message}</p>;
  }

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="kind" value={kind} />
      {request ? (
        <>
          <input type="hidden" name="request_id" value={request.id} />
          <p className="text-base">
            {instead ? "Request " : "This account is for "}
            <span className="font-medium">{request.name}</span>
            {instead ? " instead." : "."}
          </p>
        </>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor={`${kind}-organization`}>Organization</Label>
          <Input
            id={`${kind}-organization`}
            name="organization_name"
            required
            maxLength={120}
            defaultValue={organizationDefault ?? ""}
            autoComplete="organization"
          />
        </div>
      )}
      <AuthLegalNote mode="request" />
      <Button type="submit" disabled={pending}>
        {pending
          ? "Sending…"
          : request
            ? instead
              ? stall
                ? "Request this vendor instead"
                : "Request this market instead"
              : stall
                ? "Request this vendor"
                : "Request this market"
            : "Request access"}
      </Button>
      {state?.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
    </form>
  );
}
