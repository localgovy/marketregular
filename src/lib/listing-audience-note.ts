import { isMachineVisitor } from "@/lib/abusive-crawler";
import {
  isObviousCrawler,
  LISTING_AUDIENCE_WINDOW_MS,
  type AudienceEvent,
  type ListingKind,
} from "@/lib/listing-audience";

const memory = new Map<string, number>();

/** Fire-and-forget. A failure here must not affect the page. */
export function noteListingAudience(kind: ListingKind, slug: string, event: AudienceEvent) {
  if (typeof window === "undefined") return;
  const agent = window.navigator.userAgent;
  if (isMachineVisitor(agent) || isObviousCrawler(agent)) return;
  const key = `${kind}:${slug}:${event}`;
  const now = Date.now();
  let previous = memory.get(key) ?? 0;
  try {
    const stored = Number(window.sessionStorage.getItem(`mr-audience:${key}`) ?? "");
    if (Number.isFinite(stored)) previous = stored;
    if (now - previous < LISTING_AUDIENCE_WINDOW_MS) return;
    window.sessionStorage.setItem(`mr-audience:${key}`, String(now));
  } catch {
    if (now - previous < LISTING_AUDIENCE_WINDOW_MS) return;
    memory.set(key, now);
  }
  void fetch("/api/audience", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, slug, event }),
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => undefined);
}
