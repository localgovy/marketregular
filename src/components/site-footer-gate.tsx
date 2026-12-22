"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isImportDeskPath } from "@/lib/imports/paths";

export function SiteFooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  if (pathname === "/preview/homepage" || isImportDeskPath(pathname)) return null;
  return children;
}
