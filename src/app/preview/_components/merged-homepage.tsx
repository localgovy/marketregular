"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { homeClockView } from "@/app/preview/_lib/merged-home-clock";
import type {
  MergedChipKind,
  MergedHeroPlate,
  MergedHomeData,
  MergedMarketCard,
} from "@/app/preview/_lib/merged-home-data";
import { useNow } from "@/lib/use-now";
import { CaretDownMark, CaretLeftMark, CaretRightMark, PinMark } from "@/components/marks";
import { SaleOfferLink } from "@/components/sale-offer-link";
import { HomeSignupCard } from "@/components/home-signup-card";
import { SITE_LOGO, SITE_NAME, SITE_WORDMARK_GREEN_UI, SITE_WORDMARK_UI } from "@/lib/constants";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/markets", label: "Markets" },
  { href: "/products", label: "Products" },
  { href: "/events", label: "Events" },
  { href: "/saved", label: "Saved" },
] as const;

const FOOTER = [
  { href: "/about", label: "About" },
  { href: "/blog", label: "Blog" },
  { href: "/events", label: "Events" },
  { href: "/login", label: "Sign in" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
] as const;

type TabId = "open" | "later" | "weekend" | "near";

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(query.matches);
    apply();
    setReady(true);
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return { reduced, ready };
}

