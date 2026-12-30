import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound, permanentRedirect } from "next/navigation";
import { MarketProfileMock } from "@/components/market-profile";
import { loadMarketFloorSwitch } from "@/lib/market-floors";
import { loadMarketProfilePreview } from "@/lib/market-profile";
import { JsonLd } from "@/components/json-ld";
import { isProductionBuild, listingBuildSlugs } from "@/lib/data/build-snapshot";
import { getMarketBySlug, listMarkets } from "@/lib/data/catalog";
import { retiredMarketTarget } from "@/lib/data/retired-listings";
import { listingQualifier, seasonAliasTarget } from "@/lib/listing-siblings";
import { marketPageDescription, marketPageTitle } from "@/lib/listing-copy";
import { breadcrumbJsonLd, marketJsonLd, MARKETS_CRUMB, pageMeta } from "@/lib/seo";
import { torontoDate } from "@/lib/selling";

// Open state and today's roster run on the browser clock, and edits made in the
// site revalidate this path. The day bounds rows changed directly in the database.
export const revalidate = 86400;
export const maxDuration = 60;
// A dynamic segment stays uncached until this is set.
export const dynamic = "force-static";
// Unknown slugs 404 in the layout. On-demand rendering of a missing hall cached
// the directory skeleton with a 404 digest, and the client kept filling that hole.
export const dynamicParams = false;

export async function generateStaticParams() {
  if (isProductionBuild()) {
    const slugs = await listingBuildSlugs("market");
    return slugs.map((slug) => ({ slug }));
  }
  const markets = await listMarkets();
  return markets.map((market) => ({ slug: market.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const alias = seasonAliasTarget(slug);
  if (alias) permanentRedirect(`/markets/${alias}`);
  const market = await getMarketBySlug(slug);
  if (!market) {
    const retired = await retiredMarketTarget(slug);
    if (retired) permanentRedirect(retired);
    await connection();
    notFound();
  }
  return pageMeta({
    title: marketPageTitle(market.name, market.city, listingQualifier(market.slug)),
    description: marketPageDescription({
      name: market.name,
      about: market.about,
      city: market.city,
      province: market.province,
      schedules: market.schedules,
      address: market.address,
      tags: market.tags,
      stallCount: market.vendors.length,
    }),
    path: `/markets/${market.slug}`,
  });
}

export default async function MarketPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const alias = seasonAliasTarget(slug);
  if (alias) permanentRedirect(`/markets/${alias}`);
  const market = await getMarketBySlug(slug);
  if (!market) {
    const retired = await retiredMarketTarget(slug);
    if (retired) permanentRedirect(retired);
    await connection();
    notFound();
  }

  const data = await loadMarketProfilePreview(market.slug);
  if (!data) notFound();
  const floorSwitch = await loadMarketFloorSwitch(
    market.slug,
    (floorSlug) => `/markets/${floorSlug}`,
  );

  const openSchedules = data.showSeasons
    ? data.seasonPlaces.flatMap((place) => place.schedules)
    : market.schedules;

  return (
    <>
      <JsonLd data={marketJsonLd({ ...market, schedules: openSchedules }, new Date(data.nowMs), data.contact, data.overrides.filter((row) => row.date >= torontoDate(new Date(data.nowMs))))} />
      <JsonLd
        data={breadcrumbJsonLd([
          MARKETS_CRUMB,
          { name: market.name, path: `/markets/${market.slug}` },
        ])}
      />
      <MarketProfileMock key={market.slug} data={data} floorSwitch={floorSwitch} audience />
    </>
  );
}
