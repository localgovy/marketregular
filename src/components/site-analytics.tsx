"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import type { AnalyticsProps, BeforeSendEvent } from "@vercel/analytics/next";
import { GA_MEASUREMENT_ID } from "@/lib/constants";
import { ANALYTICS_REDACT_PARAMS, isAuthAnalyticsPath, isImportAnalyticsPath, sanitizeAnalyticsUrl } from "@/lib/analytics";

const FALLBACK_MS = 4000;

function beforeSend(event: BeforeSendEvent) {
  const url = sanitizeAnalyticsUrl(event.url);
  if (url == null) return null;
  return { ...event, url };
}

export function SiteAnalytics() {
  const pathname = usePathname() ?? "";
  const started = useRef(false);
  const [ready, setReady] = useState(false);
  const [Analytics, setAnalytics] = useState<ComponentType<AnalyticsProps> | null>(
    null,
  );

  const blocked = isAuthAnalyticsPath(pathname) || isImportAnalyticsPath(pathname);
  const leftBlocked = useRef(false);

  useEffect(() => {
    const disableKey = `ga-disable-${GA_MEASUREMENT_ID}`;
    (window as unknown as Record<string, boolean | undefined>)[disableKey] = blocked;
    if (blocked) {
      leftBlocked.current = true;
      return;
    }
    if (!leftBlocked.current) return;
    leftBlocked.current = false;
    const gtag = (window as Window & { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtag !== "function") return;
    const page = new URL(location.href);
    for (const key of ANALYTICS_REDACT_PARAMS) page.searchParams.delete(key);
    page.hash = "";
    gtag("event", "page_view", { page_location: `${page.origin}${page.pathname}${page.search}` });
  }, [blocked]);

  useEffect(() => {
    if (blocked || started.current) return;

    const start = () => {
      if (started.current) return;
      started.current = true;
      setReady(true);
    };

    const onInput = () => start();
    window.addEventListener("pointerdown", onInput, { once: true, passive: true });
    window.addEventListener("keydown", onInput, { once: true });

    const timeoutId = window.setTimeout(start, FALLBACK_MS);
    const idleId =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(start, { timeout: FALLBACK_MS })
        : 0;

    return () => {
      window.removeEventListener("pointerdown", onInput);
      window.removeEventListener("keydown", onInput);
      window.clearTimeout(timeoutId);
      if (idleId && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [blocked, pathname]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void import("@vercel/analytics/next").then((mod) => {
      if (!cancelled) setAnalytics(() => mod.Analytics);
    });
    return () => {
      cancelled = true;
    };
  }, [ready]);

  if (!ready) return null;

  return (
    <>
      {!blocked && Analytics ? <Analytics beforeSend={beforeSend} /> : null}
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga-init" strategy="afterInteractive">{`
window.dataLayer=window.dataLayer||[];
function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());
var page=new URL(location.href);
${JSON.stringify(ANALYTICS_REDACT_PARAMS)}.forEach(function(key){page.searchParams.delete(key);});
page.hash='';
gtag('config','${GA_MEASUREMENT_ID}',{page_location:page.origin+page.pathname+page.search});
`}</Script>
    </>
  );
}
