"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { LiveOffer } from "@/lib/offer-types";

export type OfferState = "loading" | "ready" | "missing" | "error";

type Entry = {
  state: OfferState;
  offer: LiveOffer | null;
  at: number;
};

const EMPTY: Entry = { state: "loading", offer: null, at: 0 };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const pending = new Map<string, { itemId: string; marketSlug?: string }>();
let timer: number | null = null;
let inflight = 0;
let watching = false;
let previewOnly = false;
let previewOfferFailure = false;

export function setPreviewOffers(on: boolean) {
  previewOnly = on;
  if (!on) {
    previewOfferFailure = false;
    cache.clear();
    pending.clear();
    emit();
  }
}

export function setPreviewOfferFailure(on: boolean) {
  previewOfferFailure = on;
}

export function offersArePreview() {
  return previewOnly;
}

export function cachedOffer(itemId: string, marketSlug?: string) {
  const direct = cache.get(keyOf(itemId, marketSlug))?.offer ?? cache.get(keyOf(itemId))?.offer;
  if (direct) return direct;
  for (const [key, entry] of cache) {
    if (key.startsWith(`${itemId}|`) && entry.offer) return entry.offer;
  }
  return null;
}

function keyOf(itemId: string, marketSlug?: string) {
  return `${itemId}|${marketSlug ?? ""}`;
}

function emit() {
  for (const listener of listeners) listener();
}

function watchVisibility() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (now - entry.at < 60_000) continue;
      const [itemId, marketSlug] = key.split("|");
      if (!itemId) continue;
      pending.set(key, { itemId, marketSlug: marketSlug || undefined });
    }
    if (pending.size) schedule();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  watchVisibility();
  return () => {
    listeners.delete(listener);
  };
}

function schedule() {
  if (timer != null) return;
  timer = globalThis.setTimeout(() => {
    timer = null;
    void flush();
  }, 30) as unknown as number;
}

async function fetchGroup(rows: Array<{ itemId: string; marketSlug?: string }>) {
  const ids = [...new Set(rows.map((row) => row.itemId))];
  const market = rows.find((row) => row.marketSlug)?.marketSlug;
  const params = new URLSearchParams({ ids: ids.join(",") });
  if (market) params.set("market", market);
  const response = await fetch(`/api/offers?${params}`, { cache: "no-store" });
  if (!response.ok) {
    for (const row of rows) {
      const key = keyOf(row.itemId, row.marketSlug);
      const previous = cache.get(key);
      cache.set(key, { state: "error", offer: previous?.offer ?? null, at: Date.now() });
    }
    return {} as Record<string, LiveOffer>;
  }
  const body = (await response.json()) as { offers?: Record<string, LiveOffer> };
  const offers = body.offers ?? {};
  for (const row of rows) {
    const offer = offers[row.itemId] ?? null;
    cache.set(keyOf(row.itemId, row.marketSlug), {
      state: offer ? "ready" : "missing",
      offer,
      at: Date.now(),
    });
  }
  return offers;
}

async function flush() {
  const batch = [...pending.values()];
  pending.clear();
  if (!batch.length || previewOnly) return;
  inflight += 1;
  try {
    const groups = new Map<string, Array<{ itemId: string; marketSlug?: string }>>();
    for (const row of batch) {
      const key = row.marketSlug ?? "";
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    for (const rows of groups.values()) {
      for (let index = 0; index < rows.length; index += 48) {
        await fetchGroup(rows.slice(index, index + 48));
        emit();
      }
    }
  } catch {
    for (const row of batch) {
      const key = keyOf(row.itemId, row.marketSlug);
      const previous = cache.get(key);
      cache.set(key, { state: "error", offer: previous?.offer ?? null, at: Date.now() });
    }
    emit();
  } finally {
    inflight -= 1;
  }
}

export function requestOffer(itemId: string, marketSlug?: string) {
  const key = keyOf(itemId, marketSlug);
  const current = cache.get(key);
  if (previewOnly) return;
  if (current && current.state !== "loading" && Date.now() - current.at < 60_000) return;
  if (!current) cache.set(key, EMPTY);
  pending.set(key, { itemId, marketSlug });
  schedule();
}

export async function refreshOffers(itemIds: string[], marketSlug?: string): Promise<
  { ok: true; offers: Record<string, LiveOffer> } | { ok: false }
> {
  const rows = [...new Set(itemIds)].map((itemId) => ({ itemId, marketSlug }));
  const offers: Record<string, LiveOffer> = {};
  if (previewOnly) {
    if (previewOfferFailure) return { ok: false };
    for (const row of rows) {
      const offer = cachedOffer(row.itemId, row.marketSlug);
      if (offer) offers[row.itemId] = offer;
    }
    return { ok: true, offers };
  }
  try {
    for (let index = 0; index < rows.length; index += 48) {
      const slice = rows.slice(index, index + 48);
      const ids = [...new Set(slice.map((row) => row.itemId))];
      const market = slice.find((row) => row.marketSlug)?.marketSlug;
      const params = new URLSearchParams({ ids: ids.join(",") });
      if (market) params.set("market", market);
      const response = await fetch(`/api/offers?${params}`, { cache: "no-store" });
      if (!response.ok) {
        for (const row of slice) {
          const key = keyOf(row.itemId, row.marketSlug);
          const previous = cache.get(key);
          cache.set(key, { state: "error", offer: previous?.offer ?? null, at: Date.now() });
        }
        emit();
        return { ok: false };
      }
      const body = (await response.json()) as { offers?: Record<string, LiveOffer> };
      const found = body.offers ?? {};
      Object.assign(offers, found);
      for (const row of slice) {
        const offer = found[row.itemId] ?? null;
        cache.set(keyOf(row.itemId, row.marketSlug), {
          state: offer ? "ready" : "missing",
          offer,
          at: Date.now(),
        });
      }
    }
  } catch {
    for (const row of rows) {
      const key = keyOf(row.itemId, row.marketSlug);
      const previous = cache.get(key);
      cache.set(key, { state: "error", offer: previous?.offer ?? null, at: Date.now() });
    }
    emit();
    return { ok: false };
  }
  emit();
  return { ok: true, offers };
}

export function primeOffers(offers: LiveOffer[], marketSlug?: string) {
  for (const offer of offers) {
    cache.set(keyOf(offer.itemId, marketSlug), { state: "ready", offer, at: Date.now() });
  }
  emit();
}

export function primeMissingOffer(itemId: string, marketSlug?: string) {
  cache.set(keyOf(itemId, marketSlug), { state: "missing", offer: null, at: Date.now() });
  emit();
}

export function useOffer(itemId: string | null, marketSlug?: string) {
  const key = itemId ? keyOf(itemId, marketSlug) : "";
  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? cache.get(key) ?? EMPTY : EMPTY),
    () => EMPTY,
  );
  useEffect(() => {
    if (itemId) requestOffer(itemId, marketSlug);
  }, [itemId, marketSlug]);
  return { state: itemId ? entry.state : "missing", offer: entry.offer };
}

export function offerStoreBusy() {
  return inflight > 0 || pending.size > 0;
}

export function anyCartOfferOpen() {
  for (const entry of cache.values()) {
    if (entry.offer?.cart) return true;
  }
  return false;
}

export function useCartOfferOpen() {
  return useSyncExternalStore(subscribe, anyCartOfferOpen, () => false);
}
