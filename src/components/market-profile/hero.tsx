"use client";

import { AddressLink } from "@/components/address-link";
import { BackButton } from "@/components/back-button";
import { Hours } from "@/components/hours";
import { HoursCard } from "@/components/market-profile/hours-card";
import { ListingScore } from "@/components/listing-score";
import { GlobeMark, PinMark, SproutMark, WeekMark } from "@/components/marks";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { SaveButton } from "@/components/save-button";
import { StallEmblem } from "@/components/stall-emblem";
import { TagList } from "@/components/tag-list";
import { VerifiedName } from "@/components/verified-stamp";
import { siteCopy } from "@/content/site-copy";
import { WEEKDAYS, provinceTz } from "@/lib/constants";
import { externalHref, formatPrice } from "@/lib/format";
import type { MarketProfilePreview } from "@/lib/market-profile";
import { formatHours, inSeason, isMarketOpen, nextOpenLabel, zonedParts } from "@/lib/schedule";
import { formatCensus } from "@/lib/stall-plate";
import { useNow } from "@/lib/use-now";
import type { AudienceEvent } from "@/lib/listing-audience";
import type { MarketSchedule } from "@/types/database";

const copy = siteCopy["/markets/[slug]"];

function marketAddressLine(market: MarketProfilePreview["market"]) {
  const region = [market.province, market.postalCode].filter(Boolean).join(" ");
  return [market.address, market.city, region].filter(Boolean).join(", ");
}

function Census({ value, label }: { value: number; label: string }) {
  return (
    <p className="min-w-0">
      <span className="type-census block max-w-full break-all text-2xl leading-none">{formatCensus(value)}</span>
      <span className="mt-0.5 block break-words text-sm text-muted-foreground">{label}</span>
    </p>
  );
}

function StatusChip({
  schedules,
  province,
  nowMs,
}: {
  schedules: MarketSchedule[];
  province: string;
  nowMs: number;
}) {
  const now = useNow(nowMs);
  const clock = new Date(now);
  const open = schedules.length > 0 && isMarketOpen(schedules, province, clock);
  if (!schedules.length) return null;
  if (open) {
    const tz = provinceTz(province);
    const weekday = zonedParts(clock, tz).weekday;
    const row = schedules.find(
      (item) => Number(item.weekday) === weekday && inSeason(clock, item.season_start, item.season_end, tz),
    );
    const day = WEEKDAYS[weekday]?.slice(0, 3);
    const hours = row ? formatHours(row.opens_at, row.closes_at) : null;
    return (
      <span className="stall-chip-sm inline-flex max-w-full flex-wrap items-center gap-1.5 bg-stamp px-3 py-1 text-sm font-medium text-chalk">
        <SproutMark size="chip" className="text-chalk" />
        <span>
          {siteCopy["every page"].status.openNow}
          {day && hours ? (
            <>
              {" · "}
              {day} <Hours value={hours} className="text-chalk" />
            </>
          ) : null}
        </span>
      </span>
    );
  }
  return (
    <span className="stall-chip-sm inline-flex items-center gap-1.5 bg-card px-3 py-1 text-sm font-medium ring-1 ring-border">
      <WeekMark size="chip" className="text-primary" />
      <span className="type-nums">{nextOpenLabel(schedules, province, clock)}</span>
    </span>
  );
}

export function MarketHero({
  data,
  openSchedules,
  onTrack,
}: {
  data: MarketProfilePreview;
  openSchedules: MarketSchedule[];
  onTrack: (event: AudienceEvent) => void;
}) {
  const market = data.market;
  const website = externalHref(market.website);
  const photos = data.products.filter((item) => item.imageUrl);
  const shown = photos.length >= 4 ? photos.slice(0, 4) : photos.slice(0, 1);
  return (
    <section aria-label="Market overview" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <BackButton href="/markets" />
          <p className="text-sm text-muted-foreground">{data.placeLine}</p>
        </div>
        <SaveButton kind="market" slug={market.slug} name={market.name} size="md" />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="min-w-0 bg-card p-5 ring-1 ring-board">
          <div className="flex min-w-0 flex-wrap items-start gap-3">
            <StallEmblem src={market.logoUrl} name={market.name} kind="market" setup={data.emblemSetup} size="lg" className="mt-1" />
            <div className="min-w-0">
              <h1 className="break-words">
                <VerifiedName slug={market.slug} name={market.name} />
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusChip schedules={openSchedules} province={market.province} nowMs={data.nowMs} />
                <ListingScore ratingAvg={market.ratingAvg} reviewCount={market.reviewCount} />
                {data.setupLabel ? (
                  <span className="stall-chip-sm bg-secondary px-3 py-1 text-sm font-medium">{data.setupLabel}</span>
                ) : null}
              </div>
            </div>
          </div>
          {market.about ? (
            <button
              type="button"
              className="mt-2 min-h-11 text-left text-sm font-medium text-primary hover:underline"
              onClick={() => window.dispatchEvent(new Event("mr-market-hours"))}
            >
              Read more
            </button>
          ) : null}
          <TagList className="mt-4" tags={market.tags} />
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <AddressLink
              className="text-sm text-muted-foreground"
              address={market.address}
              city={market.city}
              province={market.province}
              name={market.name}
              lat={market.lat}
              lng={market.lng}
              onOpen={() => onTrack("directions")}
            >
              {marketAddressLine(market)}
            </AddressLink>
            {data.directions ? (
              <a
                href={data.directions}
                rel="noreferrer"
                onClick={() => onTrack("directions")}
                className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                <PinMark size="chip" />
                {copy.directions}
              </a>
            ) : null}
          </div>
          {website ? (
            <a
              href={website}
              target="_blank"
              rel="noreferrer"
              onClick={() => onTrack("website")}
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <GlobeMark size="chip" />
              Website
            </a>
          ) : null}
          {data.publishesRoster || data.dayCount > 0 || data.productCount > 0 ? (
            <div className="mt-3 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-2 border-t border-border pt-3">
              {data.publishesRoster ? (
                <Census value={data.vendorCount} label={data.vendorCount === 1 ? "Vendor listed" : "Vendors listed"} />
              ) : null}
              {data.productCount > 0 ? (
                <Census value={data.productCount} label={data.productCount === 1 ? "Product" : "Products"} />
              ) : null}
              {data.dayCount > 0 ? (
                <Census value={data.dayCount} label={data.dayCount === 1 ? "Market day" : "Market days"} />
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="grid gap-3">
          {shown.length ? (
            <ul tabIndex={0} aria-label="Market photos" className="flex gap-3 overflow-x-auto">
              {shown.map((item) => (
                <li key={item.id} className="relative w-28 shrink-0 bg-card ring-1 ring-board lg:w-24">
                  <ProductPhotoFrame
                    name={item.name}
                    photo={{ url: item.imageUrl!, alt: item.name }}
                    className="aspect-square w-full"
                  />
                  {item.priceCents != null ? (
                    <span className="type-nums absolute bottom-2 left-2 bg-chalk px-2 py-0.5 text-sm">
                      {formatPrice(item.priceCents)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="hidden lg:block">
            <HoursCard data={data} nowMs={data.nowMs} compact />
          </div>
        </div>
      </div>
    </section>
  );
}