function HeroPlateRotator({
  plates,
  startDelay = 5000,
  zoom = false,
}: {
  plates: MergedHeroPlate[];
  startDelay?: number;
  zoom?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const { reduced, ready } = useReducedMotion();
  useEffect(() => {
    if (reduced) setIndex(0);
  }, [reduced]);
  useEffect(() => {
    if (!ready || reduced || paused || plates.length < 2) return;
    let timer = 0;
    const start = window.setTimeout(() => {
      setIndex((current) => (current + 1) % plates.length);
      timer = window.setInterval(() => {
        setIndex((current) => (current + 1) % plates.length);
      }, 5000);
    }, startDelay);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [paused, plates.length, ready, reduced, startDelay]);
  const plate = plates[index] ?? plates[0];
  if (!plate) return null;
  const showPrice = plates.some((item) => item.price);
  return (
    <div
      className="group relative isolate flex min-h-[230px] flex-col justify-end overflow-hidden rounded-sm bg-secondary text-white"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocused(false);
      }}
    >
      <img
        key={plate.imageUrl}
        src={plate.imageUrl}
        alt=""
        className={cn(
          "absolute inset-0 -z-20 size-full object-cover",
          zoom && "transition-transform duration-500 group-hover:scale-[1.03]",
        )}
      />
      <span className="absolute inset-x-0 bottom-0 -z-10 h-[62%] bg-gradient-to-t from-[rgba(18,22,16,0.88)] to-transparent" />
      <Link
        href={plate.href}
        aria-label={plate.title}
        className="absolute inset-0 z-0"
      />
      {plate.price ? (
        <span className="type-nums pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-sm bg-card px-2 py-1 text-sm text-foreground">
          {plate.price}
        </span>
      ) : null}
      <div className="pointer-events-none relative z-10 flex min-h-[230px] flex-col justify-end p-3 text-white">
        <b className="block break-words font-heading text-xl leading-tight font-semibold tracking-[-0.03em]">
          {plate.title}
        </b>
        <small className="mt-0.5 block break-words text-sm">{plate.caption}</small>
        {plate.saleOffer ? (
          <div className="pointer-events-auto mt-2">
            <SaleOfferLink href={plate.saleOffer.href} label={plate.saleOffer.label} />
          </div>
        ) : null}
      </div>
      {plates.length > 1 ? (
        <div
          className={cn(
            "absolute top-2.5 right-2.5 z-10 flex flex-nowrap justify-end gap-1",
            showPrice ? "max-w-[calc(100%-4.25rem)]" : "max-w-[calc(100%-1.25rem)]",
          )}
          role="group"
          aria-label="Choose a photo"
        >
          {plates.map((item, itemIndex) => {
            const selected = itemIndex === index;
            return (
              <button
                key={`${item.href}-${itemIndex}`}
                type="button"
                aria-label={item.title}
                aria-current={selected ? "true" : undefined}
                onClick={() => setIndex(itemIndex)}
                className={cn(
                  "size-6 shrink-0 rounded-full border border-white/80 shadow-[0_0_0_1px_rgba(18,22,16,0.45)]",
                  selected ? "bg-white" : "bg-white/40 hover:bg-white/70",
                )}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function tally(count: number) {
  return count.toLocaleString("en-CA");
}

function chipClass(kind: MergedChipKind) {
  return cn(
    "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm border px-2 text-sm font-medium",
    kind === "open" && "border-[#c3d8cb] bg-[#e3eee7] text-[#27483d]",
    kind === "later" && "border-[#e6cdb6] bg-[#f6eadf] text-[#7a4a2a]",
    kind === "done" && "border-border bg-secondary text-muted-foreground",
    kind === "next" && "border-border bg-card text-muted-foreground",
  );
}

function WhenLine({ when }: { when: string }) {
  const [lead, hours] = when.split(" · ");
  if (!hours) {
    return <span className="text-sm font-semibold text-[#38342f]">{when}</span>;
  }
  return (
    <span className="text-sm font-semibold text-[#38342f]">
      <span className="block">{lead}</span>
      <span className="block">{hours}</span>
    </span>
  );
}

function ChipDot({ kind }: { kind: MergedChipKind }) {
  if (kind !== "open" && kind !== "later") return null;
  return (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", kind === "open" ? "bg-primary" : "bg-[#c47a3c]")}
    />
  );
}

function weekendSample(cards: MergedMarketCard[], cap: number) {
  const saturday = cards.filter((card) => card.chip === "Saturday");
  const sunday = cards.filter((card) => card.chip === "Sunday");
  const mixed: MergedMarketCard[] = [];
  for (let index = 0; index < 5 && mixed.length < cap; index += 1) {
    const sat = saturday[index];
    const sun = sunday[index];
    if (sat) mixed.push(sat);
    if (mixed.length < cap && sun) mixed.push(sun);
  }
  if (mixed.length >= cap) return mixed;
  const used = new Set(mixed.map((card) => card.id));
  for (const card of [...saturday, ...sunday]) {
    if (mixed.length >= cap) break;
    if (used.has(card.id)) continue;
    mixed.push(card);
  }
  return mixed;
}

function kmBetween(origin: { lat: number; lng: number }, card: MergedMarketCard) {
  if (card.lat == null || card.lng == null) return Number.POSITIVE_INFINITY;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(card.lat - origin.lat);
  const dLng = toRad(card.lng - origin.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(origin.lat)) * Math.cos(toRad(card.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function MergedHomepage({
  data,
  mockChrome = false,
  signedIn,
}: {
  data: MergedHomeData;
  mockChrome?: boolean;
  /** Set for a preview. Omit on the public homepage so the hint cookie can choose. */
  signedIn?: boolean;
}) {
  const nowMs = useNow(data.renderedAt);
  const live = useMemo(() => homeClockView(new Date(nowMs), data.clock), [data.clock, nowMs]);
  const markets = live.markets;
  const products = data.products.map((product, index) => ({
    ...product,
    ...(live.products[index] ?? {}),
  }));
  const vendors = data.vendors.map((vendor, index) => ({
    ...vendor,
    where: live.vendors[index] ?? vendor.where,
  }));
  const searchId = useId();
  const railRef = useRef<HTMLUListElement>(null);
  const nearRequest = useRef(0);
  const [tab, setTab] = useState<TabId>("open");
  const [origin, setOrigin] = useState<{ lat: number; lng: number } | null>(null);
  const [nearNote, setNearNote] = useState(false);
  const [locating, setLocating] = useState(false);
  const [railAtStart, setRailAtStart] = useState(true);
  const [railAtEnd, setRailAtEnd] = useState(false);

  const marketCards = useMemo(() => {
    const cap = 10;
    if (tab === "open") return markets.open.slice(0, cap);
    if (tab === "later") return markets.later.slice(0, cap);
    if (tab === "near" && origin) {
      return [...markets.near]
        .sort((a, b) => kmBetween(origin, a) - kmBetween(origin, b))
        .slice(0, cap);
    }
    return weekendSample(markets.weekend, cap);
  }, [markets, origin, tab]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const sync = () => {
      setRailAtStart(rail.scrollLeft < 4);
      setRailAtEnd(rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4);
    };
    sync();
    rail.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      rail.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [products.length]);

  function scrollRail(direction: number) {
    const rail = railRef.current;
    const card = rail?.querySelector("li");
    if (!rail || !(card instanceof HTMLElement)) return;
    rail.scrollBy({ left: direction * (card.offsetWidth + 10) * 3, behavior: "smooth" });
  }

  function chooseTab(next: TabId) {
    setTab(next);
    if (next !== "near") {
      nearRequest.current += 1;
      setNearNote(false);
      setLocating(false);
      return;
    }
    if (origin) {
      setNearNote(false);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setNearNote(true);
      return;
    }
    const request = (nearRequest.current += 1);
    setLocating(true);
    setNearNote(false);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (nearRequest.current !== request) return;
        setOrigin({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocating(false);
        setNearNote(false);
      },
      () => {
        if (nearRequest.current !== request) return;
        setLocating(false);
        setNearNote(true);
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  }

  const censusLine = `${tally(data.census.markets)} markets, ${tally(data.census.vendors)} vendors and ${tally(data.census.menus)} menu items`;

  return (
    <div className="bg-background text-foreground">
      {mockChrome ? (
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      ) : null}
      {mockChrome ? (
      <header className="sticky top-0 z-40 border-b border-[#1f372f] bg-board text-chalk">
        <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-x-4 px-4 min-[900px]:min-h-16 min-[900px]:flex-nowrap">
          <Link href="/" className="inline-flex h-14 items-center gap-2.5 min-[900px]:h-16">
            <img
              src={SITE_LOGO}
              alt=""
              width={32}
              height={32}
              className="size-8 rounded-sm bg-[#123b2c]"
            />
            <img
              src={SITE_WORDMARK_UI}
              alt={SITE_NAME}
              width={148}
              height={22}
              className="h-[19px] w-auto min-[900px]:h-[22px]"
            />
          </Link>
          <nav
            aria-label="Primary"
            className="order-3 -mx-2 flex w-full gap-0.5 overflow-x-auto pb-1.5 min-[900px]:order-none min-[900px]:mx-0 min-[900px]:ms-7 min-[900px]:me-auto min-[900px]:w-auto min-[900px]:overflow-visible min-[900px]:pb-0"
          >
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex h-9 items-center rounded-sm px-3 text-sm font-medium whitespace-nowrap text-chalk hover:bg-chalk/10"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <details className="relative">
            <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-sm border border-chalk/40 px-3.5 text-sm font-medium text-chalk hover:bg-chalk/10 [&::-webkit-details-marker]:hidden">
              Claim a listing
              <CaretDownMark size="control" />
            </summary>
            <div className="absolute top-[46px] right-0 z-20 grid w-[min(300px,86vw)] gap-2.5 rounded-sm border border-border bg-card p-3.5 text-foreground shadow-lg">
              <p className="text-sm text-muted-foreground">Keep your hours, menu or vendor lineup current.</p>
              <Link
                href="/vendor"
                className="inline-flex min-h-10 items-center justify-center rounded-sm bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#2f554a]"
              >
                Claim a vendor listing
              </Link>
              <Link
                href="/market"
                className="inline-flex min-h-10 items-center justify-center rounded-sm border border-[#cfc6b6] px-3.5 text-sm font-semibold text-board hover:bg-secondary"
              >
                Claim a market listing
              </Link>
            </div>
          </details>
        </div>
      </header>
      ) : null}

      <div id="main">
        <section aria-labelledby="home-title" className="px-4 pt-6 pb-2 min-[900px]:pt-8 min-[900px]:pb-3">
          <div className="mx-auto grid w-full max-w-[1240px] gap-5 min-[900px]:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] min-[900px]:items-stretch min-[900px]:gap-9">
            <div>
              {mockChrome ? (
                <p className="mb-2.5 font-heading text-base font-semibold tracking-[-0.02em] text-primary">
                  {SITE_NAME}
                </p>
              ) : null}
              <h1 id="home-title">Find your next market.</h1>
              <p className="mt-3 max-w-[34ch] text-lg leading-snug text-[#38342f]">
                Buy products from vendors at Ontario farmers&apos; markets and holiday markets, then see when and where to go.
              </p>
              <form action="/products" method="get" role="search" className="mt-4 grid gap-1.5">
                <label htmlFor={searchId} className="text-sm font-semibold">
                  Search products or vendors
                </label>
                <div className="flex overflow-hidden rounded-sm border border-[#cfc6b6] bg-card shadow-[inset_0_1px_0_#fff] focus-within:border-primary focus-within:shadow-[0_0_0_3px_rgba(58,101,88,0.22)]">
                  <input
                    id={searchId}
                    name="q"
                    type="search"
                    placeholder="Sourdough or Future Bakery"
                    autoComplete="off"
                    className="h-[52px] min-w-0 flex-1 bg-transparent px-3.5 text-base outline-none"
                  />
                  <button
                    type="submit"
                    className="min-w-[92px] bg-primary px-5 font-semibold text-primary-foreground hover:bg-[#2f554a]"
                  >
                    Search
                  </button>
                </div>
              </form>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="Popular searches">
                <span className="me-0.5 text-sm font-semibold text-muted-foreground">Popular:</span>
                {data.popular.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="rounded-sm border border-border bg-card px-2.5 py-1.5 text-sm font-semibold hover:border-primary hover:bg-white"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
              <div
                className="mt-4 grid w-full max-w-[470px] grid-cols-3 rounded-sm border border-border border-t-[3px] border-t-primary bg-card"
                aria-label="Live directory census"
              >
                {(
                  [
                    [data.census.markets, "markets"],
                    [data.census.vendors, "vendors"],
                    [data.census.menus, "menu items"],
                  ] as const
                ).map(([count, label], index) => (
                  <div key={label} className={cn("min-w-0 px-2 pt-2 pb-2 sm:px-3", index > 0 && "border-l border-border")}>
                    <b className="type-census block text-2xl leading-none sm:text-4xl">{tally(count)}</b>
                    <span className="mt-1 block text-sm font-semibold text-muted-foreground">{label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div
              className={cn(
                "grid gap-2",
                data.hero.plates.length || data.aisles.some((aisle) => aisle.imageUrl)
                  ? "grid-cols-[1.12fr_0.88fr]"
                  : "grid-cols-1",
              )}
            >
              <HeroPlateRotator
                zoom
                startDelay={2500}
                plates={data.aisles.flatMap((aisle) => {
                  if (!aisle.imageUrl) return [];
                  const name = `${aisle.label.charAt(0).toLowerCase()}${aisle.label.slice(1)}`;
                  return [
                    {
                      href: aisle.href,
                      imageUrl: aisle.imageUrl,
                      alt: aisle.alt,
                      price: null,
                      title: `Browse ${name}`,
                      caption: "Products and vendors",
                      saleOffer: null,
                    },
                  ];
                })}
              />
              <HeroPlateRotator plates={data.hero.plates} />
            </div>
          </div>
        </section>

        <section aria-labelledby="markets-title" className="px-4 pt-6">
          <div className="mx-auto w-full max-w-[1240px] rounded-sm border border-border border-t-[3px] border-t-primary bg-card px-3.5 pt-3.5 pb-3">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div>
                <h2 id="markets-title">
                  {tab === "open"
                    ? "Open now"
                    : tab === "later"
                      ? "Later today"
                      : tab === "near"
                        ? "Near me"
                        : "This weekend"}
                </h2>
              </div>
              <Link href="/markets" className="text-sm font-semibold whitespace-nowrap">
                All {tally(data.census.markets)} markets
              </Link>
            </div>
            <div role="group" aria-label="Filter markets" className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  ["open", "Open now", markets.counts.open],
                  ["later", "Later today", markets.counts.later],
                  ["weekend", "This weekend", markets.counts.weekend],
                ] as const
              ).map(([id, label, count]) => {
                const selected = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseTab(id)}
                    className={cn(
                      "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-sm border border-[#cfc6b6] bg-background px-3 text-sm font-semibold whitespace-nowrap",
                      selected && "border-board bg-board text-chalk",
                    )}
                  >
                    {label}
                    <span className={cn("type-census text-base", selected ? "text-[#f4a090]" : "text-muted-foreground")}>
                      {tally(count)}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={tab === "near"}
                onClick={() => chooseTab("near")}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-sm border border-[#cfc6b6] bg-background px-3 text-sm font-semibold whitespace-nowrap",
                  tab === "near" && "border-board bg-board text-chalk",
                )}
              >
                <PinMark size="chip" />
                Near me
              </button>
            </div>
            {tab === "near" && locating ? (
              <p className="mb-2 rounded-sm border border-dashed border-[#cfc6b6] bg-secondary px-2.5 py-2 text-sm text-muted-foreground">
                Finding markets near you. Showing this weekend&apos;s markets for now.
              </p>
            ) : null}
            {tab === "near" && nearNote && !origin ? (
              <p className="mb-2 rounded-sm border border-dashed border-[#cfc6b6] bg-secondary px-2.5 py-2 text-sm text-muted-foreground">
                Near me sorts markets by distance once you share your location. Showing this weekend&apos;s markets for now.
              </p>
            ) : null}
            {marketCards.length ? (
              <ul className="grid snap-x snap-mandatory grid-flow-col auto-cols-[minmax(232px,78%)] gap-2 overflow-x-auto pb-2.5 min-[760px]:grid-flow-row min-[760px]:auto-cols-auto min-[760px]:grid-cols-4 min-[760px]:overflow-visible min-[1100px]:grid-cols-5">
                {marketCards.map((card) => (
                  <li key={card.id} className="snap-start">
                    <Link
                      href={card.href}
                      className="grid h-full grid-cols-[62px_minmax(0,1fr)] items-center gap-2.5 rounded-sm border border-border bg-background p-2.5 text-foreground hover:border-primary hover:bg-white"
                    >
                      <span className="grid size-[62px] place-items-center rounded-sm border border-border bg-white p-1">
                        {card.logoUrl ? (
                          <img src={card.logoUrl} alt="" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <span className="font-heading text-lg">{card.name.slice(0, 1)}</span>
                        )}
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <b className="font-heading text-base leading-tight font-semibold tracking-[-0.025em]">
                          {card.name}
                        </b>
                        <span className="text-sm text-muted-foreground">{card.city}</span>
                        <span className={cn(chipClass(card.chipKind), "mt-0.5 self-start")}>
                          <ChipDot kind={card.chipKind} />
                          {card.chip}
                        </span>
                        <WhenLine when={card.when} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-3 text-muted-foreground">No markets in this list right now.</p>
            )}
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 pt-1">
              {tab === "weekend" ? (
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  <Link href="/markets/day/saturday" className="text-sm font-semibold">
                    Saturday markets
                  </Link>
                  <Link href="/markets/day/sunday" className="text-sm font-semibold">
                    Sunday markets
                  </Link>
                </div>
              ) : (
                <Link
                  href={tab === "near" ? "/markets" : "/markets/open-today"}
                  className="text-sm font-semibold"
                >
                  {tab === "near" ? "All markets" : "See every market open today"}
                </Link>
              )}
              <Link href="/events" className="text-sm font-semibold">
                Holiday events
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="products-title" className="mx-auto w-full max-w-[1240px] px-4 pt-7">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
              <h2 id="products-title">Find it at the stalls</h2>
            </div>
            <div
              className={cn("hidden gap-1.5", products.length > 0 && "min-[900px]:flex")}
              aria-label="Scroll products"
            >
              <button
                type="button"
                aria-label="Previous products"
                disabled={railAtStart}
                onClick={() => scrollRail(-1)}
                className="grid size-10 place-items-center rounded-sm border border-[#cfc6b6] bg-card hover:bg-secondary disabled:cursor-default disabled:opacity-35"
              >
                <CaretLeftMark size="row" />
              </button>
              <button
                type="button"
                aria-label="Next products"
                disabled={railAtEnd}
                onClick={() => scrollRail(1)}
                className="grid size-10 place-items-center rounded-sm border border-[#cfc6b6] bg-card hover:bg-secondary disabled:cursor-default disabled:opacity-35"
              >
                <CaretRightMark size="row" />
              </button>
            </div>
          </div>
          {products.length ? (
            <ul
              ref={railRef}
              aria-label="Products at local market stalls"
              className="grid snap-x snap-mandatory grid-flow-col auto-cols-[minmax(222px,68%)] gap-2.5 overflow-x-auto pb-3.5 min-[900px]:auto-cols-[calc((100%-40px)/5)]"
            >
              {products.map((product) => (
                <li
                  key={`${product.href}-${product.name}`}
                  className="flex snap-start flex-col rounded-sm border border-border bg-card"
                >
                  <Link
                    href={product.href}
                    aria-label={`${product.name} at ${product.vendorName}`}
                    className={cn(
                      "relative block aspect-[1/0.88] overflow-hidden bg-secondary",
                      product.contain && "bg-white",
                    )}
                  >
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      className={cn(
                        "size-full object-cover",
                        product.contain && "object-contain p-1.5",
                      )}
                    />
                    {product.price ? (
                      <span className="type-nums absolute top-2 left-2 rounded-sm border border-border bg-card px-2 py-0.5 text-base">
                        {product.price}
                      </span>
                    ) : null}
                  </Link>
                  <div className="flex flex-1 flex-col gap-1.5 p-3">
                    <h3 className="text-base leading-tight">
                      <Link href={product.href} className="text-foreground hover:underline">
                        {product.name}
                      </Link>
                    </h3>
                    <Link
                      href={product.vendorHref}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded-sm border border-border bg-white p-0.5">
                        {product.logoUrl ? (
                          <img src={product.logoUrl} alt="" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <span className="font-heading text-sm">{product.vendorName.slice(0, 1)}</span>
                        )}
                      </span>
                      {product.vendorName}
                    </Link>
                    {product.marketName && product.marketHref ? (
                      <p className="text-sm text-muted-foreground">
                        <Link href={product.marketHref} className="text-muted-foreground hover:underline">
                          {product.marketName}
                        </Link>
                        {product.stall ? ` · ${product.stall}` : null}
                      </p>
                    ) : null}
                    <p className="flex flex-col items-start gap-1 text-sm font-semibold">
                      <span className={chipClass(product.chipKind)}>
                        <ChipDot kind={product.chipKind} />
                        {product.chip}
                      </span>
                      <WhenLine when={product.when} />
                    </p>
                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-1.5">
                      <Link
                        href={product.href}
                        className="inline-flex min-h-10 flex-1 items-center justify-center rounded-sm bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#2f554a]"
                      >
                        See menu
                      </Link>
                      {product.saleOffer ? (
                        <SaleOfferLink
                          href={product.saleOffer.href}
                          label={product.saleOffer.label}
                        />
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Those menu items are not in the directory right now.</p>
          )}
          <div className="mt-1 flex justify-end">
            <Link href="/products" className="text-sm font-semibold">
              Browse all {tally(data.census.menus)} items
            </Link>
          </div>

        </section>

        <section id="pickup" aria-labelledby="pickup-title" className="mx-auto w-full max-w-[1240px] px-4">
          <div className="mt-6 grid gap-5 rounded-sm bg-board p-4 text-chalk min-[900px]:grid-cols-[1.15fr_0.85fr] min-[900px]:items-center min-[900px]:gap-9 min-[900px]:p-8">
            <div>
              <h2 id="pickup-title" className="mb-2 text-chalk">
                Buy for pickup or preorder
              </h2>
              <p className="max-w-[46ch]">
                Pay the vendor on {SITE_NAME}. Collect the order at the market.
              </p>
              <ol className="mt-3.5 grid gap-2">
                {(
                  [
                    ["Choose a product", "Add it from a vendor's menu."],
                    ["Pay the vendor", "Checkout here. The order stays on your account."],
                    ["Pick it up", "Collect it in the pickup window, or preorder and go once the vendor sets a time."],
                  ] as const
                ).map(([title, line], index) => (
                  <li key={title} className="grid grid-cols-[30px_minmax(0,1fr)] items-start gap-2.5">
                    <span className="type-census grid size-[30px] place-items-center rounded-sm border border-chalk/50 text-lg text-[#f4a090]">
                      {index + 1}
                    </span>
                    <span>
                      <b className="block font-heading tracking-[-0.02em]">{title}</b>
                      <span className="text-sm text-chalk/85">{line}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <SignedInSlot
              signedIn={signedIn}
              guest={<HomeSignupCard signedIn={false} />}
              member={<HomeSignupCard signedIn />}
            />
          </div>
        </section>

        <section aria-labelledby="aisles-title" className="mx-auto w-full max-w-[1240px] px-4 pt-7">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
              <h2 id="aisles-title">Shop by category</h2>
              <p className="mt-1 text-muted-foreground">Start with what is for dinner.</p>
            </div>
            <Link href="/products" className="text-sm font-semibold whitespace-nowrap">
              All categories
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-2 min-[760px]:grid-cols-4 min-[760px]:gap-2.5">
            {data.aisles.map((aisle) => (
              <li key={aisle.slug}>
                <Link
                  href={aisle.href}
                  className="relative isolate block aspect-[1.4] overflow-hidden rounded-sm bg-secondary text-white min-[760px]:aspect-[1.55]"
                >
                  {aisle.imageUrl ? (
                    <img src={aisle.imageUrl} alt={aisle.alt} className="absolute inset-0 -z-20 size-full object-cover" />
                  ) : null}
                  <span className="absolute inset-x-0 bottom-0 -z-10 h-[60%] bg-gradient-to-t from-[rgba(18,22,16,0.85)] to-transparent" />
                  <span className="absolute inset-x-2.5 bottom-2 font-heading text-base font-semibold tracking-[-0.025em] min-[760px]:text-xl">
                    {aisle.label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="vendors-title" className="mx-auto w-full max-w-[1240px] px-4 pt-7">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
              <h2 id="vendors-title">Featured market vendors</h2>
              <p className="mt-1 max-w-[60ch] text-muted-foreground">
                Meet the stalls and see a couple of menu highlights.
              </p>
            </div>
            <Link href="/markets" className="text-sm font-semibold whitespace-nowrap">
              Browse all markets and vendors
            </Link>
          </div>
          {vendors.length ? (
            <ul className="grid snap-x snap-mandatory grid-flow-col auto-cols-[minmax(272px,86%)] gap-2.5 overflow-x-auto pb-3 min-[900px]:grid-flow-row min-[900px]:auto-cols-auto min-[900px]:grid-cols-3 min-[900px]:overflow-visible">
              {vendors.map((vendor) => (
                <li
                  key={vendor.href}
                  className="flex snap-start flex-col gap-2.5 rounded-sm border border-border border-t-[3px] border-t-primary bg-card p-3"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-[52px] shrink-0 place-items-center rounded-sm border border-border bg-white p-1">
                      {vendor.logoUrl ? (
                        <img src={vendor.logoUrl} alt="" className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="font-heading text-lg">{vendor.name.slice(0, 1)}</span>
                      )}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-lg leading-tight">
                        <Link href={vendor.href} className="text-foreground hover:underline">
                          {vendor.name}
                        </Link>
                      </h3>
                      {vendor.rating || vendor.reviewCount ? (
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          {vendor.rating ? (
                            <>
                              <b className="font-heading text-base text-stamp">{vendor.rating}</b>
                              {" / 5 "}
                            </>
                          ) : null}
                          <span>
                            {vendor.rating ? "· " : null}
                            {tally(vendor.reviewCount)} {vendor.reviewCount === 1 ? "review" : "reviews"}
                          </span>
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {vendor.where ? <p className="text-sm text-muted-foreground">{vendor.where}</p> : null}
                  {vendor.photos.length ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {vendor.photos.map((photo) => (
                        <div key={photo.imageUrl}>
                          <Link href={vendor.menuHref} className="block text-foreground">
                            <span
                              className={cn(
                                "relative block aspect-square overflow-hidden rounded-sm bg-secondary",
                                photo.contain && "bg-white",
                              )}
                            >
                              <img
                                src={photo.imageUrl}
                                alt=""
                                className={cn(
                                  "absolute inset-0 size-full object-cover",
                                  photo.contain && "object-contain p-1",
                                )}
                              />
                            </span>
                            <span className="mt-1.5 block text-sm leading-tight">
                              <b className="block break-words font-semibold">{photo.name}</b>
                              {photo.price ? (
                                <span className="type-nums mt-0.5 block text-sm">{photo.price}</span>
                              ) : null}
                            </span>
                          </Link>
                          {photo.saleOffer ? (
                            <div className="mt-1.5">
                              <SaleOfferLink
                                href={photo.saleOffer.href}
                                label={photo.saleOffer.label}
                              />
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <Link href={vendor.menuHref} className="mt-auto text-sm font-semibold">
                    See all {tally(vendor.menuCount)} {vendor.menuCount === 1 ? "menu item" : "menu items"}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Those vendors are not in the directory right now.</p>
          )}
        </section>

        <section aria-labelledby="areas-title" className="mx-auto w-full max-w-[1240px] px-4 pt-7">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
              <h2 id="areas-title">Markets across Ontario</h2>
              <p className="mt-1 text-muted-foreground">Dense in Toronto and the GTA, with more around the province.</p>
            </div>
            <Link href="/markets" className="text-sm font-semibold whitespace-nowrap">
              All areas
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-2 min-[760px]:grid-cols-3 min-[1100px]:grid-cols-6">
            {data.cities.map((city) => (
              <li key={city.name}>
                <Link
                  href={city.href}
                  className="flex items-center gap-3 rounded-sm border border-border bg-card px-3.5 py-3 text-foreground hover:border-primary hover:bg-white min-[1100px]:flex-col min-[1100px]:items-start min-[1100px]:gap-1"
                >
                  <span className="type-census text-[2.3rem] leading-none whitespace-nowrap text-primary">
                    {tally(city.count)}
                  </span>
                  <span className="flex flex-col text-sm leading-tight text-muted-foreground">
                    <b className="font-heading text-base font-semibold tracking-[-0.025em] text-foreground">
                      {city.name}
                    </b>
                    markets
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="claim-title" className="mx-auto grid w-full max-w-[1240px] gap-3 px-4 pt-7 min-[900px]:grid-cols-[1.2fr_0.8fr] min-[900px]:gap-4">
          <div className="flex flex-col gap-2.5 rounded-sm border border-dashed border-[#cfc6b6] bg-card p-4 min-[900px]:p-6">
            <p className="text-sm font-medium text-stamp">For vendors and market managers</p>
            <h2 id="claim-title">Run a stall or a market? Claim your listing.</h2>
            <p className="max-w-[48ch] text-[#38342f]">
              Your listing is already here. Claim it to keep your hours, menu and vendor lineup current, and be ready for Pickup.
            </p>
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              <Link
                href="/vendor"
                className="inline-flex min-h-10 items-center justify-center rounded-sm bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#2f554a]"
              >
                Claim a vendor listing
              </Link>
              <Link
                href="/market"
                className="inline-flex min-h-10 items-center justify-center rounded-sm border border-[#cfc6b6] px-3.5 text-sm font-semibold hover:bg-secondary"
              >
                Claim a market listing
              </Link>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 rounded-sm border border-dashed border-[#cfc6b6] bg-card p-4 min-[900px]:p-6">
            <p className="text-sm font-medium text-stamp">For shoppers</p>
            <SignedInSlot
              signedIn={signedIn}
              guest={
                <>
                  <h2>Create an account.</h2>
                  <p className="max-w-[48ch] text-[#38342f]">Save markets and come back to them on any browser.</p>
                </>
              }
              member={
                <>
                  <h2>You&apos;re signed in.</h2>
                  <p className="max-w-[48ch] text-[#38342f]">Save markets and come back to them on any browser.</p>
                </>
              }
            />
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              <SignedInSlot
                signedIn={signedIn}
                guest={
                  <a
                    href="#pickup"
                    className="inline-flex min-h-10 items-center justify-center rounded-sm bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#2f554a]"
                  >
                    Create an account
                  </a>
                }
                member={
                  <Link
                    href="/saved"
                    className="inline-flex min-h-10 items-center justify-center rounded-sm bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#2f554a]"
                  >
                    See what you saved
                  </Link>
                }
              />
            </div>
          </div>
        </section>
      </div>

      {mockChrome ? (
      <footer className="mt-8 border-t border-border bg-secondary/55 py-6">
        <div className="mx-auto grid w-full max-w-[1240px] gap-3 px-4 min-[900px]:grid-cols-[1.4fr_1fr] min-[900px]:items-start">
          <div>
            <img src={SITE_WORDMARK_GREEN_UI} alt={SITE_NAME} width={148} height={22} className="h-[22px] w-auto" />
            <p className="mt-2 max-w-[56ch] text-sm text-muted-foreground">
              {SITE_NAME} is a free guide to Ontario&apos;s farmers&apos; markets and holiday markets. {censusLine}.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1 min-[900px]:justify-end">
            {FOOTER.map((item) => (
              <Link key={item.href} href={item.href} className="text-sm font-semibold text-board">
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
      ) : null}
    </div>
  );
}

function SignedInSlot({
  signedIn,
  guest,
  member,
}: {
  signedIn?: boolean;
  guest: ReactNode;
  member: ReactNode;
}) {
  if (signedIn === true) return member;
  if (signedIn === false) return guest;
  return (
    <>
      <div className="mr-home-guest">{guest}</div>
      <div className="mr-home-member">{member}</div>
    </>
  );
}
