import "server-only";

import { unstable_cache } from "next/cache";
import { listedFindPages } from "@/data/find-pages";
import { findSlugRedirectsToProducts } from "@/data/find-redirects";
import { listMarkets, listMenuVendorIds, listSchedules, listStalls, listVendors } from "@/lib/data/catalog";
import { requireBuildSnapshot } from "@/lib/data/build-snapshot";
import { localSitemapVendors } from "@/lib/data/local";
import { indexFindMenus, type FindAssignmentPick } from "@/lib/data/snapshot-select";
import { DIRECTORY_DATA_REVALIDATE_SECONDS, DIRECTORY_TAG } from "@/lib/directory-cache";
import { findMatchKeys, hasIndexableFindVendors } from "@/lib/find-indexing";
import { listingContactHasSubstance, vendorHasSubstance } from "@/lib/listing-substance";
import { stallHall } from "@/lib/season-fold";
import { createServiceClient } from "@/lib/supabase/admin";
import type { MarketSchedule } from "@/types/database";

const pageSize = 1000;
const maxPages = 50;
const cacheOptions = { revalidate: DIRECTORY_DATA_REVALIDATE_SECONDS, tags: [DIRECTORY_TAG] };

// Keep the cold read bounded. Cache only the resulting IDs/slugs, never contact
// details or the menu data used to derive them.
async function readSitemapRows<T>(
  source: string,
  headKey: (row: T) => string,
  read: (from: number, to: number, signal: AbortSignal) => PromiseLike<{
    data: T[] | null;
    error: { code?: string } | null;
  }>,
) {
  const rows: T[] = [];
  const signal = AbortSignal.timeout(20_000);
  const batchSize = 4;
  let previousHead: string | undefined;
  for (let page = 0; page < maxPages; page += batchSize) {
    const batch = await Promise.allSettled(Array.from(
      { length: Math.min(batchSize, maxPages - page) },
      (_, offset) => {
        const from = (page + offset) * pageSize;
        return read(from, from + pageSize - 1, signal);
      },
    ));
    for (const result of batch) {
      if (result.status !== "fulfilled") throw new Error(`${source} sitemap read rejected`);
      if (result.value.error || !result.value.data) {
        throw new Error(`${source} sitemap read failed (${result.value.error?.code || "request error"})`);
      }
      const { data } = result.value;
      if (!data.length) return rows;
      const head = headKey(data[0]!);
      if (head === previousHead) throw new Error(`${source} sitemap repeated a page`);
      previousHead = head;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }
  throw new Error(`${source} sitemap exceeded its page limit`);
}

const listSitemapContactVendorIds = unstable_cache(
  async () => {
    const client = createServiceClient();
    if (!client) return [];
    const contacts = await readSitemapRows<{ id: string; phone: string | null; email: string | null }>(
      "contacts",
      ({ id }) => id,
      (from, to, signal) =>
        client.from("vendors")
          .select("id, phone, email")
          .eq("status", "published")
          .or("phone.not.is.null,email.not.is.null")
          .order("id")
          .range(from, to)
          .abortSignal(signal),
    );
    return contacts.filter(listingContactHasSubstance).map(({ id }) => id);
  },
  ["sitemap-contact-vendor-ids-v1"],
  cacheOptions,
);

export async function listSitemapVendors() {
  if (!createServiceClient()) return localSitemapVendors();
  const snapshot = await requireBuildSnapshot();
  const [vendors, menuVendorIds, contactIds] = await Promise.all([
    listVendors(),
    listMenuVendorIds(),
    snapshot ? [] : listSitemapContactVendorIds().catch(() => {
      console.error("sitemap vendor contact eligibility unavailable");
      return [];
    }),
  ]);
  const withContact = new Set(contactIds);
  return vendors.filter((vendor) =>
    withContact.has(vendor.id) ||
    vendorHasSubstance(
      { ...vendor, hasMenu: menuVendorIds.has(vendor.id) },
      snapshot?.contact("vendor", vendor.slug),
    ),
  );
}

async function eligibleFindVendorIds() {
  const [vendors, stalls, markets, schedules] = await Promise.all([
    listVendors(), listStalls(), listMarkets(), listSchedules(),
  ]);
  const schedulesByMarket = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const group = schedulesByMarket.get(row.market_id);
    if (group) group.push(row);
    else schedulesByMarket.set(row.market_id, [row]);
  }
  const eligibleMarketIds = new Set(
    [...new Set(stalls.map(({ market_id }) => market_id))]
      .filter((id) => stallHall(markets, schedulesByMarket, id) !== null),
  );
  const atMarket = new Set(stalls.filter((stall) => eligibleMarketIds.has(stall.market_id)).map(({ id }) => id));
  return new Set(vendors.filter(({ id }) => atMarket.has(id)).map(({ id }) => id));
}

