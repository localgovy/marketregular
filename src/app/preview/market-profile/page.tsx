import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MarketProfileMock } from "@/components/market-profile";
import {
  DEFAULT_MARKET_PROFILE_SLUG,
  MARKET_PROFILE_SAMPLES,
  loadMarketProfilePreview,
} from "@/lib/market-profile";
import { seasonAliasTarget } from "@/lib/listing-siblings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ market?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const slug = params.market?.trim() || DEFAULT_MARKET_PROFILE_SLUG;
  const data = await loadMarketProfilePreview(seasonAliasTarget(slug) ?? slug);
  return {
    title: data ? data.market.name : "Market profile",
    robots: { index: false, follow: false },
  };
}

function PreviewBar({ slug }: { slug: string }) {
  const known = MARKET_PROFILE_SAMPLES.some((sample) => sample.slug === slug);
  return (
    <div className="border-b-2 border-board bg-board text-chalk">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">Market profile mockup</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {known ? null : <span>{slug}</span>}
          {MARKET_PROFILE_SAMPLES.map((sample) => (
            <Link
              key={sample.slug}
              href={`/preview/market-profile?market=${sample.slug}`}
              aria-current={sample.slug === slug ? "page" : undefined}
              className={
                sample.slug === slug
                  ? "underline underline-offset-4"
                  : "text-chalk/80 hover:text-chalk hover:underline"
              }
            >
              {sample.label}
            </Link>
          ))}
          <Link href={`/markets/${slug}`} className="text-chalk/80 hover:text-chalk hover:underline">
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
  searchParams: Promise<{ market?: string }>;
}) {
  const params = await searchParams;
  const requested = params.market?.trim() || DEFAULT_MARKET_PROFILE_SLUG;
  const alias = seasonAliasTarget(requested);
  if (alias) redirect(`/preview/market-profile?market=${alias}`);

  const data = await loadMarketProfilePreview(requested);
  if (!data) notFound();

  return (
    <>
      <PreviewBar slug={data.market.slug} />
      <MarketProfileMock key={data.market.slug} data={data} />
    </>
  );
}
