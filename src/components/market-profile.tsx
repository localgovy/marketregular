"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { textListsName } from "@/lib/header-match";
import { noteListingAudience } from "@/lib/listing-audience-note";
import type { AudienceEvent } from "@/lib/listing-audience";
import type { MarketProfilePreview, MarketProfileVendor } from "@/lib/market-profile";
import { saleOfferAt, saleWindows } from "@/lib/sale-windows";
import { AddressLink } from "@/components/address-link";
import { BackButton } from "@/components/back-button";
import { Hours } from "@/components/hours";
import { ListingAlsoLinks } from "@/components/listing-also-links";
import { ListingPortalCta } from "@/components/listing-portal-cta";
import { ListingReviewGate } from "@/components/listing-review-gate";
import { ListingScore } from "@/components/listing-score";
import { LiveFeed } from "@/components/live-feed";
import { MarketMapLazy } from "@/components/market-map-lazy";
import {
  CaretRightMark,
  CategoryMark,
  FacebookMark,
  GlobeMark,
  InstagramMark,
  PinMark,
  SproutMark,
  TikTokMark,
  WeekMark,
} from "@/components/marks";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { SaleOfferLink } from "@/components/sale-offer-link";
import { SaveButton } from "@/components/save-button";
import { SearchField } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import { TagList } from "@/components/tag-list";
import { VerifiedName } from "@/components/verified-stamp";
import { siteCopy } from "@/content/site-copy";
import { WEEKDAYS, provinceTz } from "@/lib/constants";
import { CATEGORIES } from "@/lib/landing";
import { externalHref, formatPhone, formatPrice, listingEmail, socialProfileHref } from "@/lib/format";
import {
  formatHours,
  formatSeasonRange,
  inSeason,
  isMarketOpen,
  nextOpenLabel,
  sortScheduleRows,
  zonedParts,
} from "@/lib/schedule";
import { formatCensus } from "@/lib/stall-plate";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import type { MarketSchedule } from "@/types/database";

const copy = siteCopy["/markets/[slug]"];
const PAGE_SIZE = 24;

function marketAddressLine(market: MarketProfilePreview["market"]) {
  const region = [market.province, market.postalCode].filter(Boolean).join(" ");
  return [market.address, market.city, region].filter(Boolean).join(", ");
}

function vendorMatchesQuery(vendor: MarketProfileVendor, query: string) {
  if (textListsName(query, vendor.name)) return true;
  return vendor.menu.some((item) => textListsName(query, item.name));
}

const MONTH_DAY = /^\d{2}-\d{2}$/;

function splitNote(raw: string | null | undefined): { heading: string | null; extra: string | null } {
  const text = raw?.trim() ?? "";
  if (!text) return { heading: null, extra: null };
  const sentence = text.match(/^(.+?)\.\s+([\s\S]+)$/);
  if (sentence) {
    return {
      heading: sentence[1].trim(),
      extra: sentence[2].trim() || null,
    };
  }
  const semi = text.match(/^([^;]+);\s*(.+)$/);
  if (semi) {
    return {
      heading: semi[1].trim().replace(/\.$/, ""),
      extra: semi[2].trim() || null,
    };
  }
  return { heading: text.replace(/\.$/, ""), extra: null };
}

/** The Saturday line already has a sibling sentence under the lede. */
function siblingEcho(extra: string | null, hide: boolean) {
  if (!extra || !hide) return extra;
  if (/separate from|north market|saturday farmers/i.test(extra)) return null;
  return extra;
}

function seasonLabel(rows: MarketSchedule[]) {
  const spans = rows.flatMap((row) => {
    const start = row.season_start && MONTH_DAY.test(row.season_start) ? row.season_start : null;
    const end = row.season_end && MONTH_DAY.test(row.season_end) ? row.season_end : null;
    if (!start && !end) return [];
    return [{ start, end }];
  });
  if (!spans.length) return null;
  const labels = new Set(spans.map((span) => formatSeasonRange(span.start, span.end)));
  if (labels.size === 1) return [...labels][0] ?? null;
  if (spans.some((span) => span.start && span.end && span.start > span.end)) return null;
  const starts = spans.flatMap((span) => {
    const bound = span.start ?? span.end;
    return bound ? [bound] : [];
  });
  const ends = spans.flatMap((span) => {
    const bound = span.end ?? span.start;
    return bound ? [bound] : [];
  });
  const min = [...starts].sort()[0];
  const max = [...ends].sort().at(-1);
  if (!min || !max) return null;
  return formatSeasonRange(min, max);
}

