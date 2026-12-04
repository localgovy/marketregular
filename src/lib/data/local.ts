import {
  menusFor,
  schedulesFor,
  seedMarketVendors,
  seedMarkets,
  seedPosts,
  seedReviews,
  seedVendors,
  toPublicMarket,
  toPublicVendor,
} from "@/data/directory";
import { decodeFloorBody, mergeReviews, reviewFromPost, reviewFromReview } from "@/lib/floor-note";
import {
  applyDirectoryTags,
  filterMarketsByAreas,
  parseDirectorySort,
  scopeVendorsToMarkets,
  searchWeekdays,
  slugsForPlaceQuery,
  unionById,
} from "@/lib/find-paths";
import { sortDirectoryMarkets, sortDirectoryVendors } from "@/lib/directory-sort";
import { countryTagsFromQuery, withVendorCountryTags } from "@/lib/country-tags";
import { provinceTz } from "@/lib/constants";
import { isLaunchCity } from "@/lib/launch";
import { vendorHasSubstance } from "@/lib/listing-substance";
import { isMarketOpen, isOpenOnWeekday } from "@/lib/schedule";
import { productTagsFromQuery, isProductNounQuery, vendorFilterTags, withVendorProductTags } from "@/lib/vendor-tags";
import { preferQueryNameHits, hallsHostingNameHits } from "@/lib/search-rank";
import { foldSearchText } from "@/lib/search-text";
import { groupVendorHalls, withVendorHalls } from "@/lib/vendor-halls";
import { publishesVendorRoster } from "@/lib/vendor-roster";
import { UNAFFILIATED_VENDOR_SLUGS } from "@/lib/unaffiliated-vendors";
import type {
  FloorItem,
  Market,
  MarketDetail,
  MarketSchedule,
  Post,
  Review,
  SearchFilters,
  StallRef,
  Vendor,
  VendorDetail,
} from "@/types/database";

function publicVendor(vendor: (typeof seedVendors)[number]) {
  return withVendorProductTags(withVendorCountryTags(toPublicVendor(vendor)));
}

function haystack(parts: Array<string | null | undefined>) {
  return foldSearchText(parts.filter(Boolean).join(" "));
}

function launchMarketIds() {
  return new Set(
    seedMarkets
      .filter((m) => isLaunchCity(m.city) && (m.status ?? "published") === "published")
      .map((m) => m.id),
  );
}

export function localMarkets(): Market[] {
  return seedMarkets
    .filter((m) => isLaunchCity(m.city) && (m.status ?? "published") === "published")
    .map(toPublicMarket);
}

function cityMarketIds() {
  return new Set(seedMarkets.filter((m) => isLaunchCity(m.city)).map((m) => m.id));
}

export function localVendors(): Vendor[] {
  const ids = cityMarketIds();
  const vendorIds = new Set(
    seedMarketVendors.filter((link) => ids.has(link.market_id)).map((link) => link.vendor_id),
  );
  return seedVendors
    .filter((v) => vendorIds.has(v.id) || UNAFFILIATED_VENDOR_SLUGS.has(v.slug))
    .map(publicVendor);
}

export function localSitemapVendors(): Vendor[] {
  const contacts = new Map(seedVendors.map((vendor) => [vendor.id, vendor]));
  return localVendors().filter((vendor) => {
    const seed = contacts.get(vendor.id);
    return vendorHasSubstance(
      { ...vendor, hasMenu: menusFor(vendor.id).length > 0 },
      seed ? { phone: seed.phone ?? null, email: seed.email ?? null } : null,
    );
  });
}

export function localMenuVendorIds() {
  return new Set(
    localVendors().filter((vendor) => menusFor(vendor.id).length > 0).map((vendor) => vendor.id),
  );
}

export function localMenuCount() {
  return localVendors().reduce((n, vendor) => n + menusFor(vendor.id).length, 0);
}

