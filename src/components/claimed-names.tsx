"use client";

import { createContext, useMemo, type ReactNode } from "react";

/** Slugs present on `/preview`. `null` on live pages, which keep the allowlist. */
export const ClaimedNamesContext = createContext<ReadonlySet<string> | null>(null);

export function ClaimedNamesProvider({
  slugs,
  children,
}: {
  slugs: readonly string[];
  children: ReactNode;
}) {
  const claimed = useMemo(() => new Set(slugs), [slugs]);
  return <ClaimedNamesContext.Provider value={claimed}>{children}</ClaimedNamesContext.Provider>;
}
