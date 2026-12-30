"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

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
    window.addEventListener("mr-quick-view", open);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mr-quick-view", open);
    };
  }, []);
  if (!request) return null;
  return (
    <ItemQuickView
      request={request}
      onClose={() => {
        const opener = request.opener;
        setRequest(null);
        const url = new URL(window.location.href);
        url.searchParams.delete("item");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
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
