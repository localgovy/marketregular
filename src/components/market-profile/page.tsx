"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AddressLink } from "@/components/address-link";
import { ListingPortalCta } from "@/components/listing-portal-cta";
import { MarketMapLazy } from "@/components/market-map-lazy";
import {
  FacebookMark,
  GlobeMark,
  InstagramMark,
  PinMark,
  TikTokMark,
} from "@/components/marks";
import { MarketFilters, MarketTabs } from "@/components/market-profile/browse-bar";
import { useMarketBrowse } from "@/components/market-profile/use-market-browse";
import { MarketHero } from "@/components/market-profile/hero";
import { HoursCard } from "@/components/market-profile/hours-card";
import { PickupRail } from "@/components/market-profile/pickup-rail";
import { ProductGrid } from "@/components/market-profile/product-grid";
import { MarketReviews } from "@/components/market-profile/reviews";
import { VendorGrid } from "@/components/market-profile/vendor-grid";
import { siteCopy } from "@/content/site-copy";
import { filterByHeader } from "@/lib/header-match";
import { provinceTz } from "@/lib/constants";
import { externalHref, formatPhone, listingEmail, socialProfileHref } from "@/lib/format";
import { noteListingAudience } from "@/lib/listing-audience-note";
import type { AudienceEvent } from "@/lib/listing-audience";
import {
  marketBrowseSearch,
  readMarketBrowse,
  type MarketBrowseView,
} from "@/lib/market-browse";
import type { MarketProfilePreview } from "@/lib/market-profile";
import { saleOfferAt, saleWindows } from "@/lib/sale-windows";
import { inSeason, isMarketOpen, zonedParts } from "@/lib/schedule";
import { formatCensus } from "@/lib/stall-plate";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const copy = siteCopy["/markets/[slug]"];
const PAGE_SIZE = 24;

export type MarketProfileFloor = {
  slug: string;
  label: string;
  vendorCount: number;
  href: string;
};

export type MarketProfileFloorSwitch = {
  activeSlug: string;
  floors: MarketProfileFloor[];
};

function marketAddressLine(market: MarketProfilePreview["market"]) {
  const region = [market.province, market.postalCode].filter(Boolean).join(" ");
  return [market.address, market.city, region].filter(Boolean).join(", ");
}