const candidateGuides = listedFindPages().filter(({ slug }) => !findSlugRedirectsToProducts(slug));
const guideMatches = candidateGuides.map((guide) => ({ guide, ...findMatchKeys(guide) }));
const productSlugs = [...new Set(guideMatches.flatMap(({ slugs }) => slugs))];
const classifierSlugs = [...new Set(guideMatches.flatMap(({ classifiers }) => classifiers))];
const menuFields = "id, vendor_id, product_slug, product_category";

type SitemapMenu = {
  id: string;
  vendor_id: string;
  product_slug: string | null;
  product_category: string | null;
};

type SitemapAssignment = FindAssignmentPick & { menu: SitemapMenu | null };

function findSitemapSlugs(
  eligible: ReadonlySet<string>,
  menusFor: (slugs: string[], classifiers: string[]) => ReadonlyArray<{
    vendor_id: string;
    product_category?: string | null;
  }>,
) {
  return guideMatches
    .filter(({ guide, slugs, classifiers }) => hasIndexableFindVendors(
      guide, menusFor(slugs, classifiers), eligible,
    ))
    .map(({ guide }) => guide.slug);
}

const listCachedSitemapFindSlugs = unstable_cache(
  async () => {
    const client = createServiceClient();
    if (!client) return [];
    const [eligible, directMenus, assignments] = await Promise.all([
      eligibleFindVendorIds(),
      readSitemapRows<SitemapMenu>(
        "menus",
        ({ id }) => id,
        (from, to, signal) =>
          client.from("published_menus")
            .select(menuFields)
            .in("product_slug", productSlugs)
            .order("id")
            .range(from, to)
            .abortSignal(signal),
      ),
      classifierSlugs.length
        ? readSitemapRows<SitemapAssignment>(
            "classifiers",
            ({ menu_id, classifier_slug }) => `${menu_id}:${classifier_slug}`,
            (from, to, signal) =>
              client.from("vendor_menu_classifier_assignments")
                // Keep unpublished assignments in the cap, just as on the
                // guide page; only published rows contribute matching menus.
                .select(`menu_id, classifier_slug, menu:published_menus(${menuFields})`)
                .in("classifier_slug", classifierSlugs)
                .order("menu_id")
                .order("classifier_slug")
                .range(from, to)
                .abortSignal(signal)
                .returns<SitemapAssignment[]>(),
          )
        : [],
    ]);
    const menus = new Map(directMenus.map((row) => [row.id, row]));
    for (const { menu } of assignments) {
      if (menu) menus.set(menu.id, menu);
    }
    return findSitemapSlugs(eligible, indexFindMenus([...menus.values()], assignments));
  },
  ["sitemap-indexable-find-slugs-v1"],
  cacheOptions,
);

export async function listSitemapFindSlugs() {
  const snapshot = await requireBuildSnapshot();
  if (snapshot) return findSitemapSlugs(await eligibleFindVendorIds(), snapshot.findMenus);
  return listCachedSitemapFindSlugs();
}
