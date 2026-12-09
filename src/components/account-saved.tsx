"use client";

import Link from "next/link";
import { AddressLink } from "@/components/address-link";
import { ListingScore } from "@/components/listing-score";
import { SavedNotesSection, type SavedNote } from "@/components/saved-notes";
import { SavedProductsSection } from "@/components/saved-products";
import { SaveButton } from "@/components/save-button";
import { VerifiedName } from "@/components/verified-stamp";
import { siteCopy } from "@/content/site-copy";
import { storedSaveSlug, type SaveAlias } from "@/lib/save-aliases";
import { useHydratedSaves } from "@/lib/use-hydrated-saves";
import type { Saves } from "@/lib/saves";
import type { Market, Vendor } from "@/types/database";

export function AccountSavedLists({
  markets,
  vendors,
  notes,
  nextHours,
  vendorWhen,
  initialSaves,
  aliases = [],
}: {
  markets: Market[];
  vendors: Vendor[];
  notes: SavedNote[];
  nextHours: Record<string, string>;
  vendorWhen: Record<string, string>;
  initialSaves: Saves;
  aliases?: readonly SaveAlias[];
}) {
  const saves = useHydratedSaves(initialSaves);
  const savedMarkets = markets.flatMap((market) => {
    const stored = storedSaveSlug(aliases, "market", saves.markets, market.slug);
    return stored ? [{ market, stored }] : [];
  });
  const savedVendors = vendors.flatMap((vendor) => {
    const stored = storedSaveSlug(aliases, "vendor", saves.vendors, vendor.slug);
    return stored ? [{ vendor, stored }] : [];
  });
  const empty =
    !savedMarkets.length &&
    !savedVendors.length &&
    !saves.blogs.length &&
    !saves.listings.length &&
    !(saves.products ?? []).length;

  if (empty) {
    return (
      <p className="text-base text-muted-foreground">
        Nothing on the list yet.{" "}
        <Link href="/markets" className="font-medium text-primary hover:underline">
          Open the directory
        </Link>
        ,{" "}
        <Link href="/products" className="font-medium text-primary hover:underline">
          products
        </Link>
        , or{" "}
        <Link href="/blog" className="font-medium text-primary hover:underline">
          the blog
        </Link>{" "}
        and press Save. It follows this account.
      </p>
    );
  }

  return (
    <div className="grid gap-6">
      <section>
        <h3>{siteCopy["/account"].markets}</h3>
        {savedMarkets.length ? (
          <ul className="mt-2 ring-1 ring-border">
            {savedMarkets.map(({ market, stored }) => {
              const hours = nextHours[market.slug];
              return (
                <li
                  key={market.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-border last:border-b-0"
                >
                  <div className="min-w-0 px-3 py-2.5">
                    <Link href={`/markets/${market.slug}`} className="text-base font-medium hover:underline">
                      <VerifiedName slug={market.slug} name={market.name} />
                    </Link>
                    <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
                      <AddressLink
                        address={market.address}
                        city={market.city}
                        province={market.province}
                        name={market.name}
                        lat={market.lat}
                        lng={market.lng}
                      />
                      <ListingScore
                        parens
                        ratingAvg={market.rating_avg}
                        reviewCount={market.review_count}
                        className="text-stamp"
                      />
                    </span>
                  </div>
                  {hours ? (
                    <span className="type-nums shrink-0 whitespace-nowrap py-2.5 text-sm text-muted-foreground">
                      {hours}
                    </span>
                  ) : (
                    <span />
                  )}
                  <span className="pr-2">
                    <SaveButton kind="market" slug={stored} name={market.name} />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{siteCopy["/account"].noMarkets}</p>
        )}
      </section>
      <section>
        <h3>{siteCopy["/account"].stalls}</h3>
        {savedVendors.length ? (
          <ul className="mt-2 ring-1 ring-border">
            {savedVendors.map(({ vendor, stored }) => (
              <li
                key={vendor.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border last:border-b-0"
              >
                <Link
                  href={`/vendors/${vendor.slug}`}
                  className="min-w-0 px-3 py-2.5 hover:bg-secondary/50"
                >
                  <span className="block text-base font-medium">{vendor.name}</span>
                  <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
                    {vendorWhen[vendor.slug] ? <span>{vendorWhen[vendor.slug]}</span> : null}
                    <ListingScore
                      parens
                      ratingAvg={vendor.rating_avg}
                      reviewCount={vendor.review_count}
                      className="text-stamp"
                    />
                  </span>
                </Link>
                <span className="pr-2">
                  <SaveButton kind="vendor" slug={stored} name={vendor.name} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No vendors on the list.</p>
        )}
      </section>
      <SavedProductsSection
        products={saves.products ?? []}
        markets={markets}
        vendors={vendors}
        aliases={aliases}
        heading="h3"
      />
      <SavedNotesSection
        notes={notes}
        slugs={saves.blogs}
        listings={saves.listings}
        markets={markets}
        vendors={vendors}
        aliases={aliases}
        heading="h3"
        listClassName="mt-2"
      />
    </div>
  );
}