function FloorChips({ floorSwitch }: { floorSwitch: MarketProfileFloorSwitch }) {
  return (
    <div className="mt-4 border-t border-border pt-4">
      <p id="market-floor-switch" className="text-sm text-muted-foreground">Switch market</p>
      <div className="mt-2 grid grid-cols-1 ring-1 ring-board sm:grid-cols-2" role="group" aria-labelledby="market-floor-switch">
        {floorSwitch.floors.map((floor, index) => {
          const selected = floor.slug === floorSwitch.activeSlug;
          const vendorLabel = floor.vendorCount === 1 ? "vendor" : "vendors";
          return (
            <Link
              key={floor.slug}
              href={floor.href}
              aria-current={selected ? "page" : undefined}
              className={cn(
                "flex min-h-11 min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-3 sm:flex-col sm:items-start sm:justify-start sm:py-2.5",
                index > 0 && "border-t border-board sm:border-t-0 sm:border-l",
                selected ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-card",
              )}
            >
              <span className="min-w-0 text-sm font-medium">{floor.label}</span>
              <span className={cn("type-nums text-sm whitespace-nowrap", !selected && "text-muted-foreground")}>
                {formatCensus(floor.vendorCount)} {vendorLabel}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function FindLinks({
  market,
  contact,
  applyHref,
  onTrack,
}: {
  market: MarketProfilePreview["market"];
  contact: MarketProfilePreview["contact"];
  applyHref: string | null;
  onTrack: (event: AudienceEvent) => void;
}) {
  const phoneDigits = contact.phone?.replace(/\D/g, "") ?? "";
  const tel =
    phoneDigits.length === 11 && phoneDigits.startsWith("1")
      ? `+${phoneDigits}`
      : phoneDigits.length === 10
        ? `+1${phoneDigits}`
        : null;
  const mail = listingEmail(contact.email);
  const links = [
    tel && contact.phone ? { href: `tel:${tel}`, label: formatPhone(contact.phone), external: false, track: "phone" as const } : null,
    mail ? { href: `mailto:${mail}`, label: mail, external: false, track: "email" as const } : null,
    externalHref(market.website) ? { href: externalHref(market.website) as string, label: "Website", icon: GlobeMark, external: true, track: "website" as const } : null,
    socialProfileHref("instagram", market.instagram)
      ? { href: socialProfileHref("instagram", market.instagram) as string, label: "Instagram", icon: InstagramMark, external: true, track: "instagram" as const }
      : null,
    socialProfileHref("tiktok", market.tiktok)
      ? { href: socialProfileHref("tiktok", market.tiktok) as string, label: "TikTok", icon: TikTokMark, external: true, track: null }
      : null,
    socialProfileHref("facebook", market.facebook)
      ? { href: socialProfileHref("facebook", market.facebook) as string, label: "Facebook", icon: FacebookMark, external: true, track: null }
      : null,
    applyHref ? { href: applyHref, label: "Apply", external: true, track: "apply" as const } : null,
  ].filter((item) => item != null);
  if (!links.length) return null;
  return (
    <div className="mt-4">
      <h3>{copy.findThem}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {links.map((item) => {
          const Icon = "icon" in item ? item.icon : null;
          return (
            <a
              key={item.label}
              href={item.href}
              target={item.external ? "_blank" : undefined}
              rel={item.external ? "noreferrer" : undefined}
              onClick={item.track ? () => onTrack(item.track as AudienceEvent) : undefined}
              className="stall-chip-sm inline-flex max-w-full items-center gap-1.5 bg-secondary px-3 py-1.5 text-sm font-medium"
            >
              {Icon ? <Icon size="chip" className="text-primary" /> : null}
              <span className="min-w-0 break-all">{item.label}</span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

export function MarketProfileMock({
  data,
  audience = false,
  floorSwitch,
}: {
  data: MarketProfilePreview;
  audience?: boolean;
  floorSwitch?: MarketProfileFloorSwitch;
}) {
  const market = data.market;
  const now = useNow(data.nowMs);
  const clock = new Date(now);
  const openSchedules = data.showSeasons ? data.seasonPlaces.flatMap((place) => place.schedules) : data.schedules;
  const tz = provinceTz(market.province);
  const today = zonedParts(clock, tz).weekday;
  const hereToday = openSchedules.some((row) => Number(row.weekday) === today && inSeason(clock, row.season_start, row.season_end, tz));
  const todayOpen = openSchedules.length > 0 && isMarketOpen(openSchedules, market.province, clock);
  const fallbackView: MarketBrowseView = data.products.length ? "products" : "vendors";

  const [view, setView] = useState<MarketBrowseView>(fallbackView);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [day, setDay] = useState("all");
  const [sort, setSort] = useState<"ranked" | "name" | "low" | "high">("ranked");
  const [vendorLimit, setVendorLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!audience) return;
    noteListingAudience("market", market.slug, "page_view");
  }, [audience, market.slug]);

  useEffect(() => {
    const apply = () => {
      const next = readMarketBrowse(window.location.search, fallbackView);
      setView(next.view);
      setQuery(next.q);
      setCategory(next.cat && data.categories.some((item) => item.tag === next.cat) ? next.cat : null);
      setDay(next.day);
      setSort(next.sort);
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, [data.categories, fallbackView]);

  useEffect(() => {
    const openHours = () => {
      setView("hours");
      writeUrl({ view: "hours" }, true);
    };
    window.addEventListener("mr-market-hours", openHours);
    return () => window.removeEventListener("mr-market-hours", openHours);
  });

  function writeUrl(next: { view?: MarketBrowseView; q?: string; cat?: string | null; day?: string; sort?: typeof sort }, push = false) {
    const state = {
      view: next.view ?? view,
      q: next.q ?? query,
      cat: next.cat === undefined ? category : next.cat,
      day: next.day ?? day,
      sort: next.sort ?? sort,
    };
    const href = `${window.location.pathname}${marketBrowseSearch(state)}${window.location.hash}`;
    if (push) window.history.pushState(null, "", href);
    else window.history.replaceState(null, "", href);
  }

  function track(event: AudienceEvent) {
    if (!audience) return;
    noteListingAudience("market", market.slug, event);
  }

  const vendors = useMemo(() => {
    if (!data.vendors.some((vendor) => vendor.items.some((item) => item.saleInput))) return data.vendors;
    const at = new Date(now);
    return data.vendors.map((vendor) => {
      if (!vendor.items.some((item) => item.saleInput)) return vendor;
      const windows = saleWindows(at, [{ days: vendor.days, schedules: data.schedules }]);
      const items = vendor.items.map((item) => saleOfferAt(item, vendor.slug, windows));
      return { ...vendor, items };
    });
  }, [data.schedules, data.vendors, now]);

  const browse = useMarketBrowse({
    marketSlug: market.slug,
    query,
    category,
    day,
    sort,
    initialProducts: data.products,
    initialTotal: data.productCount,
    catalogVendors: vendors,
  });

  const siblingNote = floorSwitch ? null : data.siblingNote;
  const shownProducts = browse.products;
  const shownVendors = browse.vendors.slice(0, vendorLimit);
  const searchRows = query.trim().length < 2
    ? []
    : [
        ...filterByHeader(browse.products, query, (item) => [item.name, item.vendorName]).slice(0, 4).map((item) => ({
          kind: "product" as const,
          href: `/vendors/${item.vendorSlug}`,
          name: item.name,
          detail: item.vendorName,
          logoUrl: null,
          price: null,
          saleOffer: null,
        })),
        ...filterByHeader(browse.vendors, query, (vendor) => [vendor.name, vendor.itemSearch]).slice(0, 4).map((vendor) => ({
          kind: "vendor" as const,
          href: `/vendors/${vendor.slug}`,
          name: vendor.name,
          detail: vendor.stall,
          logoUrl: vendor.logoUrl,
          price: null,
          saleOffer: null,
        })),
      ];
  const searchStatus = query.trim().length < 2 ? "idle" as const : browse.status === "loading" ? "pending" as const : browse.status === "error" ? "failed" as const : "ready" as const;

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-4 py-4 sm:px-6 sm:py-7">
      <MarketHero data={data} openSchedules={openSchedules} onTrack={track} />
      {floorSwitch ? <FloorChips floorSwitch={floorSwitch} /> : null}
      {siblingNote ? (
        <p className="mt-4 text-base text-muted-foreground">
          {siblingNote}
          {data.siblingLead && data.otherFloors.length ? (
            <>
              {` ${data.siblingLead} `}
              {data.otherFloors.map((other, index) => (
                <span key={other.slug}>
                  {index > 0 ? ", " : null}
                  <Link href={`/markets/${other.slug}`} className="font-medium text-foreground hover:underline">
                    {index === data.otherFloors.length - 1 ? `${other.name}.` : other.name}
                  </Link>
                </span>
              ))}
            </>
          ) : null}
        </p>
      ) : null}

      <MarketTabs
        view={view}
        onView={(next) => {
          setView(next);
          writeUrl({ view: next }, true);
        }}
        query={query}
        onQuery={(value) => {
          setQuery(value);
          writeUrl({ q: value });
        }}
        rows={searchRows}
        status={searchStatus}
        productCount={data.productCount}
        vendorCount={data.vendorCount}
        reviewCount={data.feed.length}
      />
      <MarketFilters
        view={view}
        query={query}
        onQuery={(value) => {
          setQuery(value);
          writeUrl({ q: value });
        }}
        rows={searchRows}
        status={searchStatus}
        category={category}
        onCategory={(value) => {
          setCategory(value);
          writeUrl({ cat: value });
        }}
        day={day}
        onDay={(value) => {
          setDay(value);
          writeUrl({ day: value });
        }}
        sort={sort}
        onSort={(value) => {
          setSort(value);
          writeUrl({ sort: value });
        }}
        categories={data.categories}
        weekdays={data.weekdays}
        today={today}
        hereToday={hereToday}
      />

      {view === "products" ? <PickupRail data={data} todayOpen={todayOpen} /> : null}

      <section id="market-panel-products" role="tabpanel" aria-labelledby="market-tab-products" hidden={view !== "products"} className="mt-2 grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2>Products</h2>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            Showing <span className="type-nums text-foreground">{formatCensus(shownProducts.length)}</span>
            {" of "}
            <span className="type-nums text-foreground">{formatCensus(browse.total)}</span>
          </p>
        </div>
        {data.publishesRoster ? (
          <ProductGrid products={shownProducts} marketSlug={market.slug} />
        ) : (
          <p className="text-base text-muted-foreground">
            This market does not publish its vendor list on this page. Search for a vendor by name to open their vendor.
          </p>
        )}
        {browse.productError ? (
          <p className="text-base">
            {browse.productError}{" "}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => browse.retry()}>
              Try again
            </button>
          </p>
        ) : null}
        {shownProducts.length < browse.total ? (
          <button type="button" onClick={() => void browse.loadMore()} className="min-h-11 text-base font-medium text-primary hover:underline">
            Load more
          </button>
        ) : null}
      </section>

      <section id="market-panel-vendors" role="tabpanel" aria-labelledby="market-tab-vendors" hidden={view !== "vendors"} className="mt-6 grid gap-4">
        <h2>{copy.vendors}</h2>
        {data.publishesRoster && data.vendorCount === 0 ? (
          <p className="text-base text-muted-foreground">No vendors are listed for this market yet.</p>
        ) : data.publishesRoster ? (
          <>
            {browse.vendorError ? (
              <p className="text-base">
                {browse.vendorError}{" "}
                <button type="button" className="font-medium text-primary hover:underline" onClick={() => browse.retry()}>
                  Try again
                </button>
              </p>
            ) : null}
            <VendorGrid vendors={shownVendors} query={query} marketSlug={market.slug} hits={browse.vendorHits} />
            {vendorLimit < browse.vendors.length ? (
              <button type="button" onClick={() => setVendorLimit(browse.vendors.length)} className="min-h-11 text-base font-medium text-primary hover:underline">
                Load more
              </button>
            ) : null}
            <div>
              <h3>All vendors</h3>
              <ul className="mt-2 grid gap-1">
                {[...data.vendors].sort((a, b) => a.name.localeCompare(b.name)).map((vendor) => (
                  <li key={vendor.id}>
                    <Link href={`/vendors/${vendor.slug}`} className="text-base font-medium hover:underline">{vendor.name}</Link>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <p className="text-base text-muted-foreground">
            This market does not publish its vendor list on this page. Search for a vendor by name to open their vendor.
          </p>
        )}
      </section>

      <section id="market-panel-hours" role="tabpanel" aria-labelledby="market-tab-hours" hidden={view !== "hours"} className="mt-6 grid gap-5">
        <h2>Hours and info</h2>
        {market.about ? <p className="text-base leading-relaxed">{market.about}</p> : null}
        <HoursCard data={data} nowMs={data.nowMs} />
        <div className="bg-card p-5 ring-1 ring-board">
          <div className="flex items-start justify-between gap-3">
            <AddressLink
              className="text-sm text-muted-foreground"
              address={market.address}
              city={market.city}
              province={market.province}
              name={market.name}
              lat={market.lat}
              lng={market.lng}
              onOpen={() => track("directions")}
            >
              {marketAddressLine(market)}
            </AddressLink>
            {data.directions ? (
              <a href={data.directions} rel="noreferrer" onClick={() => track("directions")} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
                <PinMark size="chip" />
                {copy.directions}
              </a>
            ) : null}
          </div>
          <FindLinks market={market} contact={data.contact} applyHref={data.applyHref} onTrack={track} />
          <div className="mt-4">
            <ListingPortalCta kind="market" listingId={market.id} taken={data.taken} />
          </div>
        </div>
        <MarketMapLazy markets={data.mapMarkets} load="visible" className="h-44 w-full overflow-hidden ring-1 ring-board lg:h-64" />
      </section>

      <div id="market-panel-reviews" role="tabpanel" aria-labelledby="market-tab-reviews" hidden={view !== "reviews"}>
        <MarketReviews data={data} />
      </div>
    </div>
  );
}
