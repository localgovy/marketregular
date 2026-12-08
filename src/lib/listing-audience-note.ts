import {
  isObviousCrawler,
  LISTING_AUDIENCE_WINDOW_MS,
  type AudienceEvent,
  type ListingKind,
} from "@/lib/listing-audience";

const memory = new Map<string, number>();

function recent(at: number, now: number) {
  return at > 0 && now - at < LISTING_AUDIENCE_WINDOW_MS;
}

/** Fire-and-forget. A failure here must not affect the page. */
export function noteListingAudience(kind: ListingKind, slug: string, event: AudienceEvent) {
  if (typeof window === "undefined") return;
  if (isObviousCrawler(window.navigator.userAgent)) return;
  const key = `${kind}:${slug}:${event}`;
  const now = Date.now();
  if (recent(memory.get(key) ?? 0, now)) return;
  const storageKey = `mr-audience:${key}`;
  try {
    const stored = Number(window.sessionStorage.getItem(storageKey) ?? "");
    if (Number.isFinite(stored) && recent(stored, now)) return;
  } catch {
    // This document still collapses a double-click through memory.
  }
  memory.set(key, now);
  void fetch("/api/audience", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, slug, event }),
    keepalive: true,
    credentials: "same-origin",
  })
    .then((response) => {
      if (!response.ok) {
        memory.delete(key);
        return;
      }
      try {
        window.sessionStorage.setItem(storageKey, String(now));
      } catch {
        // Memory already holds this document.
      }
    })
    .catch(() => {
      memory.delete(key);
    });
}
