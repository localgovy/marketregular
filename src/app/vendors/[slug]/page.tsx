import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound, permanentRedirect } from "next/navigation";
import { JsonLd } from "@/components/json-ld";
import { VendorAtlas } from "@/components/vendor-atlas";
import { isProductionBuild, listingBuildSlugs } from "@/lib/data/build-snapshot";
import { getListingContact, getVendorBySlug, listVendors } from "@/lib/data/catalog";
import { listingIsClaimed } from "@/lib/listing-claimed";
import { retiredVendorTarget } from "@/lib/data/retired-listings";
import { serverNowMs } from "@/lib/clock";
import { vendorPageDescription, vendorPageTitle } from "@/lib/listing-copy";
import { vendorHasSubstance } from "@/lib/listing-substance";
import { sessionOnWeekday } from "@/lib/schedule";
import { rankVendorMarkets } from "@/lib/vendor-markets";
import { bakeVendorAtlasSlices, buildVendorAtlasData } from "@/lib/vendor-atlas-data";
import { breadcrumbJsonLd, MARKETS_CRUMB, pageMeta, vendorJsonLd } from "@/lib/seo";

// Hours and badges run on the browser clock, and edits made in the site revalidate
// this path. The day bounds rows changed directly in the database.
export const revalidate = 86400;
export const maxDuration = 60;
// A dynamic segment stays uncached until this is set.
export const dynamic = "force-static";
// A stall published after the last build still renders. A missing slug waits
// for the request and is not stored, so a typo is not cached for the day.
export const dynamicParams = true;

async function loadPublishedVendor(slug: string) {
  const [vendor, contact] = await Promise.all([
    getVendorBySlug(slug),
    getListingContact("vendor", slug),
  ]);
  // notFound() and permanentRedirect() return never in this function. Awaiting a
  // separate Promise<never> does not narrow vendor, and the production build fails.
  if (!vendor) {
    const retired = await retiredVendorTarget(slug);
    if (retired) permanentRedirect(retired);
    await connection();
    notFound();
  }
  return { vendor, contact };
}

export async function generateStaticParams() {
  if (isProductionBuild()) {
    const slugs = await listingBuildSlugs("vendor");
    await bakeVendorAtlasSlices();
    return slugs.map((slug) => ({ slug }));
  }
  const vendors = await listVendors();
  return vendors.map((vendor) => ({ slug: vendor.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { vendor, contact } = await loadPublishedVendor(slug);
  const now = new Date();
  const marketNames = vendor.markets.map((market) => market.name);
  return pageMeta({
    title: vendorPageTitle(vendor.name, marketNames),
    description: vendorPageDescription({
      slug: vendor.slug,
      name: vendor.name,
      about: vendor.about,
      marketNames,
      days: vendor.markets.flatMap((market) =>
        market.days.filter((day) =>
          sessionOnWeekday(market.schedules, day, market.province, now),
        ),
      ),
      tags: vendor.tags,
    }),
    path: `/vendors/${vendor.slug}`,
    // Name-and-markets pages stay out of the index but keep passing equity to the halls.
    index: vendorHasSubstance(vendor, contact),
    follow: true,
  });
}

export default async function VendorPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { vendor, contact } = await loadPublishedVendor(slug);
  const taken = await listingIsClaimed("vendor", vendor.id);

  const nowMs = serverNowMs();
  const now = new Date(nowMs);
  const ranked = rankVendorMarkets(vendor.markets, now);
  const homeMarket = ranked[0];

  const atlasData = await buildVendorAtlasData({
    vendor,
    contact,
    claimed: taken,
    nowMs,
  });

  return (
    <>
      <JsonLd data={vendorJsonLd(vendor, contact)} />
      <JsonLd
        data={breadcrumbJsonLd([
          MARKETS_CRUMB,
          ...(homeMarket
            ? [{ name: homeMarket.name, path: `/markets/${homeMarket.slug}` }]
            : []),
          { name: vendor.name, path: `/vendors/${vendor.slug}` },
        ])}
      />
      <VendorAtlas key={vendor.slug} data={atlasData} audience />
    </>
  );
}