type HourSession = {
  id: string;
  weekday: number;
  today: boolean;
  extra: string | null;
  hours: string;
};

type HourGroup = {
  key: string;
  heading: string | null;
  season: string | null;
  sessions: HourSession[];
  hasToday: boolean;
};

function hourGroups(rows: MarketSchedule[], clock: Date, tz: string, hideSibling: boolean): HourGroup[] {
  const weekday = zonedParts(clock, tz).weekday;
  const sorted = sortScheduleRows(rows);
  const order: string[] = [];
  const buckets = new Map<string, MarketSchedule[]>();
  for (const row of sorted) {
    const { heading } = splitNote(row.notes);
    const key = heading
      ? `note:${heading.toLowerCase()}`
      : `season:${row.season_start ?? ""}:${row.season_end ?? ""}`;
    if (!buckets.has(key)) {
      buckets.set(key, []);
      order.push(key);
    }
    buckets.get(key)?.push(row);
  }
  const groups = order.flatMap((key) => {
    const list = buckets.get(key);
    if (!list?.length) return [];
    const { heading } = splitNote(list[0]?.notes);
    const sessions = list.map((row) => ({
      id: row.id,
      weekday: Number(row.weekday),
      today:
        Number(row.weekday) === weekday &&
        inSeason(clock, row.season_start, row.season_end, tz),
      extra: siblingEcho(splitNote(row.notes).extra, hideSibling),
      hours: formatHours(row.opens_at, row.closes_at),
    }));
    return [
      {
        key,
        heading,
        season: seasonLabel(list),
        sessions,
        hasToday: sessions.some((session) => session.today),
      },
    ];
  });
  return groups.sort((a, b) => Number(b.hasToday) - Number(a.hasToday));
}

