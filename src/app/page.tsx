import type { Metadata } from "next";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_TITLE } from "@/content/site-copy";
import { pageMeta, SITE_DESCRIPTION } from "@/lib/seo";
import { createAuthedServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = pageMeta({
  title: SITE_TITLE,
  path: "/",
  description: SITE_DESCRIPTION,
});

/** Open now and the daily photos depend on the clock. */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function HomePage() {
  const [data, session] = await Promise.all([loadMergedHomeData(), createAuthedServerClient()]);
  return <MergedHomepage data={data} signedIn={session.user != null} />;
}
