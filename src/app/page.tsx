import type { Metadata } from "next";
import { MergedHomepage } from "@/app/preview/_components/merged-homepage";
import { loadMergedHomeData } from "@/app/preview/_lib/merged-home-data";
import { SITE_TITLE } from "@/content/site-copy";
import { pageMeta, SITE_DESCRIPTION } from "@/lib/seo";
import { SIGNED_IN_BOOT, SIGNED_IN_STYLE } from "@/lib/signed-in-hint";

export const metadata: Metadata = pageMeta({
  title: SITE_TITLE,
  path: "/",
  description: SITE_DESCRIPTION,
});

/** Open, later, and weekend move on the browser clock. Edits drop the directory tag. */
export const revalidate = 86400;
export const maxDuration = 60;

export default async function HomePage() {
  const data = await loadMergedHomeData();
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIGNED_IN_BOOT }} />
      <style dangerouslySetInnerHTML={{ __html: SIGNED_IN_STYLE }} />
      <MergedHomepage data={data} />
    </>
  );
}
