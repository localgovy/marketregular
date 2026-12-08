import type { Metadata } from "next";
import { cookies } from "next/headers";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_NAME } from "@/lib/constants";
import { cookieLooksLikeSupabaseAuth } from "@/lib/supabase/auth-cookie";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: `Merged homepage · ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

async function signedInFromCookie() {
  const cookieStore = await cookies();
  return cookieStore.getAll().some((cookie) => cookieLooksLikeSupabaseAuth(cookie.name));
}

export default async function MergedHomepagePreviewPage() {
  const [data, signedIn] = await Promise.all([loadMergedHomeData(), signedInFromCookie()]);
  return <MergedHomepage data={data} mockChrome signedIn={signedIn} />;
}
