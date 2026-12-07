"use client";

import Link from "next/link";
import { BasketMark } from "@/components/marks";
import { cn } from "@/lib/utils";

/** The shopper control for a sellable menu line. Never nest this inside another link. */
export function SaleOfferLink({
  href,
  label,
  className,
  onClick,
}: {
  href: string;
  label: "Add to cart" | "Reserve";
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      onClick={onClick}
      className={cn(
        "stall-chip-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap bg-primary px-3 py-1 text-sm font-medium text-primary-foreground hover:bg-primary/90",
        className,
      )}
    >
      {label === "Add to cart" ? <BasketMark size="chip" /> : null}
      <span>{label}</span>
    </Link>
  );
}
