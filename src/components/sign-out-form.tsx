"use client";

import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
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
