import { OnboardingSteps } from "@/components/onboarding-steps";
import { loadAccount } from "@/lib/data/account";
import { getCurrentProfileState, listMarkets, listSchedules } from "@/lib/data/catalog";
import { needsOnboarding, onboardingHref } from "@/lib/onboarding";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { safePath } from "@/lib/auth-redirect";
import { nextOpenLabel } from "@/lib/schedule";
import { pageMeta } from "@/lib/seo";
import { copyText, siteCopy } from "@/content/site-copy";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import type { MarketSchedule } from "@/types/database";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/onboarding"].title,
  path: "/onboarding",
  description: copyText(siteCopy["/onboarding"].description),
  index: false,
});

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [{ next: raw }, profileState, session] = await Promise.all([
    searchParams,
    getCurrentProfileState(),
    createAuthedServerClient(),
  ]);
  const next = safePath(raw);
  if (profileState.error) redirect("/account/retry");
  const profile = profileState.profile;
  if (!profile) redirect(`/login?next=${encodeURIComponent(onboardingHref(next))}`);
  if (!needsOnboarding(profile)) redirect(next === "/onboarding" ? "/account" : next);
  if (session.supabase) {
    const [{ data: waitingOnMarket }, { data: waitingOnStall }] = await Promise.all([
      session.supabase.rpc("awaiting_market_portal"),
      session.supabase.rpc("awaiting_vendor_portal"),
    ]);
    if (waitingOnMarket === true || waitingOnStall === true) {
      if (next !== "/account" && next !== "/onboarding") redirect(next);
      if (waitingOnMarket !== true) redirect("/vendor");
      if (waitingOnStall !== true) redirect("/market");
      redirect("/account#portals");
    }
  }

  const account = await loadAccount(profile.id);
  const [markets, schedules] = await Promise.all([listMarkets(), listSchedules()]);
  const scheduleMap = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = scheduleMap.get(row.market_id) ?? [];
    list.push(row);
    scheduleMap.set(row.market_id, list);
  }

  return (
    <OnboardingSteps
      displayName={profile.display_name?.trim() || ""}
      email={account.email}
      next={next === "/onboarding" ? "/account" : next}
      visitPlanEmailedAt={account.visitPlanEmailedAt}
      markets={markets.map((market) => ({
        slug: market.slug,
        name: market.name,
        city: market.city,
        address: market.address,
        hours: nextOpenLabel(scheduleMap.get(market.id) ?? [], market.province),
      }))}
    />
  );
}
