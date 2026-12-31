"use client";

import { useEffect, useState } from "react";

export type SuggestStatus = "idle" | "pending" | "ready" | "failed";

const CACHE_MS = 60_000;
const CACHE_CAP = 50;
const memory = new Map<string, { at: number; value: unknown }>();

export function normalizeSuggestQuery(query: string) {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

function readCache<T>(key: string): T | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) {
    memory.delete(key);
    return null;
  }
  return hit.value as T;
}

function writeCache(key: string, value: unknown) {
  memory.set(key, { at: Date.now(), value });
  if (memory.size <= CACHE_CAP) return;
  const oldest = memory.keys().next().value;
  if (oldest !== undefined) memory.delete(oldest);
}

export function useSuggestions<T>(path: string, query: string, empty: T) {
  const normalized = normalizeSuggestQuery(query);
  const key = `${path}?${normalized}`;
  const cached = normalized.length >= 2 ? readCache<T>(key) : null;
  const [data, setData] = useState<T>(empty);
  const [status, setStatus] = useState<SuggestStatus>("idle");
  const [settled, setSettled] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (normalized.length < 2 || readCache(key)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`${path}?q=${encodeURIComponent(normalized)}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("suggest");
          return response.json() as Promise<T>;
        })
        .then((value) => {
          if (controller.signal.aborted) return;
          writeCache(key, value);
          setData(value);
          setSettled(key);
          setStatus("ready");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setData(empty);
          setSettled(key);
          setStatus("failed");
        });
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [empty, key, normalized, path, tick]);

  if (normalized.length < 2) {
    return { data: empty, status: "idle" as const, retry() { setTick((value) => value + 1); } };
  }
  if (cached) {
    return { data: cached, status: "ready" as const, retry() { setTick((value) => value + 1); } };
  }
  return {
    data: settled === key ? data : empty,
    status: settled === key ? status : "pending",
    retry() {
      setTick((value) => value + 1);
    },
  };
}
