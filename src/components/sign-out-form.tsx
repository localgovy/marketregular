"use client";

import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { clearImportDeskStorage } from "@/lib/imports/desk-channel";
import { EMPTY_SAVES, clearTombstones, replaceSaves } from "@/lib/saves";
import { notifyAuthCookie } from "@/lib/supabase/use-auth-cookie";

export function SignOutForm({
  children,
  className,
  destination,
}: {
  children: ReactNode;
  className?: string;
  destination?: "password" | "delete" | "reset";
}) {
  return (
    <form
      className={className}
      action={async () => {
        clearImportDeskStorage();
        clearTombstones();
        replaceSaves(EMPTY_SAVES);
        notifyAuthCookie();
        await signOut(destination);
      }}
    >
      {children}
    </form>
  );
}
