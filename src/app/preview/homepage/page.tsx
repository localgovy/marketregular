import type { Metadata } from "next";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_NAME } from "@/lib/constants";
import { createAuthedServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: `Merged homepage · ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

export default async function MergedHomepagePreviewPage() {
  const [data, session] = await Promise.all([loadMergedHomeData(), createAuthedServerClient()]);
  return <MergedHomepage data={data} mockChrome signedIn={session.user != null} />;
}