export function localSearch(filters: SearchFilters, now = new Date()) {
  const q = filters.q?.trim().toLowerCase();
  let markets = localMarkets();
  let vendors = localVendors();

  if (q) {
    const queryTags = [...new Set([...productTagsFromQuery(q), ...countryTagsFromQuery(q)])];
    const nounQuery = isProductNounQuery(q);
    const needle = foldSearchText(q);
    markets = markets.filter((m) =>
      needle.length > 0 &&
      haystack(
        nounQuery
          ? [m.name, m.city, m.province, m.address]
          : [m.name, m.city, m.province, m.about, m.tags.join(" "), m.address],
      ).includes(needle),
    );
    vendors = vendors.filter((v) => {
      const bits: Array<string | null | undefined> = nounQuery
        ? [v.name]
        : [
            v.name,
            v.about,
            vendorFilterTags(v).join(" "),
          ];
      if (!queryTags.length) {
        bits.push(
          ...seedMarketVendors
            .filter((mv) => mv.vendor_id === v.id)
            .map((mv) => seedMarkets.find((m) => m.id === mv.market_id)?.name),
        );
      }
      return needle.length > 0 && haystack(bits).includes(needle);
    });
    if (queryTags.length) {
      const tagged = applyDirectoryTags(
        localMarkets(),
        localVendors(),
        seedMarketVendors.map((link) => ({
          market_id: link.market_id,
          vendor_id: link.vendor_id,
        })),
        queryTags,
      );
      vendors = unionById(vendors, tagged.vendors);
      if (nounQuery) {
        const halls = hallsHostingNameHits(
          seedMarketVendors.map((link) => ({
            market_id: link.market_id,
            vendor_id: link.vendor_id,
          })),
          vendors,
          q,
        );
        markets = unionById(
          markets,
          localMarkets().filter((market) => halls.has(market.id)),
        );
      } else {
        markets = unionById(markets, tagged.markets);
      }
      markets.sort((a, b) => a.name.localeCompare(b.name));
      vendors.sort((a, b) => a.name.localeCompare(b.name));
    }
    const placeSlugs = new Set(slugsForPlaceQuery(q));
    if (placeSlugs.size) {
      const seen = new Set(markets.map((market) => market.id));
      for (const market of localMarkets()) {
        if (!placeSlugs.has(market.slug) || seen.has(market.id)) continue;
        markets.push(market);
        seen.add(market.id);
      }
      markets.sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  if (filters.province) {
    markets = markets.filter((m) => m.province === filters.province);
    const ids = new Set(markets.map((m) => m.id));
    vendors = vendors.filter((v) =>
      seedMarketVendors.some((mv) => mv.vendor_id === v.id && ids.has(mv.market_id)),
    );
  }
  if (filters.city) {
    const city = filters.city.toLowerCase();
    markets = markets.filter((m) => m.city.toLowerCase() === city);
  }
  if (filters.setup) {
    markets = markets.filter((m) => m.tags.includes(filters.setup!));
  }
  const days = filters.openNow ? [] : searchWeekdays(filters);
  if (days.length) {
    markets = markets.filter((m) =>
      days.some((day) =>
        isOpenOnWeekday(schedulesFor(m.id), day, provinceTz(m.province), now),
      ),
    );
  }
  if (filters.openNow) {
    markets = markets.filter((m) => isMarketOpen(schedulesFor(m.id), m.province, now));
  }
  if (filters.tags?.length) {
    const tagged = applyDirectoryTags(
      markets,
      vendors,
      seedMarketVendors
        .filter((link) => !days.length || link.days.some((day) => days.includes(day)))
        .map((link) => ({
          market_id: link.market_id,
          vendor_id: link.vendor_id,
        })),
      filters.tags,
    );
    markets = tagged.markets;
    vendors = tagged.vendors;
  }
  markets = filterMarketsByAreas(markets, filters.areas ?? []);
  vendors = scopeVendorsToMarkets(markets, vendors, seedMarketVendors, filters, days);
  const sort = parseDirectorySort(filters.sort, Boolean(filters.near));
  const allMarkets = localMarkets();
  const halls = groupVendorHalls(localStalls(), allMarkets);
  const marketsBySlug = new Map(allMarkets.map((market) => [market.slug, market]));
  const rankedVendors =
    sort === "near"
      ? sortDirectoryVendors(withVendorHalls(vendors, halls), sort, {
          near: filters.near,
          marketsBySlug,
        })
      : sortDirectoryVendors(vendors, sort, {
          near: filters.near,
          marketsBySlug,
        });

  return {
    markets: preferQueryNameHits(
      sortDirectoryMarkets(markets, sort, {
        near: filters.near,
        schedulesFor,
        now,
      }),
      q ?? "",
    ),
    vendors: preferQueryNameHits(rankedVendors, q ?? ""),
    schedulesByMarket: Object.fromEntries(
      markets.map((market) => [market.id, schedulesFor(market.id)]),
    ),
    halls,
  };
}

function withReviewPlace(row: (typeof seedReviews)[number]) {
  const market = seedMarkets.find((m) => m.id === row.market_id);
  const vendor = seedVendors.find((v) => v.id === row.vendor_id);
  return reviewFromReview({
    ...row,
    market_name: market?.name ?? null,
    market_slug: market?.slug ?? null,
    vendor_name: vendor?.name ?? null,
    vendor_slug: vendor?.slug ?? null,
  });
}

function feedForMarket(marketId: string): FloorItem[] {
  const vendorIds = new Set(
    seedMarketVendors.filter((link) => link.market_id === marketId).map((link) => link.vendor_id),
  );
  const stalls = localStalls();
  const fromPosts = seedPosts
    .filter((post) => !post.flagged && post.market_id === marketId)
    .map((post) => reviewFromPost(post, stalls));
  const fromReviews = seedReviews
    .filter((row) => {
      if (row.flagged) return false;
      if (row.market_id === marketId) return true;
      return Boolean(row.vendor_id && vendorIds.has(row.vendor_id));
    })
    .map(withReviewPlace);
  return mergeReviews([...fromPosts, ...fromReviews]);
}

function feedForVendor(vendorId: string, slug: string): FloorItem[] {
  const stalls = localStalls();
  const marketIds = new Set(
    seedMarketVendors.filter((link) => link.vendor_id === vendorId).map((link) => link.market_id),
  );
  const fromReviews = seedReviews
    .filter((row) => !row.flagged && row.vendor_id === vendorId)
    .map(withReviewPlace);
  const fromPosts = seedPosts
    .filter((post) => {
      if (post.flagged || !marketIds.has(post.market_id)) return false;
      const decoded = decodeFloorBody(post.body);
      return post.vendor_slug === slug || decoded.vendorSlug === slug;
    })
    .map((post) => reviewFromPost(post, stalls));
  return mergeReviews([...fromPosts, ...fromReviews]);
}

export function localMarketBySlug(slug: string): MarketDetail | null {
  const seed = seedMarkets.find((m) => m.slug === slug);
  if (!seed || !isLaunchCity(seed.city) || (seed.status ?? "published") !== "published") return null;
  const market = toPublicMarket(seed);
  const vendorLinks = seedMarketVendors.filter((mv) => mv.market_id === market.id);
  const hallsMap = groupVendorHalls(localStalls(), localMarkets());
  const vendors = vendorLinks.flatMap((link) => {
    const v = seedVendors.find((x) => x.id === link.vendor_id);
    if (!v) return [];
    return [
      {
        ...publicVendor(v),
        stall: link.stall,
        days: link.days,
        halls: hallsMap.get(v.id) ?? [],
      },
    ];
  });
  const posts = seedPosts.filter((p) => p.market_id === market.id && !p.flagged);
  const reviews = seedReviews.filter((r) => r.market_id === market.id && !r.flagged);
  return {
    ...market,
    schedules: schedulesFor(market.id),
    vendors: publishesVendorRoster(slug) ? vendors : [],
    reviews,
    posts,
    feed: feedForMarket(market.id),
  };
}

export function localVendorBySlug(slug: string): VendorDetail | null {
  const seed = seedVendors.find((v) => v.slug === slug);
  if (!seed) return null;
  const vendor = publicVendor(seed);
  const links = seedMarketVendors.filter((mv) => mv.vendor_id === vendor.id);
  const markets = links.flatMap((link) => {
    const m = seedMarkets.find((x) => x.id === link.market_id);
    if (!m || !isLaunchCity(m.city) || (m.status ?? "published") !== "published") return [];
    return [{ ...toPublicMarket(m), stall: link.stall, days: link.days, schedules: schedulesFor(m.id) }];
  });
  const listed = links.some((link) => cityMarketIds().has(link.market_id));
  if (!listed && !UNAFFILIATED_VENDOR_SLUGS.has(slug)) return null;
  return {
    ...vendor,
    menus: menusFor(vendor.id),
    markets,
    reviews: seedReviews.filter((r) => r.vendor_id === vendor.id && !r.flagged),
    feed: feedForVendor(vendor.id, vendor.slug),
  };
}

export function localPosts(limit = 20): Post[] {
  const ids = launchMarketIds();
  return [...seedPosts]
    .filter((p) => !p.flagged && ids.has(p.market_id))
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, limit);
}

export function localReviewsForMarket(marketId: string): Review[] {
  return seedReviews.filter((r) => r.market_id === marketId && !r.flagged);
}

export function localCities() {
  return [...new Set(localMarkets().map((m) => m.city))].sort();
}

export function localFeatured() {
  return localMarkets().filter((m) => m.featured);
}

export function localOpenToday() {
  return localMarkets().filter((m) => isMarketOpen(schedulesFor(m.id), m.province));
}

export function localSchedules(): MarketSchedule[] {
  return localMarkets().flatMap((m) => schedulesFor(m.id));
}

export function localStalls(): StallRef[] {
  const ids = launchMarketIds();
  return seedMarketVendors.flatMap((link) => {
    if (!ids.has(link.market_id)) return [];
    const vendor = seedVendors.find((v) => v.id === link.vendor_id);
    if (!vendor) return [];
    return [
      {
        id: vendor.id,
        name: vendor.name,
        slug: vendor.slug,
        market_id: link.market_id,
        stall: link.stall,
        days: link.days,
      },
    ];
  });
}

export function localTablePeek(vendorIds: string[]) {
  const lines: Array<{
    vendorName: string;
    vendorSlug: string;
    item: string;
    priceCents: number | null;
    note: string | null;
  }> = [];
  for (const id of vendorIds) {
    const vendor = seedVendors.find((v) => v.id === id);
    if (!vendor) continue;
    const menu = menusFor(id)[0];
    if (!menu) continue;
    const review = seedReviews.find((r) => !r.flagged && r.vendor_id === id);
    lines.push({
      vendorName: vendor.name,
      vendorSlug: vendor.slug,
      item: menu.name,
      priceCents: menu.price_cents,
      note: review?.body ?? null,
    });
    if (lines.length >= 3) break;
  }
  return lines;
}

export function localFloorTape(limit = 24): FloorItem[] {
  const ids = launchMarketIds();
  const stalls = localStalls();
  const posts = seedPosts
    .filter((p) => !p.flagged && ids.has(p.market_id))
    .map((p) => reviewFromPost(p, stalls));
  const reviews = seedReviews
    .filter((r) => {
      if (r.flagged) return false;
      if (r.market_id) return ids.has(r.market_id);
      if (!r.vendor_id) return false;
      return seedMarketVendors.some((link) => link.vendor_id === r.vendor_id && ids.has(link.market_id));
    })
    .map(withReviewPlace);

  return mergeReviews([...posts, ...reviews]).slice(0, limit);
}
