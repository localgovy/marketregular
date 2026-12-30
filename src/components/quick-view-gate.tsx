"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { quickViewHistory, quickViewPopAction, quickViewUrl } from "@/lib/quick-view";

const ItemQuickView = dynamic(() => import("@/components/item-quick-view").then((mod) => mod.ItemQuickView));

export type QuickViewRequest = {
  itemId: string;
  marketSlug?: string;
  replaceKey?: string;
  opener: HTMLElement | null;
};

export function QuickViewGate() {
  const [request, setRequest] = useState<QuickViewRequest | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<Partial<QuickViewRequest>>).detail;
      const itemId = detail?.itemId ?? new URLSearchParams(window.location.search).get("item");
      if (!itemId) return;
      setRequest({
        itemId,
        marketSlug: detail?.marketSlug,
        replaceKey: detail?.replaceKey,
        opener: detail?.opener instanceof HTMLElement ? detail.opener : null,
      });
    };
    const timer = window.setTimeout(() => {
      const itemId = new URLSearchParams(window.location.search).get("item");
      if (itemId) setRequest({ itemId, opener: null });
    }, 0);
    const onPop = () => {
      setRequest((current) => {
        if (quickViewPopAction(Boolean(current), window.location.search) !== "close") return current;
        const opener = current?.opener ?? null;
        window.setTimeout(() => {
          if (opener && document.contains(opener)) opener.focus();
          else {
            const heading = document.querySelector("h1");
            if (heading instanceof HTMLElement) {
              heading.tabIndex = -1;
              heading.focus();
            }
          }
        }, 0);
        return null;
      });
    };
    window.addEventListener("mr-quick-view", open);
    window.addEventListener("popstate", onPop);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mr-quick-view", open);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  if (!request) return null;
  return (
    <ItemQuickView
      key={`${request.itemId}|${request.marketSlug ?? ""}|${request.replaceKey ?? ""}`}
      request={request}
      onClose={() => {
        const opener = request.opener;
        setRequest(null);
        const href = quickViewUrl(window.location.href, null);
        if (window.history.state && typeof window.history.state === "object" && "mrQuickView" in window.history.state) {
          window.history.back();
        } else if (quickViewHistory(false) === "replace") {
          window.history.replaceState(null, "", href);
        }
        window.setTimeout(() => {
          if (opener && document.contains(opener)) opener.focus();
          else {
            const heading = document.querySelector("h1");
            if (heading instanceof HTMLElement) {
              heading.tabIndex = -1;
              heading.focus();
            }
          }
        }, 0);
      }}
    />
  );
}
