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

/** Fire-and-forget. A failure here must not affect the page. One retry covers a dropped write. */
export function noteListingAudience(kind: ListingKind, slug: string, event: AudienceEvent) {
  sendListingAudience(kind, slug, event, 0);
}

function sendListingAudience(kind: ListingKind, slug: string, event: AudienceEvent, attempt: number) {
  if (typeof window === "undefined") return;
  if (isObviousCrawler(window.navigator.userAgent)) return;
  const key = `${kind}:${slug}:${event}`;
  const now = Date.now();
  if (attempt === 0) {
    if (recent(memory.get(key) ?? 0, now)) return;
    const storageKey = `mr-audience:${key}`;
    try {
      const stored = Number(window.sessionStorage.getItem(storageKey) ?? "");
      if (Number.isFinite(stored) && recent(stored, now)) return;
    } catch {
      // This document still collapses a double-click through memory.
    }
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
      if (response.ok) {
        try {
          window.sessionStorage.setItem(`mr-audience:${key}`, String(now));
        } catch {
          // Memory already holds this document.
        }
        return;
      }
      memory.delete(key);
      if (attempt < 1 && response.status >= 500) sendListingAudience(kind, slug, event, attempt + 1);
    })
    .catch(() => {
      memory.delete(key);
      if (attempt < 1) sendListingAudience(kind, slug, event, attempt + 1);
    });
}
