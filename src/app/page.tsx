import type { Metadata } from "next";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_TITLE } from "@/content/site-copy";
import { pageMeta, SITE_DESCRIPTION } from "@/lib/seo";

export const metadata: Metadata = pageMeta({
  title: SITE_TITLE,
  path: "/",
  description: SITE_DESCRIPTION,
});

/** Edits call revalidatePath("/"). Open now and the daily hero follow the browser clock. */
export const revalidate = 3600;

export default async function HomePage() {
  const data = await loadMergedHomeData();
  return <MergedHomepage data={data} />;
}
