import { AccountHome } from "@/components/account-home";
import { loadBuyerOrders } from "@/app/actions/selling";
import { loadMarketPortal } from "@/app/actions/market-portal";
import { loadVendorPortal } from "@/app/actions/vendor-portal";
import {
  getCurrentProfileState,
  listMarkets,
  listSchedules,
  listStalls,
  listVendors,
} from "@/lib/data/catalog";
import { loadAccount } from "@/lib/data/account";
import { loadSaveAliases } from "@/lib/data/save-aliases";
import { currentSaveSlugs } from "@/lib/save-aliases";
import { listBlogPosts } from "@/lib/blog";
import { toGeoMarket } from "@/lib/geo";
import { nextOpenLabel } from "@/lib/schedule";
import { upcomingByDay } from "@/lib/upcoming";
import { savedVendorsSellingToday, savedVendorsThisWeek } from "@/lib/vendor-week";
import { copyText, siteCopy } from "@/content/site-copy";
import { onboardingHref, skipsShopperOnboarding } from "@/lib/onboarding";
import { hasPasswordIdentity, recentlySignedIn } from "@/lib/password-gate";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { pageMeta } from "@/lib/seo";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import type { MarketSchedule } from "@/types/database";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/account"].title,
  path: "/account",
  description: copyText(siteCopy["/account"].description),
  index: false,
});

export default async function AccountPage() {
  const [profileState, session] = await Promise.all([getCurrentProfileState(), createAuthedServerClient()]);
  if (profileState.error) redirect("/account/retry");
  const profile = profileState.profile;
  if (!profile) redirect("/login?next=/account");
  const skip = session.supabase ? await skipsShopperOnboarding(session.supabase, profile) : false;
  if (!skip) redirect(onboardingHref("/account"));

  const [account, markets, vendors, stalls, schedules, orders, portal, marketPortal, aliases] = await Promise.all([
    loadAccount(profile.id),
    listMarkets(),
    listVendors(),
    listStalls(),
    listSchedules(),
    loadBuyerOrders(profile.id),
    loadVendorPortal(),
    loadMarketPortal(),
    loadSaveAliases(),
  ]);

  const scheduleMap = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = scheduleMap.get(row.market_id) ?? [];
    list.push(row);
    scheduleMap.set(row.market_id, list);
  }

  const nextHours: Record<string, string> = {};
  for (const market of markets) {
    const hours = nextOpenLabel(scheduleMap.get(market.id) ?? [], market.province);
    if (hours) nextHours[market.slug] = hours;
  }

  const saves = account.saves;
  const savedMarketSlugs = currentSaveSlugs(aliases, "market", saves.markets);
  const savedVendorSlugs = currentSaveSlugs(aliases, "vendor", saves.vendors);

  const stallWeek = savedVendorsThisWeek(
    savedVendorSlugs,
    stalls,
    markets,
    vendors,
    scheduleMap,
  );
  const sellingToday = savedVendorsSellingToday(
    savedVendorSlugs,
    stalls,
    markets,
    vendors,
    scheduleMap,
  );

  const weekSlugs = new Set(savedMarketSlugs);
  for (const pick of stallWeek) {
    for (const place of pick.where) weekSlugs.add(place.marketSlug);
  }
  const weekMarkets = markets.filter((market) => weekSlugs.has(market.slug));
  const week = upcomingByDay(weekMarkets, scheduleMap);

  const vendorWhen: Record<string, string> = {};
  for (const pick of stallWeek) {
    const first = pick.where[0];
    if (first) vendorWhen[pick.vendorSlug] = `${first.when} · ${first.marketName}`;
  }

  const marketById = new Map(markets.map((market) => [market.id, market]));
  const posts = account.posts.map((post) => {
    const market = marketById.get(post.market_id);
    return {
      ...post,
      markets: market ? { name: market.name, slug: market.slug } : null,
    };
  });
  const savedMarket = markets.find((market) => savedMarketSlugs.includes(market.slug));

  return (
    <AccountHome
      profile={profile}
      email={account.email}
      hasPassword={session.user ? hasPasswordIdentity(session.user) : true}
      recentSignIn={session.user ? recentlySignedIn(session.user) : false}
      markets={markets}
      vendors={vendors}
      nextHours={nextHours}
      vendorWhen={vendorWhen}
      week={week}
      sellingToday={sellingToday}
      stallWeek={stallWeek}
      geoMarkets={markets.map(toGeoMarket)}
      stalls={stalls}
      initialMarketId={savedMarket?.id}
      posts={posts}
      notes={listBlogPosts().map(({ slug, title, date, kicker }) => ({
        slug,
        title,
        date,
        kicker,
      }))}
      applications={account.applications}
      saves={saves}
      aliases={aliases}
      reviewCount={account.reviewCount}
      visitPlanEmailedAt={account.visitPlanEmailedAt}
      orders={orders}
      ownedStalls={
        portal.signedIn && !portal.error
          ? portal.listings.map((listing) => ({
              id: listing.id,
              name: listing.name,
              slug: listing.slug,
            }))
          : []
      }
      ownedMarkets={
        marketPortal.signedIn && !marketPortal.error
          ? marketPortal.listings.map((listing) => ({
              id: listing.id,
              name: listing.name,
            }))
          : []
      }
      portalUnavailable={
        [
          portal.error ? "The vendor editor is not available yet. Try again in a minute." : null,
          marketPortal.error ? "The market editor is not available yet. Try again in a minute." : null,
        ]
          .filter(Boolean)
          .join(" ") || null
      }
    />
  );
}