function Census({ value, label }: { value: number; label: string }) {
  return (
    <p>
      <span className="type-census text-2xl leading-none">{formatCensus(value)}</span>
      <span className="mt-0.5 block text-sm text-muted-foreground">{label}</span>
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
      (item) =>
        Number(item.weekday) === weekday && inSeason(clock, item.season_start, item.season_end, tz),
    );
    const day = WEEKDAYS[weekday]?.slice(0, 3);
    const hours = row ? formatHours(row.opens_at, row.closes_at) : null;
    return (
      <span className="stall-chip-sm inline-flex items-center gap-1.5 bg-stamp px-3 py-1 text-sm font-medium text-chalk">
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

function SessionGroup({ group }: { group: HourGroup }) {
  const title = [group.heading, group.season].filter(Boolean).join(" · ");
  return (
    <div>
      {title ? <p className="text-sm text-muted-foreground">{title}</p> : null}
      <ul className={title ? "mt-1" : undefined}>
        {group.sessions.map((session) => (
          <li
            key={session.id}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1",
              session.today && "-mx-2 bg-secondary px-2",
            )}
          >
            <p className="min-w-0 text-sm">
              <span className={cn("font-medium", session.today && "text-primary")}>
                {WEEKDAYS[session.weekday] ?? "Day"}
                {session.today ? " · Today" : ""}
              </span>
              {session.extra ? (
                <span className="text-muted-foreground"> · {session.extra}</span>
              ) : null}
            </p>
            <Hours value={session.hours} className="text-sm font-medium text-foreground" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function HoursPanel({ data, nowMs }: { data: MarketProfilePreview; nowMs: number }) {
  const now = useNow(nowMs);
  const clock = new Date(now);
  const hideSibling = Boolean(data.siblingNote);
  const blocks = data.showSeasons
    ? data.seasonPlaces.map((place) => ({
        id: place.label,
        title: `${place.label} · ${place.place}`,
        rows: place.schedules,
        tz: provinceTz(place.province),
      }))
    : [
        {
          id: data.market.id,
          title: null as string | null,
          rows: data.schedules,
          tz: provinceTz(data.market.province),
        },
      ];
  const hasRows = blocks.some((block) => block.rows.length > 0);

  return (
    <div>
      <h2>{copy.hours}</h2>
      {hasRows ? (
        <div className="mt-3 flex flex-col gap-4">
          {blocks.map((block) => {
            const groups = hourGroups(block.rows, clock, block.tz, hideSibling);
            if (!groups.length) return null;
            return (
              <div key={block.id} className="flex flex-col gap-3">
                {block.title ? <p className="text-sm font-medium">{block.title}</p> : null}
                {groups.map((group) => (
                  <SessionGroup key={group.key} group={group} />
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Schedule coming soon.</p>
      )}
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
  const links: {
    href: string;
    label: string;
    external: boolean;
    icon?: typeof GlobeMark;
    track: AudienceEvent | null;
  }[] = [
    tel && contact.phone
      ? { href: `tel:${tel}`, label: formatPhone(contact.phone), external: false, track: "phone" as const }
      : null,
    mail ? { href: `mailto:${mail}`, label: mail, external: false, track: "email" as const } : null,
    externalHref(market.website)
      ? { href: externalHref(market.website) as string, label: "Website", icon: GlobeMark, external: true, track: "website" as const }
      : null,
    socialProfileHref("instagram", market.instagram)
      ? {
          href: socialProfileHref("instagram", market.instagram) as string,
          label: "Instagram",
          icon: InstagramMark,
          external: true,
          track: "instagram" as const,
        }
      : null,
    socialProfileHref("tiktok", market.tiktok)
      ? {
          href: socialProfileHref("tiktok", market.tiktok) as string,
          label: "TikTok",
          icon: TikTokMark,
          external: true,
          track: null,
        }
      : null,
    socialProfileHref("facebook", market.facebook)
      ? {
          href: socialProfileHref("facebook", market.facebook) as string,
          label: "Facebook",
          icon: FacebookMark,
          external: true,
          track: null,
        }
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

function VendorCard({ vendor, query }: { vendor: MarketProfileVendor; query: string }) {
  const needle = query.trim();
  const matched = needle ? vendor.menu.filter((item) => textListsName(needle, item.name)) : [];
  const lines = matched.length ? matched.slice(0, 3) : vendor.items;
  const photo = vendor.items.find((item) => item.imageUrl);
  const price = (cents: number | null) => formatPrice(cents);
  const dayLine = [
    vendor.dayLabel,
    vendor.marketCount > 1 ? `Serving ${formatCensus(vendor.marketCount)} markets` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const showStall = Boolean(vendor.placeLabel && vendor.placeCode);

  return (
    <article className="flex flex-col bg-card ring-1 ring-board">
      <div className="flex items-start justify-between gap-3 p-5 pb-2">
        <div className="flex min-w-0 items-start gap-3">
          {photo?.imageUrl ? (
            <ProductPhotoFrame
              name={vendor.name}
              photo={{ url: photo.imageUrl, alt: "" }}
              decorative
              className="size-11 shrink-0"
            />
          ) : (
            <StallEmblem
              src={vendor.logoUrl}
              name={vendor.name}
              kind="vendor"
              category={vendor.categoryId}
              size="md"
              className="mt-0.5"
            />
          )}
          <div className="min-w-0">
            <h3>
              <Link href={`/vendors/${vendor.slug}`} className="hover:text-primary hover:underline">
                {vendor.name}
              </Link>
            </h3>
            {dayLine || showStall || vendor.ratingAvg != null ? (
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
                <ListingScore compact ratingAvg={vendor.ratingAvg} reviewCount={vendor.reviewCount} />
                {dayLine || showStall ? (
                  <span>
                    {dayLine}
                    {showStall ? (
                      <>
                        {dayLine ? " · " : null}
                        {vendor.placeLabel} <span className="type-nums">{vendor.placeCode}</span>
                      </>
                    ) : null}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
        <SaveButton kind="vendor" slug={vendor.slug} name={vendor.name} size="sm" />
      </div>
      {lines.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {lines.map((item) => {
            const amount = price(item.priceCents);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2 text-sm"
              >
                <span className="min-w-32 flex-1">{item.name}</span>
                <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  {amount ? <span className="type-nums whitespace-nowrap">{amount}</span> : null}
                  {item.saleOffer ? (
                    <SaleOfferLink href={item.saleOffer.href} label={item.saleOffer.label} />
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : vendor.about ? (
        <p className="border-t border-border px-5 py-3 text-base leading-relaxed text-muted-foreground">
          {vendor.about}
        </p>
      ) : null}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-receipt px-5 py-3">
        <TagList tags={vendor.tags.slice(0, 4)} />
        <Link
          href={`/vendors/${vendor.slug}`}
          className="ml-auto inline-flex shrink-0 items-center gap-1 text-base font-medium text-primary hover:underline"
        >
          View menu
          <CaretRightMark size="control" />
        </Link>
      </footer>
    </article>
  );
}

function ProductCard({
  vendor,
  item,
}: {
  vendor: MarketProfileVendor;
  item: MarketProfileVendor["items"][number];
}) {
  const amount = formatPrice(item.priceCents);
  return (
    <article className="flex flex-col bg-card ring-1 ring-board">
      {item.imageUrl ? (
        <ProductPhotoFrame
          name={item.name}
          photo={{ url: item.imageUrl, alt: item.name }}
          className="aspect-[4/3] w-full border-b border-border"
        />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center border-b border-border bg-receipt text-primary">
          <CategoryMark category={item.category ?? vendor.categoryId} size="heading" />
        </div>
      )}
      <div className="flex flex-col gap-2 p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
          <h3>
            <Link href={`/vendors/${vendor.slug}`} className="hover:text-primary hover:underline">
              {item.name}
            </Link>
          </h3>
          {amount ? <span className="type-nums text-sm">{amount}</span> : null}
        </div>
        {item.categoryLabel ? (
          <p className="text-sm text-muted-foreground">{item.categoryLabel}</p>
        ) : null}
        <Link
          href={`/vendors/${vendor.slug}`}
          className="text-sm font-medium text-primary hover:underline"
        >
          {vendor.name}
        </Link>
        {item.saleOffer ? (
          <div>
            <SaleOfferLink href={item.saleOffer.href} label={item.saleOffer.label} />
          </div>
        ) : null}
      </div>
    </article>
  );
}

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

function FloorChips({ floorSwitch }: { floorSwitch: MarketProfileFloorSwitch }) {
  return (
    <div className="mt-4 border-t border-border pt-4">
      <p id="market-floor-switch" className="text-sm text-muted-foreground">
        Switch market
      </p>
      <div
        className="mt-2 grid grid-cols-1 ring-1 ring-board sm:grid-cols-2"
        role="group"
        aria-labelledby="market-floor-switch"
      >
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
                selected
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-foreground hover:bg-card",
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

export function MarketProfileMock({
  data,
  audience = false,
  floorSwitch,
}: {
  data: MarketProfilePreview;
  /** Public page only. Previews do not count. */
  audience?: boolean;
  /** Preview only. Swaps this profile between two listings of one market. */
  floorSwitch?: MarketProfileFloorSwitch;
}) {
  const market = data.market;
  const now = useNow(data.nowMs);
  const clock = new Date(now);
  const openSchedules = data.showSeasons
    ? data.seasonPlaces.flatMap((place) => place.schedules)
    : data.schedules;
  const tz = provinceTz(market.province);
  const today = zonedParts(clock, tz).weekday;
  const hereToday = openSchedules.some(
    (row) => Number(row.weekday) === today && inSeason(clock, row.season_start, row.season_end, tz),
  );
  const website = externalHref(market.website);

  useEffect(() => {
    if (!audience) return;
    noteListingAudience("market", market.slug, "page_view");
  }, [audience, market.slug]);

  function track(event: AudienceEvent) {
    if (!audience) return;
    noteListingAudience("market", market.slug, event);
  }

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [day, setDay] = useState("all");
  const [view, setView] = useState<"vendors" | "products">("vendors");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const vendors = useMemo(() => {
    if (!data.vendors.some((vendor) => vendor.menu.some((item) => item.saleInput))) return data.vendors;
    const at = new Date(now);
    return data.vendors.map((vendor) => {
      if (!vendor.menu.some((item) => item.saleInput)) return vendor;
      const windows = saleWindows(at, [{ days: vendor.days, schedules: data.schedules }]);
      const menu = vendor.menu.map((item) => saleOfferAt(item, vendor.slug, windows));
      return { ...vendor, menu, items: menu.slice(0, vendor.items.length) };
    });
  }, [data.schedules, data.vendors, now]);

  const filtered = useMemo(() => {
    const needle = query.trim();
    return vendors.filter((vendor) => {
      if (category && !vendor.tags.includes(category)) return false;
      if (day !== "all" && !vendor.days.includes(Number(day))) return false;
      if (!needle) return true;
      return vendorMatchesQuery(vendor, needle);
    });
  }, [category, day, query, vendors]);

  const products = useMemo(() => {
    const needle = query.trim();
    return filtered.flatMap((vendor) => {
      if (!needle) return vendor.items.map((item) => ({ item, vendor }));
      const matched = vendor.menu.filter((item) => textListsName(needle, item.name));
      const lines = matched.length ? matched : vendor.items;
      return lines.map((item) => ({ item, vendor }));
    });
  }, [filtered, query]);

  const listCount = view === "vendors" ? filtered.length : products.length;
  const visibleVendors = filtered.slice(0, limit);
  const visibleProducts = products.slice(0, limit);
  const showAlso =
    data.weekdays.length > 0 || market.tags.some((tag) => CATEGORIES.some((item) => item.tag === tag));
  const rated = data.feed.filter((item) => item.rating != null);
  const average =
    rated.length > 0 ? rated.reduce((sum, item) => sum + (item.rating ?? 0), 0) / rated.length : null;
  const siblingNote = floorSwitch ? null : data.siblingNote;

  function resetLimit() {
    setLimit(PAGE_SIZE);
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <BackButton href="/markets" />
          <p className="type-kicker text-muted-foreground">{data.placeLine}</p>
        </div>
        <div className="flex items-center gap-2">
          {website ? (
            <a
              href={website}
              target="_blank"
              rel="noreferrer"
              onClick={() => track("website")}
              className="stall-chip-sm hidden items-center gap-1.5 bg-card px-3 py-1.5 text-sm font-medium ring-1 ring-border sm:inline-flex"
            >
              <GlobeMark size="chip" className="text-primary" />
              Website
            </a>
          ) : null}
          <SaveButton kind="market" slug={market.slug} name={market.name} size="md" />
        </div>
      </div>

      <section aria-label="Market overview" className="mt-4 grid items-start gap-5 lg:grid-cols-12">
        <div className="flex flex-col bg-card p-5 ring-1 ring-board lg:col-span-7">
          <div>
            <div className="flex items-start gap-3">
              <StallEmblem
                src={market.logoUrl}
                name={market.name}
                kind="market"
                setup={data.emblemSetup}
                size="lg"
                className="mt-1"
              />
              <div className="min-w-0">
                <h1>
                  <VerifiedName slug={market.slug} name={market.name} />
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusChip schedules={openSchedules} province={market.province} nowMs={data.nowMs} />
                  <ListingScore ratingAvg={market.ratingAvg} reviewCount={market.reviewCount} />
                  {data.setupLabel ? (
                    <span className="stall-chip-sm bg-secondary px-3 py-1 text-sm font-medium">
                      {data.setupLabel}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            {floorSwitch ? <FloorChips floorSwitch={floorSwitch} /> : null}
            {market.about || market.tags.length || siblingNote ? (
              <div className="mt-4">
                {market.about ? (
                  <p className="text-base leading-relaxed text-muted-foreground">{market.about}</p>
                ) : null}
                <TagList className={market.about ? "mt-3" : undefined} tags={market.tags} />
                {siblingNote ? (
                  <p
                    className={cn(
                      "text-base text-muted-foreground",
                      market.about || market.tags.length ? "mt-3" : undefined,
                    )}
                  >
                    {siblingNote}
                    {data.siblingLead && data.otherFloors.length ? (
                      <>
                        {` ${data.siblingLead} `}
                        {data.otherFloors.map((other, index) => (
                          <span key={other.slug}>
                            {index > 0 ? ", " : null}
                            <Link
                              href={`/markets/${other.slug}`}
                              className="font-medium text-foreground hover:underline"
                            >
                              {index === data.otherFloors.length - 1 ? `${other.name}.` : other.name}
                            </Link>
                          </span>
                        ))}
                      </>
                    ) : null}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          {data.publishesRoster || data.dayCount > 0 ? (
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4">
              {data.publishesRoster ? (
                <Census
                  value={data.vendorCount}
                  label={data.vendorCount === 1 ? "Vendor listed" : "Vendors listed"}
                />
              ) : null}
              {data.dayCount > 0 ? (
                <Census
                  value={data.dayCount}
                  label={data.dayCount === 1 ? "Market day" : "Market days"}
                />
              ) : null}
            </div>
          ) : null}
          <MarketMapLazy
            markets={data.mapMarkets}
            load="visible"
            className="mt-4 h-44 w-full overflow-hidden ring-1 ring-board lg:h-64"
          />
        </div>

        <div className="flex flex-col bg-card p-5 ring-1 ring-board lg:col-span-5">
          <HoursPanel data={data} nowMs={data.nowMs} />
          <div className="mt-4 flex items-start justify-between gap-3 border-t border-border pt-4">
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
              <a
                href={data.directions}
                rel="noreferrer"
                onClick={() => track("directions")}
                className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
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
      </section>

      <section aria-label="Vendors at this market" className="mt-8 border-t border-border pt-6">
        <div className="flex items-end justify-between gap-4">
          <h2>{copy.vendors}</h2>
          {data.publishesRoster && data.vendorCount > 0 ? (
            <p className="text-right">
              <span className="type-census text-2xl">{formatCensus(data.vendorCount)}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">listed</span>
            </p>
          ) : null}
        </div>

        {data.publishesRoster && data.vendorCount === 0 ? (
          <p className="mt-4 text-base text-muted-foreground">
            No vendors are listed for this market yet.
          </p>
        ) : data.publishesRoster ? (
          <div className="mt-5 flex flex-col gap-6">
            <div className="flex flex-col gap-4 bg-secondary p-4 ring-1 ring-board">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="w-full min-w-0 sm:max-w-xl sm:flex-1">
                  <SearchField
                    size="bar"
                    value={query}
                    onChange={(value) => {
                      setQuery(value);
                      resetLimit();
                    }}
                    aria-label="Search vendors and items"
                    placeholder="Vendor or item"
                  />
                </div>
                <div className="flex items-center gap-2" role="group" aria-label="Directory view">
                  <button
                    type="button"
                    aria-pressed={view === "vendors"}
                    onClick={() => {
                      setView("vendors");
                      resetLimit();
                    }}
                    className={cn(
                      "stall-chip-sm px-3 py-1.5 text-sm font-medium",
                      view === "vendors"
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground ring-1 ring-border",
                    )}
                  >
                    Vendors
                  </button>
                  <button
                    type="button"
                    aria-pressed={view === "products"}
                    onClick={() => {
                      setView("products");
                      resetLimit();
                    }}
                    className={cn(
                      "stall-chip-sm px-3 py-1.5 text-sm font-medium",
                      view === "products"
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground ring-1 ring-border",
                    )}
                  >
                    Products
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Category</span>
                <button
                  type="button"
                  aria-pressed={category == null}
                  onClick={() => {
                    setCategory(null);
                    resetLimit();
                  }}
                  className={cn(
                    "stall-chip-sm px-3 py-1 text-sm font-medium",
                    category == null
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground ring-1 ring-border",
                  )}
                >
                  All{" "}
                  <span className="type-nums">({formatCensus(data.vendorCount)})</span>
                </button>
                {data.categories.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    aria-pressed={category === item.tag}
                    onClick={() => {
                      setCategory(item.tag);
                      resetLimit();
                    }}
                    className={cn(
                      "stall-chip-sm px-3 py-1 text-sm font-medium",
                      category === item.tag
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground ring-1 ring-border",
                    )}
                  >
                    {item.label} <span className="type-nums">({formatCensus(item.count)})</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="market-profile-day" className="text-sm text-muted-foreground">
                  Day
                </label>
                <select
                  id="market-profile-day"
                  value={day}
                  onChange={(event) => {
                    setDay(event.target.value);
                    resetLimit();
                  }}
                  className="border border-border bg-card px-2 py-1 text-base text-foreground"
                >
                  <option value="all">All market days</option>
                  {data.weekdays.map((weekday) => (
                    <option key={weekday} value={String(weekday)}>
                      {weekday === today && hereToday
                        ? `Here today (${WEEKDAYS[weekday]})`
                        : WEEKDAYS[weekday]}
                    </option>
                  ))}
                </select>
                <p aria-live="polite" className="text-sm text-muted-foreground">
                  Showing <span className="type-nums text-foreground">{formatCensus(Math.min(limit, listCount))}</span>{" "}
                  of <span className="type-nums text-foreground">{formatCensus(listCount)}</span>
                </p>
              </div>
            </div>

            {view === "vendors" ? (
              filtered.length ? (
                <div className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleVendors.map((vendor) => (
                    <VendorCard key={vendor.id} vendor={vendor} query={query} />
                  ))}
                </div>
              ) : (
                <p className="text-base text-muted-foreground">No vendors match.</p>
              )
            ) : products.length ? (
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleProducts.map(({ item, vendor }) => (
                  <ProductCard key={item.id} vendor={vendor} item={item} />
                ))}
              </div>
            ) : (
              <p className="text-base text-muted-foreground">
                {filtered.length ? "No listed items for these vendors." : "No vendors match."}
              </p>
            )}

            {limit < listCount ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setLimit(listCount)}
                  className="text-base font-medium text-primary hover:underline"
                >
                  Show the rest
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="mt-4 text-base text-muted-foreground">
            This market does not publish its vendor list on this page. Search for a vendor by name
            to open their vendor.
          </p>
        )}
      </section>

      <section
        aria-label="Related markets and reviews"
        className="mt-8 grid items-start gap-6 border-t border-border pt-6 lg:grid-cols-12"
      >
        {showAlso ? (
          <div className="bg-card p-5 ring-1 ring-board lg:col-span-5">
            <ListingAlsoLinks
              className="border-t-0 pt-0"
              heading="Other markets like this one"
              weekdays={data.weekdays}
              preserveOrder
              tags={market.tags}
            />
          </div>
        ) : null}
        <section className={cn("bg-card p-5 ring-1 ring-board", showAlso ? "lg:col-span-7" : "lg:col-span-12")}>
          <h2>Reviews</h2>
          {average != null ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Reviews average {average.toFixed(1)} / 5 from {rated.length} rated
              {data.feed.length
                ? ` · ${data.feed.length} ${data.feed.length === 1 ? "post" : "posts"}`
                : ""}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Same posts as the live list. A score is optional.
            </p>
          )}
          <div className="mt-4">
            <ListingReviewGate
              hasFeed={data.feed.length > 0}
              next={`/markets/${market.slug}`}
              markets={[data.geo]}
              stalls={data.vendors.map((vendor) => ({
                id: vendor.id,
                name: vendor.name,
                slug: vendor.slug,
                market_id: market.id,
                stall: vendor.stall,
              }))}
              initialMarketId={market.id}
            />
            {data.feed.length ? <LiveFeed initialItems={data.feed} marketId={market.id} /> : null}
          </div>
        </section>
      </section>
    </div>
  );
}
