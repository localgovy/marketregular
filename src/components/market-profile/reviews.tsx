"use client";

import { ListingAlsoLinks } from "@/components/listing-also-links";
import { ListingReviewGate } from "@/components/listing-review-gate";
import { LiveFeed } from "@/components/live-feed";
import { CATEGORIES } from "@/lib/landing";
import type { MarketProfilePreview } from "@/lib/market-profile";
import { cn } from "@/lib/utils";

export function MarketReviews({ data }: { data: MarketProfilePreview }) {
  const showAlso =
    data.weekdays.length > 0 || data.market.tags.some((tag) => CATEGORIES.some((item) => item.tag === tag));
  const rated = data.feed.filter((item) => item.rating != null);
  const average =
    rated.length > 0 ? rated.reduce((sum, item) => sum + (item.rating ?? 0), 0) / rated.length : null;
  return (
    <section aria-label="Related markets and reviews" className="mt-8 grid items-start gap-6 border-t border-border pt-6 lg:grid-cols-12">
      {showAlso ? (
        <div className="bg-card p-5 ring-1 ring-board lg:col-span-5">
          <ListingAlsoLinks
            className="border-t-0 pt-0"
            heading="Other markets like this one"
            weekdays={data.weekdays}
            preserveOrder
            tags={data.market.tags}
          />
        </div>
      ) : null}
      <section className={cn("bg-card p-5 ring-1 ring-board", showAlso ? "lg:col-span-7" : "lg:col-span-12")}>
        <h2>Reviews</h2>
        {average != null ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Reviews average {average.toFixed(1)} / 5 from {rated.length} rated
            {data.feed.length ? ` · ${data.feed.length} ${data.feed.length === 1 ? "post" : "posts"}` : ""}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">Same posts as the live list. A score is optional.</p>
        )}
        <div className="mt-4">
          <ListingReviewGate
            hasFeed={data.feed.length > 0}
            next={`/markets/${data.market.slug}`}
            markets={[data.geo]}
            stalls={data.vendors.map((vendor) => ({
              id: vendor.id,
              name: vendor.name,
              slug: vendor.slug,
              market_id: data.market.id,
              stall: vendor.stall,
            }))}
            initialMarketId={data.market.id}
          />
          {data.feed.length ? <LiveFeed initialItems={data.feed} marketId={data.market.id} /> : null}
        </div>
      </section>
    </section>
  );
}
