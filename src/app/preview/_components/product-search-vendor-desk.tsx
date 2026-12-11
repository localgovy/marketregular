import Link from "next/link";
import { ProductSearchPanel } from "@/components/product-search-panel";
import { ListingAudiencePanel } from "@/components/listing-audience-panel";
import { StallEmblem } from "@/components/stall-emblem";
import {
  AccountMark,
  BasketMark,
  BookmarkMark,
  ChalkTallyMark,
  CrateMark,
  KeyMark,
  SignMark,
  StallMark,
  WeekMark,
  type MarkProps,
} from "@/components/marks";
import { buttonVariants } from "@/components/ui/button";
import { productSearchPreviewHref } from "@/app/preview/_components/product-search-preview-bar";
import { previewAudienceFor, searchReportFor, type ProductSearchPreviewState } from "@/app/preview/_lib/product-search-preview";
import { WEEKDAYS } from "@/lib/constants";
import { listingAudienceChannels, type ListingAudienceReport } from "@/lib/listing-audience";
import { formatHours } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { ComponentType } from "react";

const actionButton = "h-11 px-4";

const NAV: { label: string; icon: ComponentType<MarkProps>; view?: "today" | "analytics" }[] = [
  { label: "Today", icon: StallMark, view: "today" },
  { label: "Analytics", icon: ChalkTallyMark, view: "analytics" },
  { label: "Orders", icon: BasketMark },
  { label: "Menu", icon: CrateMark },
  { label: "Markets", icon: WeekMark },
  { label: "Opportunities", icon: SignMark },
  { label: "Inbox", icon: BookmarkMark },
  { label: "About", icon: AccountMark },
  { label: "Payments", icon: KeyMark },
];

function vendorAudience(state: ProductSearchPreviewState): ListingAudienceReport {
  const report = previewAudienceFor(state);
  return {
    ...report,
    metrics: report.metrics.map((row) =>
      row.metric === "apply" ? { ...row, last7: 0, prev7: 0, last30: 0 } : row,
    ),
  };
}

const channels = listingAudienceChannels({
  phone: "416-555-0148",
  email: "hello@carouselbakery.example",
  website: "https://carouselbakery.example",
  instagram: "carouselbakery",
  directions: true,
  apply: false,
});

export function ProductSearchVendorDesk({
  state,
  view,
}: {
  state: ProductSearchPreviewState;
  view: "today" | "analytics";
}) {
  const published = state !== "draft";
  return (
    <div className="mx-auto mt-4 w-full max-w-6xl md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start">
      <aside className="border-b border-border md:sticky md:top-[var(--header-offset)] md:max-h-[calc(100vh-var(--header-offset))] md:self-start md:overflow-y-auto md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-4 py-4 md:pt-6">
          <StallEmblem name="Carousel Bakery" src={null} kind="vendor" size="md" />
          <div className="min-w-0">
            <p className="text-base font-medium break-words">Carousel Bakery</p>
            <p className="text-sm text-muted-foreground">Your page</p>
          </div>
        </div>
        <nav aria-label="Vendor workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
          {NAV.map((item) => {
            const Icon = item.icon;
            const current = item.view === view;
            const className = cn(
              "flex min-h-11 shrink-0 items-center gap-2 px-3 text-base font-medium md:w-full",
              current
                ? "bg-secondary shadow-[inset_0_-3px_0_0_var(--primary)] md:shadow-[inset_3px_0_0_0_var(--primary)]"
                : item.view
                  ? "hover:bg-secondary"
                  : "text-foreground",
            );
            const body = (
              <>
                <Icon size="row" className="shrink-0 text-primary" />
                {item.label}
              </>
            );
            if (!item.view) {
              return (
                <span key={item.label} className={className}>
                  {body}
                </span>
              );
            }
            return (
              <Link
                key={item.label}
                href={productSearchPreviewHref("vendor", state, item.view === "analytics" ? "analytics" : undefined)}
                aria-current={current ? "page" : undefined}
                className={cn(className, "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary")}
              >
                {body}
              </Link>
            );
          })}
        </nav>
      </aside>
      <main className="min-w-0 px-4 py-6 sm:px-6">
        {view === "analytics" ? (
          <>
            <header className="mb-6 border-b border-border pb-4">
              <h1>Analytics</h1>
              <p className="type-lede mt-2 text-muted-foreground">
                Product searches where something on your menu was on the first page.
              </p>
            </header>
            <ProductSearchPanel
              report={searchReportFor(state, "vendor")}
              kind="vendor"
              published={published}
            />
          </>
        ) : (
        <>
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            <h1>Today</h1>
            <p className="type-lede mt-2 text-muted-foreground">Orders that need you, and the market you’re at.</p>
          </div>
          <Link
            href="/vendors/carousel-bakery"
            className={cn("inline-flex items-center border border-border bg-background hover:bg-muted", actionButton)}
          >
            Preview storefront
          </Link>
        </header>
        <div className="grid gap-4">
          <ListingAudiencePanel report={vendorAudience(state)} published={published} channels={channels} />
          <section className="bg-primary px-5 py-5 text-primary-foreground">
            <h2>St. Lawrence Market</h2>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
              <span>{WEEKDAYS[6]}</span>
              <span className="type-nums whitespace-nowrap">{formatHours("07:00", "17:00")}</span>
            </div>
            <p className="mt-3 text-base">South Market · 14</p>
            <span className={cn(buttonVariants({ variant: "outline" }), actionButton, "mt-4 text-foreground")}>
              Your markets
            </span>
          </section>
        </div>
        </>
        )}
      </main>
    </div>
  );
}
