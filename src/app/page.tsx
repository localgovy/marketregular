import type { Metadata } from "next";
import { cookies } from "next/headers";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_TITLE } from "@/content/site-copy";
import { pageMeta, SITE_DESCRIPTION } from "@/lib/seo";
import { cookieLooksLikeSupabaseAuth } from "@/lib/supabase/auth-cookie";

export const metadata: Metadata = pageMeta({
  title: SITE_TITLE,
  path: "/",
  description: SITE_DESCRIPTION,
});

/** Open now is classified on each request. The daily menu slice is cached. */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function signedInFromCookie() {
  const cookieStore = await cookies();
  return cookieStore.getAll().some((cookie) => cookieLooksLikeSupabaseAuth(cookie.name));
}

export default async function HomePage() {
  const [data, signedIn] = await Promise.all([loadMergedHomeData(), signedInFromCookie()]);
  return <MergedHomepage data={data} signedIn={signedIn} />;
}
