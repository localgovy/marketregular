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
    for (const row of rows) cache.set(keyOf(row.itemId, row.marketSlug), { state: "error", offer: null, at: Date.now() });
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
  if (!batch.length) return;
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
      cache.set(keyOf(row.itemId, row.marketSlug), { state: "error", offer: null, at: Date.now() });
    }
    emit();
  } finally {
    inflight -= 1;
  }
}

export function requestOffer(itemId: string, marketSlug?: string) {
  const key = keyOf(itemId, marketSlug);
  const current = cache.get(key);
  if (current && current.state !== "loading" && Date.now() - current.at < 60_000) return;
  if (!current) cache.set(key, EMPTY);
  pending.set(key, { itemId, marketSlug });
  schedule();
}

export async function refreshOffers(itemIds: string[], marketSlug?: string) {
  const rows = [...new Set(itemIds)].map((itemId) => ({ itemId, marketSlug }));
  const offers: Record<string, LiveOffer> = {};
  for (let index = 0; index < rows.length; index += 48) {
    Object.assign(offers, await fetchGroup(rows.slice(index, index + 48)));
  }
  emit();
  return offers;
}

export function primeOffers(offers: LiveOffer[], marketSlug?: string) {
  for (const offer of offers) {
    cache.set(keyOf(offer.itemId, marketSlug), { state: "ready", offer, at: Date.now() });
  }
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
