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
import { BrowseBar } from "@/components/market-profile/browse-bar";
import { MarketHero } from "@/components/market-profile/hero";
import { HoursCard } from "@/components/market-profile/hours-card";
import { PickupRail } from "@/components/market-profile/pickup-rail";
import { ProductGrid } from "@/components/market-profile/product-grid";
import { MarketReviews } from "@/components/market-profile/reviews";
import { VendorGrid } from "@/components/market-profile/vendor-grid";
import { siteCopy } from "@/content/site-copy";
import { provinceTz } from "@/lib/constants";
import { externalHref, formatPhone, listingEmail, socialProfileHref } from "@/lib/format";
import { textListsName } from "@/lib/header-match";
import { noteListingAudience } from "@/lib/listing-audience-note";
import type { AudienceEvent } from "@/lib/listing-audience";
import {
  loadNextPages,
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

type ProductRow = MarketProfilePreview["products"][number];
type VendorHit = { id: string; name: string; priceCents?: number | null };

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
  const [remoteProducts, setRemoteProducts] = useState<ProductRow[]>(data.products);
  const [remoteTotal, setRemoteTotal] = useState(data.productCount);
  const [loadedFromApi, setLoadedFromApi] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [vendorHits, setVendorHits] = useState<Record<string, VendorHit[]>>({});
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

  const filteredVendors = useMemo(() => {
    const needle = query.trim();
    return vendors.filter((vendor) => {
      if (day !== "all" && !vendor.days.includes(Number(day))) return false;
      if (!needle) return true;
      if (vendorHits[vendor.slug]?.length) return true;
      return textListsName(needle, vendor.name);
    });
  }, [day, query, vendorHits, vendors]);

  useEffect(() => {
    const needle = query.trim();
    const handle = window.setTimeout(() => {
      if (!needle && !category && day === "all" && sort === "ranked") {
        setRemoteProducts(data.products);
        setRemoteTotal(data.productCount);
        setLoadedFromApi(false);
        setVendorHits({});
        return;
      }
      const params = new URLSearchParams();
      if (needle) params.set("q", needle);
      if (day !== "all") params.set("day", day);
      if (category) params.set("cat", category);
      params.set("sort", sort);
      void fetch(`/api/markets/${market.slug}/products?${params}`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("load");
          return response.json() as Promise<{ items?: ProductRow[]; total?: number }>;
        })
        .then((body) => {
          setLoadError(null);
          setLoadedFromApi(true);
          if (body.items) {
            setRemoteProducts(body.items.flatMap((item) => {
              const vendor = vendors.find((row) => row.slug === item.vendorSlug);
              return [{
                ...item,
                vendorId: vendor?.id ?? "",
                saleOffer: item.saleOffer ?? (item.canBuy ? { href: `/vendors/${item.vendorSlug}/buy/${item.id}`, label: item.containsAlcohol ? "Reserve" as const : "Buy" as const } : null),
              }];
            }));
          }
          if (typeof body.total === "number") setRemoteTotal(body.total);
        })
        .catch(() => setLoadError("More products could not be loaded. Try again."));
      void fetch(`/api/markets/${market.slug}/vendors?${params}`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("vendors");
          const body = (await response.json()) as { vendors?: Array<{ slug: string; items: VendorHit[] }> };
          const next: Record<string, VendorHit[]> = {};
          for (const row of body.vendors ?? []) next[row.slug] = row.items;
          setVendorHits(next);
        })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [category, data.productCount, data.products, day, market.slug, query, sort, vendors]);

  function loadMoreProducts() {
    const start = loadedFromApi ? remoteProducts : data.products;
    const cursor = loadedFromApi ? remoteProducts.at(-1)?.cursor ?? null : data.products.at(-1)?.cursor ?? null;
    void loadNextPages(start, cursor, async (after) => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (category) params.set("cat", category);
      if (day !== "all") params.set("day", day);
      params.set("sort", sort);
      if (after) params.set("after", after);
      const response = await fetch(`/api/markets/${market.slug}/products?${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error("load");
      const body = (await response.json()) as { items?: ProductRow[]; total?: number };
      if (typeof body.total === "number") setRemoteTotal(body.total);
      return (body.items ?? []).map((item) => {
        const vendor = vendors.find((row) => row.slug === item.vendorSlug);
        return {
          ...item,
          vendorId: vendor?.id ?? "",
          saleOffer: item.saleOffer ?? (item.canBuy ? { href: `/vendors/${item.vendorSlug}/buy/${item.id}`, label: item.containsAlcohol ? "Reserve" as const : "Buy" as const } : null),
        };
      });
    })
      .then((result) => {
        setLoadError(null);
        setRemoteProducts(result.items);
        setLoadedFromApi(true);
      })
      .catch(() => setLoadError("More products could not be loaded. Try again."));
  }

  const siblingNote = floorSwitch ? null : data.siblingNote;
  const shownProducts = remoteProducts;
  const shownVendors = filteredVendors.slice(0, vendorLimit);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6">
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

      <BrowseBar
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
        productCount={data.productCount}
        vendorCount={data.vendorCount}
        reviewCount={data.feed.length}
      />

      {view === "products" ? <PickupRail data={data} todayOpen={todayOpen} /> : null}

      <section id="market-panel-products" role="tabpanel" aria-labelledby="market-tab-products" hidden={view !== "products"} className="mt-2 grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2>Products</h2>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            Showing <span className="type-nums text-foreground">{formatCensus(shownProducts.length)}</span>
            {" of "}
            <span className="type-nums text-foreground">{formatCensus(remoteTotal)}</span>
          </p>
        </div>
        {data.publishesRoster ? (
          <ProductGrid products={shownProducts} marketSlug={market.slug} />
        ) : (
          <p className="text-base text-muted-foreground">
            This market does not publish its vendor list on this page. Search for a vendor by name to open their vendor.
          </p>
        )}
        {loadError ? <p className="text-base">{loadError}</p> : null}
        {shownProducts.length < remoteTotal ? (
          <button type="button" onClick={loadMoreProducts} className="min-h-11 text-base font-medium text-primary hover:underline">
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
            <VendorGrid vendors={shownVendors} query={query} marketSlug={market.slug} hits={vendorHits} />
            {vendorLimit < filteredVendors.length ? (
              <button type="button" onClick={() => setVendorLimit(filteredVendors.length)} className="min-h-11 text-base font-medium text-primary hover:underline">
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
