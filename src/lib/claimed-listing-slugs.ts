import "server-only";

import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/admin";

const PAGE = 1000;

async function publishedClaimedSlugs(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  table: "markets" | "vendors",
) {
  const slugs: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service
      .from(table)
      .select("slug")
      .eq("status", "published")
      .not("claimed_by", "is", null)
      .order("slug")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message || `Claimed ${table} failed`);
    const rows = data ?? [];
    for (const row of rows) {
      if (typeof row.slug === "string" && row.slug) slugs.push(row.slug);
    }
    if (rows.length < PAGE) break;
  }
  return slugs;
}

/** Published market and vendor slugs that have an owner. No account ids. */
export const claimedListingSlugs = cache(async function claimedListingSlugs() {
  const service = createServiceClient();
  if (!service) return [];
  const [markets, vendors] = await Promise.all([
    publishedClaimedSlugs(service, "markets"),
    publishedClaimedSlugs(service, "vendors"),
  ]);
  return [...new Set([...markets, ...vendors])];
});
