"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isCatalogueBrowseUrl } from "@/lib/product-browse-href";

/**
 * Category clicks update the address bar without a Next navigation.
 * Back from a guide returns to that address, so load the catalogue there
 * when this page is no longer the one on screen.
 */
export function ProductsBrowseRestore() {
  const router = useRouter();
  useEffect(() => {
    function onPop(event: PopStateEvent) {
      const url = new URL(window.location.href);
      if (!isCatalogueBrowseUrl(url)) return;
      if (document.getElementById("aisles") || document.getElementById("products-shop")) return;
      event.stopImmediatePropagation();
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
    }
    window.addEventListener("popstate", onPop, true);
    return () => window.removeEventListener("popstate", onPop, true);
  }, [router]);
  return null;
}
