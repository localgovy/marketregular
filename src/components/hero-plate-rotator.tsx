"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { SaleOfferLink } from "@/components/sale-offer-link";
import type { SaleOffer } from "@/lib/selling";
import { cn } from "@/lib/utils";

export type HeroPlate = {
  href: string;
  imageUrl: string | null;
  alt: string;
  price: string | null;
  title: string;
  caption: string;
  saleOffer: SaleOffer | null;
};

function PlateAnchor({
  href,
  label,
  className,
  onAnchorClick,
}: {
  href: string;
  label: string;
  className: string;
  onAnchorClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  if (href.startsWith("#")) {
    return <a href={href} aria-label={label} className={className} onClick={onAnchorClick} />;
  }
  return <Link href={href} aria-label={label} className={className} />;
}

export function HeroPlateRotator({
  plates,
  startDelay = 5000,
  zoom = false,
  advance = true,
  className,
  onAnchorClick,
}: {
  plates: HeroPlate[];
  startDelay?: number;
  zoom?: boolean;
  /** Homepage plates rotate. A vendor profile loads the next photo only when chosen. */
  advance?: boolean;
  className?: string;
  onAnchorClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const paused = hovered || focused;
  useEffect(() => {
    if (!advance) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    let start = 0;
    const stop = () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
    const arm = () => {
      stop();
      if (query.matches || paused || plates.length < 2) return;
      start = window.setTimeout(() => {
        setIndex((current) => (current + 1) % plates.length);
        timer = window.setInterval(() => {
          setIndex((current) => (current + 1) % plates.length);
        }, 5000);
      }, startDelay);
    };
    const onChange = () => {
      if (query.matches) setIndex(0);
      arm();
    };
    arm();
    query.addEventListener("change", onChange);
    return () => {
      stop();
      query.removeEventListener("change", onChange);
    };
  }, [advance, paused, plates.length, startDelay]);
  const safeIndex = plates.length > 0 ? index % plates.length : 0;
  const plate = plates[safeIndex];
  if (!plate) return null;
  const imageUrl = plate.imageUrl && !failedUrls.has(plate.imageUrl) ? plate.imageUrl : null;
  const showPrice = plates.some((item) => item.price);
  return (
    <div
      className={cn(
        "group relative isolate flex min-h-[230px] flex-col justify-end overflow-hidden rounded-sm bg-secondary text-white",
        className,
      )}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocused(false);
      }}
    >
      {imageUrl ? (
        <img
          key={imageUrl}
          src={imageUrl}
          alt=""
          className={cn(
            "absolute inset-0 -z-20 size-full object-cover",
            zoom && "transition-transform duration-500 group-hover:scale-[1.03]",
          )}
          onError={() =>
            setFailedUrls((current) => {
              if (current.has(imageUrl)) return current;
              const next = new Set(current);
              next.add(imageUrl);
              return next;
            })
          }
        />
      ) : null}
      <span className="absolute inset-x-0 bottom-0 -z-10 h-[62%] bg-gradient-to-t from-[rgba(18,22,16,0.88)] to-transparent" />
      <PlateAnchor
        href={plate.href}
        label={plate.title}
        className="absolute inset-0 z-0"
        onAnchorClick={onAnchorClick}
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
            const selected = itemIndex === safeIndex;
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
