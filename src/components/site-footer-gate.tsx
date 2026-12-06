"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** The merged homepage preview draws its own footer. */
export function SiteFooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  if (pathname === "/preview/homepage") return null;
  return children;
}
