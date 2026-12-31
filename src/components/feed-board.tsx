"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { siteCopy } from "@/content/site-copy";
import { FloorComposer } from "@/components/floor-composer";
import { NowLabel } from "@/components/now-label";
import { ReviewCard } from "@/components/review-card";
import { SearchCombobox } from "@/components/search-combobox";
import { filterByHeader } from "@/lib/header-match";
import {
  feedIsFiltered,
  feedSearchString,
  filterFeed,
  mentionPlaces,
  parseFeedQuery,
  tagsInFeed,
  type FeedQuery,
} from "@/lib/feed-filter";
import { tagLabel } from "@/lib/find-paths";
import { reviewFromPost } from "@/lib/floor-note";
import type { GeoMarket } from "@/lib/geo";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { FloorItem, Post, StallPick } from "@/types/database";

function queryFromParams(params: URLSearchParams): FeedQuery {
  return parseFeedQuery({
    q: params.get("q") ?? undefined,
    market: params.get("market") ?? undefined,
    vendor: params.get("vendor") ?? undefined,
    tag: params.get("tag") ?? undefined,
    sort: params.get("sort") ?? undefined,
  });
}

export function FeedBoard({
  initialItems,
  signedIn,
  stalls,
  markets,
  openSlugs,
  initialMarketId,
}: {
  initialItems: FloorItem[];
  signedIn: boolean;
  stalls: StallPick[];
  markets: GeoMarket[];
  openSlugs: string[];
  initialMarketId?: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const query = useMemo(() => queryFromParams(params), [params]);
  const open = useMemo(() => new Set(openSlugs), [openSlugs]);
  const [extra, setExtra] = useState<FloorItem[]>([]);
  const [search, setSearch] = useState(query.q);
  const [seenQ, setSeenQ] = useState(query.q);
  if (query.q !== seenQ) {
    setSeenQ(query.q);
    setSearch(query.q);
  }

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;
    const channel = supabase
      .channel("floor-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        (payload) => {
          const row = payload.new as Post;
          if (row.flagged) return;
          const item = reviewFromPost(
            {
              ...row,
              author_name: "A shopper",
              photos: row.photos ?? [],
            },
            stalls,
          );
          setExtra((current) => {
            if (current.some((post) => post.id === item.id)) return current;
            return [item, ...current].slice(0, 80);
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [stalls]);

  function go(next: FeedQuery) {
    router.replace(feedSearchString(next), { scroll: false });
  }

  const items = useMemo(() => {
    const seen = new Set(initialItems.map((item) => item.id));
    const prepend = extra.filter((item) => !seen.has(item.id));
    return [...prepend, ...initialItems].slice(0, 80);
  }, [extra, initialItems]);

  const topics = useMemo(() => tagsInFeed(items), [items]);
  const visible = useMemo(() => filterFeed(items, query), [items, query]);
  const mentions = useMemo(() => mentionPlaces(visible), [visible]);
  const openMentions = mentions.markets.filter((place) => open.has(place.slug));
  const filtered = feedIsFiltered(query);
  const marketName = query.market
    ? (markets.find((m) => m.slug === query.market)?.name ?? query.market)
    : "";
  const vendorName = query.vendor
    ? (stalls.find((s) => s.slug === query.vendor)?.name ?? query.vendor)
    : "";

  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]">
      <div className="min-w-0">
        <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border pb-3">
          <h2 className="type-column">{siteCopy["/feed"].reviews}</h2>
          <p className="flex flex-wrap items-baseline gap-x-1 text-sm">
            <Link
              href={feedSearchString({ ...query, q: "", market: "", vendor: "", tag: "" })}
              className={cn(
                "hover:text-foreground",
                filtered ? "text-muted-foreground" : "font-medium text-foreground",
              )}
            >
              {siteCopy["/feed"].allPosts}
            </Link>
            <span aria-hidden className="text-muted-foreground">
              ·
            </span>
            <label className="inline-flex items-baseline gap-1 text-muted-foreground">
              <span className="sr-only">Sort posts</span>
              <select
                value={query.sort}
                onChange={(event) =>
                  go({ ...query, sort: event.target.value as FeedQuery["sort"] })
                }
                className="bg-transparent font-medium text-foreground"
              >
                <option value="new">Newest</option>
                <option value="old">Oldest</option>
                <option value="score">Score</option>
              </select>
            </label>
          </p>
        </header>

        <SearchCombobox
          className="mt-4"
          value={search}
          onChange={setSearch}
          rows={
            search.trim().length < 2
              ? []
              : filterByHeader(items, search, (item) => [
                  item.body,
                  item.author_name,
                  item.market_name,
                  item.vendor_name,
                  item.tags.join(" "),
                ])
                  .slice(0, 6)
                  .map((item) => ({
                    kind: "post" as const,
                    href: `#feed-post-${item.id}`,
                    name: item.author_name || "Post",
                    detail: item.body.slice(0, 80),
                    logoUrl: null,
                    price: null,
                    saleOffer: null,
                    onPick: () => document.getElementById(`feed-post-${item.id}`)?.scrollIntoView({ block: "start" }),
                  }))
          }
          status={search.trim().length < 2 ? "idle" : "ready"}
          onSubmit={(next) => go({ ...query, q: next })}
          onClear={() => {
            if (query.q) go({ ...query, q: "" });
          }}
          placeholder="Post, author, market, or vendor"
          label="Find posts"
          size="page"
          submitLabel="Find"
          submitClassName="h-14 bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/80"
        />
        {topics.length ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {topics.map((tag) => {
              const on = query.tag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => go({ ...query, tag: on ? "" : tag })}
                  className={cn(
                    "stall-chip-sm px-2.5 py-1 text-sm",
                    on
                      ? "bg-primary text-primary-foreground"
                      : "border border-input bg-card text-foreground",
                  )}
                >
                  {tagLabel(tag)}
                </button>
              );
            })}
          </div>
        ) : null}
        <p className="mt-3 text-sm text-muted-foreground">
          {visible.length} {visible.length === 1 ? "post" : "posts"}
          {query.q ? ` for “${query.q}”` : null}
          {marketName ? ` at ${marketName}` : null}
          {vendorName ? ` about ${vendorName}` : null}
          {filtered ? (
            <>
              {" "}
              <Link href="/feed" className="font-medium text-primary hover:underline">
                Clear
              </Link>
            </>
          ) : null}
        </p>

        <div className="mt-4">
          {visible.length || filtered || signedIn ? (
            <FloorComposer
              signedIn={signedIn}
              stalls={stalls}
              markets={markets}
              initialMarketId={initialMarketId}
              onPosted={(item) => setExtra((current) => [item, ...current].slice(0, 80))}
            />
          ) : null}
          {visible.length ? (
            <ol>
              {visible.map((item) => (
                <ReviewCard key={item.id} id={`feed-post-${item.id}`} item={item} stalls={stalls} />
              ))}
            </ol>
          ) : (
            <div className="px-3 py-4">
              <p className="text-base text-muted-foreground">
                {filtered
                  ? "No posts match that. Clear the search or pick a place from the rail."
                  : signedIn
                    ? "The live list is empty. Write the first note, or pick a market from Calendar."
                    : "The live list is empty. Sign in to write the first note, or start with a market that's open."}
              </p>
              {!filtered && !items.length ? (
                <ul className="mt-3 grid gap-1">
                  {markets
                    .filter((market) => open.has(market.slug))
                    .slice(0, 8)
                    .map((market) => (
                      <li key={market.slug}>
                        <Link
                          href={`/markets/${market.slug}`}
                          className="font-medium hover:underline"
                        >
                          {market.name}
                        </Link>
                      </li>
                    ))}
                </ul>
              ) : null}
              {!filtered && !items.length && !signedIn ? (
                <Link
                  href="/login?next=/feed"
                  rel="nofollow"
                  className="mt-4 inline-flex text-sm font-medium text-primary hover:underline"
                >
                  {siteCopy["/feed"].signIn}
                </Link>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <h2 className="type-column">{siteCopy["/feed"].inThisFeed}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Listed are mentions of markets and vendors.
          {!mentions.markets.length && !mentions.vendors.length
            ? " No markets or vendors on these posts yet."
            : null}
        </p>
        {mentions.markets.length ? (
          <section className="mt-5">
            <p className="text-sm font-medium">Markets</p>
            <ul className="mt-1">
              {mentions.markets.map((place) => (
                <li key={place.slug}>
                  <Link
                    href={feedSearchString({ ...query, market: place.slug, vendor: "" })}
                    scroll={false}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5 text-sm hover:text-primary"
                  >
                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium">{place.name}</span>
                      {open.has(place.slug) ? (
                        <NowLabel>{siteCopy["every page"].status.open}</NowLabel>
                      ) : null}
                    </span>
                    <span className="type-nums shrink-0 text-muted-foreground">
                      {place.count}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {mentions.vendors.length ? (
          <section className="mt-5">
            <p className="text-sm font-medium">Vendors</p>
            <ul className="mt-1">
              {mentions.vendors.map((place) => (
                <li key={place.slug}>
                  <Link
                    href={feedSearchString({ ...query, vendor: place.slug, market: "" })}
                    scroll={false}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5 text-sm hover:text-primary"
                  >
                    <span className="font-medium">{place.name}</span>
                    <span className="type-nums shrink-0 text-muted-foreground">
                      {place.count}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {openMentions.length ? (
          <section className="mt-5">
            <p className="text-sm font-medium">Open now</p>
            <ul className="mt-1">
              {openMentions.map((place) => (
                <li key={place.slug}>
                  <Link
                    href={feedSearchString({ ...query, market: place.slug, vendor: "" })}
                    scroll={false}
                    className="flex items-baseline gap-2 py-1.5 text-sm hover:text-primary"
                  >
                    <span className="font-medium">{place.name}</span>
                    <NowLabel>{siteCopy["every page"].status.open}</NowLabel>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
