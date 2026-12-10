import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MarketProfileMock, type MarketProfileFloorSwitch } from "@/components/market-profile";
import {
  DEFAULT_MARKET_PROFILE_SLUG,
  MARKET_PROFILE_SAMPLES,
  loadMarketProfilePreview,
  type MarketProfilePreview,
} from "@/lib/market-profile";
import { seasonAliasTarget } from "@/lib/listing-siblings";

const SOUTH_SLUG = "st-lawrence-market";
const SATURDAY_SLUG = "st-lawrence-farmers-market";

type ProfileView = {
  data: MarketProfilePreview;
  floorSwitch?: MarketProfileFloorSwitch;
};

function floorHref(view: "saturday" | null) {
  const base = `/preview/market-profile?market=${SOUTH_SLUG}`;
  return view ? `${base}&view=${view}` : base;
}

/** South Market and Saturday farmers, on one preview. Null when South is missing. */
async function stLawrenceFloors(view: string | undefined): Promise<ProfileView | null> {
  const [south, saturday] = await Promise.all([
    loadMarketProfilePreview(SOUTH_SLUG),
    loadMarketProfilePreview(SATURDAY_SLUG),
  ]);
  if (!south) return null;
  if (!saturday) return { data: south };
  const data = view === "saturday" ? saturday : south;
  return {
    data,
    floorSwitch: {
      activeSlug: data.market.slug,
      floors: [
        {
          slug: south.market.slug,
          label: "South Market",
          vendorCount: south.vendorCount,
          href: floorHref(null),
        },
        {
          slug: saturday.market.slug,
          label: "Saturday farmers",
          vendorCount: saturday.vendorCount,
          href: floorHref("saturday"),
        },
      ],
    },
  };
}

async function profileView(
  market: string | undefined,
  view: string | undefined,
): Promise<ProfileView | null> {
  const requested = market?.trim() || DEFAULT_MARKET_PROFILE_SLUG;
  const slug = seasonAliasTarget(requested) ?? requested;
  if (slug === SOUTH_SLUG) return stLawrenceFloors(view);
  const data = await loadMarketProfilePreview(slug);
  return data ? { data } : null;
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; view?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const view = await profileView(params.market, params.view);
  return {
    title: view ? view.data.market.name : "Market profile",
    robots: { index: false, follow: false },
  };
}

function PreviewBar({ sampleSlug, liveSlug }: { sampleSlug: string; liveSlug: string }) {
  const known = MARKET_PROFILE_SAMPLES.some((sample) => sample.slug === sampleSlug);
  return (
    <div className="border-b-2 border-board bg-board text-chalk">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">Market profile mockup</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {known ? null : <span>{sampleSlug}</span>}
          {MARKET_PROFILE_SAMPLES.map((sample) => (
            <Link
              key={sample.slug}
              href={`/preview/market-profile?market=${sample.slug}`}
              aria-current={sample.slug === sampleSlug ? "page" : undefined}
              className={
                sample.slug === sampleSlug
                  ? "underline underline-offset-4"
                  : "text-chalk/80 hover:text-chalk hover:underline"
              }
            >
              {sample.label}
            </Link>
          ))}
          <Link href={`/markets/${liveSlug}`} className="text-chalk/80 hover:text-chalk hover:underline">
            Live page
          </Link>
        </div>
      </div>
    </div>
  );
}

export default async function MarketProfilePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; view?: string }>;
}) {
  const params = await searchParams;
  const requested = params.market?.trim() || DEFAULT_MARKET_PROFILE_SLUG;
  const alias = seasonAliasTarget(requested);
  if (alias) redirect(`/preview/market-profile?market=${alias}`);

  const view = await profileView(requested, params.view);
  if (!view) notFound();

  return (
    <>
      <PreviewBar sampleSlug={requested} liveSlug={view.data.market.slug} />
      <MarketProfileMock
        key={view.data.market.slug}
        data={view.data}
        floorSwitch={view.floorSwitch}
      />
    </>
  );
}
