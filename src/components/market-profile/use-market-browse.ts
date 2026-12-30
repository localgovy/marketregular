"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadNextPages } from "@/lib/market-browse";
import {
  acceptBrowseReply,
  browseNeedsNetwork,
  browseParams,
  browseRequestKey,
  vendorsFromApi,
  type BrowseRequest,
} from "@/lib/market-browse-controller";
import type { MarketProfilePreview, MarketProfileVendor } from "@/lib/market-profile";

type ProductRow = MarketProfilePreview["products"][number];
type VendorHit = { id: string; name: string; priceCents?: number | null };
type ApiVendor = { slug: string; items: VendorHit[] };

export function useMarketBrowse(input: {
  marketSlug: string;
  query: string;
  category: string | null;
  day: string;
  sort: string;
  initialProducts: ProductRow[];
  initialTotal: number;
  catalogVendors: MarketProfileVendor[];
}) {
  const request: BrowseRequest = useMemo(() => ({
    market: input.marketSlug,
    query: input.query,
    category: input.category,
    day: input.day,
    sort: input.sort,
  }), [input.category, input.day, input.marketSlug, input.query, input.sort]);
  const key = browseRequestKey(request);
  const [products, setProducts] = useState(input.initialProducts);
  const [total, setTotal] = useState(input.initialTotal);
  const [apiVendors, setApiVendors] = useState<ApiVendor[] | null>(null);
  const [vendorHits, setVendorHits] = useState<Record<string, VendorHit[]>>({});
  const [loadedFromApi, setLoadedFromApi] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [vendorError, setVendorError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "more" | "error">("idle");
  const [retryTick, setRetryTick] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const started = ++latest.current;
    const handle = window.setTimeout(() => {
      if (!browseNeedsNetwork(request)) {
        setProducts(input.initialProducts);
        setTotal(input.initialTotal);
        setLoadedFromApi(false);
        setApiVendors(null);
        setVendorHits({});
        setProductError(null);
        setVendorError(null);
        setStatus("idle");
        return;
      }
      setStatus("loading");
      const params = browseParams(request);
      void fetch(`/api/markets/${input.marketSlug}/products?${params}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("load");
          return response.json() as Promise<{ items?: ProductRow[]; total?: number }>;
        })
        .then((body) => {
          if (!acceptBrowseReply(started, latest.current, controller.signal.aborted)) return;
          setProductError(null);
          setLoadedFromApi(true);
          if (body.items) {
            setProducts(body.items.map((item) => ({
              ...item,
              vendorId: item.vendorId ?? "",
              saleOffer: item.saleOffer ?? (item.canBuy ? { href: `/vendors/${item.vendorSlug}/buy/${item.id}`, label: item.containsAlcohol ? "Reserve" as const : "Buy" as const } : null),
            })));
          }
          if (typeof body.total === "number") setTotal(body.total);
          setStatus("idle");
        })
        .catch((error: unknown) => {
          if (!acceptBrowseReply(started, latest.current, controller.signal.aborted)) return;
          if (error instanceof DOMException && error.name === "AbortError") return;
          setProductError("More products could not be loaded. Try again.");
          setStatus("error");
        });
      void fetch(`/api/markets/${input.marketSlug}/vendors?${params}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("vendors");
          return response.json() as Promise<{ vendors?: ApiVendor[] }>;
        })
        .then((body) => {
          if (!acceptBrowseReply(started, latest.current, controller.signal.aborted)) return;
          const rows = body.vendors ?? [];
          setApiVendors(rows);
          const next: Record<string, VendorHit[]> = {};
          for (const row of rows) next[row.slug] = row.items;
          setVendorHits(next);
          setVendorError(null);
        })
        .catch((error: unknown) => {
          if (!acceptBrowseReply(started, latest.current, controller.signal.aborted)) return;
          if (error instanceof DOMException && error.name === "AbortError") return;
          setVendorError("Vendors could not be loaded. Try again.");
          setStatus("error");
        });
    }, 250);
    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [input.category, input.day, input.initialProducts, input.initialTotal, input.marketSlug, input.query, input.sort, key, request, retryTick]);

  async function loadMore() {
    const cursor = products.at(-1)?.cursor ?? null;
    setStatus("more");
    try {
      const result = await loadNextPages(products, cursor, async (after) => {
        const params = browseParams(request);
        if (after) params.set("after", after);
        const response = await fetch(`/api/markets/${input.marketSlug}/products?${params}`, { cache: "no-store" });
        if (!response.ok) throw new Error("load");
        const body = (await response.json()) as { items?: ProductRow[]; total?: number };
        if (typeof body.total === "number") setTotal(body.total);
        return (body.items ?? []).map((item) => ({
          ...item,
          vendorId: item.vendorId ?? "",
          saleOffer: item.saleOffer ?? (item.canBuy ? { href: `/vendors/${item.vendorSlug}/buy/${item.id}`, label: item.containsAlcohol ? "Reserve" as const : "Buy" as const } : null),
        }));
      });
      setProducts(result.items);
      setLoadedFromApi(true);
      setProductError(null);
      setStatus("idle");
    } catch {
      setProductError("More products could not be loaded. Try again.");
      setStatus("error");
    }
  }

  const vendors = apiVendors ? vendorsFromApi(apiVendors, input.catalogVendors) : input.catalogVendors;

  return {
    products,
    total,
    vendors,
    vendorHits,
    loadedFromApi,
    productError,
    vendorError,
    status,
    retry: () => setRetryTick((value) => value + 1),
    loadMore,
  };
}
