import "server-only";

import { checkoutAllowsVendor, loadCheckoutSettings } from "@/lib/checkout-mode";
import { chunkIds } from "@/lib/data/id-chunks";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import type { LiveOffer, OfferOption } from "@/lib/offer-types";
import { orderLinkKey } from "@/lib/order-link";
import { pickupDatesFor, type MarketDateOverride, type PickupDateOption } from "@/lib/pickup-dates";
import { torontoDate } from "@/lib/selling";
import { reservesAtStall } from "@/lib/product-hits";
import type { MarketPickupSession } from "@/lib/sale-windows";
import { VENDOR_SALES_OPEN } from "@/lib/selling";
import { stripeChargesConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";

export type { LiveOffer, OfferOption };

export type ResolvedOffer = LiveOffer & {
  vendorId: string;
  sellerUserId: string;
  accountId: string | null;
  marketIds: Record<string, string>;
};

type MenuRow = {
  id: string;
  vendor_id: string;
  name: string;
  price_cents: number | null;
  product_category: string | null;
  contains_alcohol: boolean;
  offer_pickup: boolean;
  offer_preorder: boolean;
  can_buy: boolean;
  image_url: string | null;
};

function fail(message: string): never {
  throw new Error(message);
}

function optionKey(marketSlug: string, date: string, kind: string) {
  return `${marketSlug}|${date}|${kind}`;
}

function toOption(marketSlug: string, marketName: string, row: PickupDateOption): OfferOption {
  return {
    key: optionKey(marketSlug, row.date, row.kind),
    marketSlug,
    marketName,
    date: row.date,
    kind: row.kind,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    orderBy: row.orderBy,
  };
}


export async function resolveOffers(
  itemIds: readonly string[],
  options?: { marketSlug?: string; now?: Date },
): Promise<Map<string, ResolvedOffer>> {
  const ids = [...new Set(itemIds.filter(Boolean))];
  const found = new Map<string, ResolvedOffer>();
  if (!ids.length || !VENDOR_SALES_OPEN) return found;
  const db = createServiceClient();
  if (!db) fail("offers database is unavailable");
  const now = options?.now ?? new Date();
  const cardOpen = stripeChargesConfigured();
  const linkReady = orderLinkKey().length >= 32;

  const menus: MenuRow[] = [];
  const menuPages = await Promise.all(chunkIds(ids).map(async (slice) => {
    const { data, error } = await db
      .from("published_menus")
      .select("id, vendor_id, name, price_cents, product_category, contains_alcohol, offer_pickup, offer_preorder, can_buy, image_url")
      .in("id", slice);
    if (error) fail("menu could not be read");
    return data ?? [];
  }));
  for (const data of menuPages) {
    for (const row of data) {
      if (typeof row.id !== "string" || typeof row.vendor_id !== "string" || typeof row.name !== "string") continue;
      menus.push({
        id: row.id,
        vendor_id: row.vendor_id,
        name: row.name,
        price_cents: typeof row.price_cents === "number" ? row.price_cents : null,
        product_category: typeof row.product_category === "string" ? row.product_category : null,
        contains_alcohol: row.contains_alcohol === true,
        offer_pickup: row.offer_pickup === true,
        offer_preorder: row.offer_preorder === true,
        can_buy: row.can_buy === true,
        image_url: typeof row.image_url === "string" ? row.image_url : null,
      });
    }
  }

  if (!menus.some((row) => row.can_buy)) return found;
  const vendorIds = [...new Set(menus.filter((row) => row.can_buy).map((row) => row.vendor_id))];
  if (!vendorIds.length) return found;

  const vendors = new Map<string, { id: string; slug: string; name: string; phone: string | null; claimed_by: string | null }>();
  const accounts = new Map<string, { accountId: string; active: boolean }>();
  const roster: Array<{ vendor_id: string; market_id: string; days: number[] }> = [];
  const vendorSlices = chunkIds(vendorIds);
  const [settings, publishedPages, ownedPages, accountPages, rosterPages] = await Promise.all([
    loadCheckoutSettings(),
    Promise.all(vendorSlices.map(async (slice) => {
      const published = await db.from("published_vendors").select("id, slug, name").in("id", slice);
      if (published.error) fail("vendor could not be read");
      return published.data ?? [];
    })),
    Promise.all(vendorSlices.map(async (slice) => {
      const owned = await db.from("vendors").select("id, phone, claimed_by").in("id", slice);
      if (owned.error) fail("vendor owner could not be read");
      return owned.data ?? [];
    })),
    Promise.all(vendorSlices.map(async (slice) => {
      const accountsRead = await db
        .from("vendor_stripe_accounts")
        .select("vendor_id, stripe_account_id, card_payments_active")
        .in("vendor_id", slice);
      if (accountsRead.error) fail("vendor account could not be read");
      return accountsRead.data ?? [];
    })),
    Promise.all(vendorSlices.map(async (slice) => {
      const rosterRead = await db.from("market_vendors").select("vendor_id, market_id, days").in("vendor_id", slice);
      if (rosterRead.error) fail("roster could not be read");
      return rosterRead.data ?? [];
    })),
  ]);
  const ownerById = new Map(ownedPages.flat().map((row) => [row.id, row]));
  for (const row of publishedPages.flat()) {
    if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.name !== "string") continue;
    const extra = ownerById.get(row.id);
    vendors.set(row.id, {
      id: row.id,
      slug: row.slug,
      name: row.name,
      phone: typeof extra?.phone === "string" && extra.phone.trim() ? extra.phone.trim() : null,
      claimed_by: typeof extra?.claimed_by === "string" ? extra.claimed_by : null,
    });
  }
  for (const row of accountPages.flat()) {
    if (typeof row.vendor_id !== "string") continue;
    accounts.set(row.vendor_id, {
      accountId: typeof row.stripe_account_id === "string" ? row.stripe_account_id : "",
      active: row.card_payments_active === true,
    });
  }
  for (const row of rosterPages.flat()) {
    if (typeof row.vendor_id !== "string" || typeof row.market_id !== "string") continue;
    roster.push({
      vendor_id: row.vendor_id,
      market_id: row.market_id,
      days: Array.isArray(row.days) ? row.days.map(Number) : [],
    });
  }

  const marketIds = [...new Set(roster.map((row) => row.market_id))];
  const markets = new Map<string, { id: string; slug: string; name: string }>();
  const schedules = new Map<string, MarketPickupSession[]>();
  const overrides = new Map<string, MarketDateOverride[]>();
  if (marketIds.length) {
    const today = torontoDate(now);
    const marketSlices = chunkIds(marketIds);
    const [marketPages, hourPages, overridePages] = await Promise.all([
      Promise.all(marketSlices.map(async (slice) => {
        const listed = await db.from("published_markets").select("id, slug, name").in("id", slice);
        if (listed.error) fail("market could not be read");
        return listed.data ?? [];
      })),
      Promise.all(marketSlices.map(async (slice) => {
        const hours = await db
          .from("market_schedules")
          .select("market_id, weekday, opens_at, closes_at, season_start, season_end")
          .in("market_id", slice);
        if (hours.error) fail("schedule could not be read");
        return hours.data ?? [];
      })),
      Promise.all(marketSlices.map(async (slice) => {
        const dated = await db
          .from("market_date_overrides")
          .select("market_id, on_date, closed, opens_at, closes_at")
          .in("market_id", slice)
          .gte("on_date", today);
        if (dated.error) fail("special hours could not be read");
        return dated.data ?? [];
      })),
    ]);
    for (const row of marketPages.flat()) {
      if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.name !== "string") continue;
      markets.set(row.id, { id: row.id, slug: row.slug, name: row.name });
    }
    for (const row of hourPages.flat()) {
      if (typeof row.market_id !== "string" || typeof row.weekday !== "number") continue;
      if (typeof row.opens_at !== "string" || typeof row.closes_at !== "string") continue;
      const list = schedules.get(row.market_id) ?? [];
      list.push({
        weekday: row.weekday,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
        seasonStart: typeof row.season_start === "string" ? row.season_start : null,
        seasonEnd: typeof row.season_end === "string" ? row.season_end : null,
      });
      schedules.set(row.market_id, list);
    }
    for (const row of overridePages.flat()) {
      if (typeof row.market_id !== "string" || typeof row.on_date !== "string") continue;
      const list = overrides.get(row.market_id) ?? [];
      list.push({
        date: row.on_date,
        closed: row.closed === true,
        opensAt: typeof row.opens_at === "string" ? row.opens_at : null,
        closesAt: typeof row.closes_at === "string" ? row.closes_at : null,
      });
      overrides.set(row.market_id, list);
    }
  }

  for (const menu of menus) {
    if (!menu.can_buy) continue;
    const vendor = vendors.get(menu.vendor_id);
    if (!vendor?.claimed_by) continue;
    const reserve = reservesAtStall(menu.product_category, menu.contains_alcohol);
    if (!reserve && menu.price_cents == null) continue;
    const account = accounts.get(menu.vendor_id);
    if (!reserve && (!cardOpen || !account?.active || !account.accountId)) continue;
    const vendorRoster = roster.filter((row) => row.vendor_id === vendor.id);
    const choices: OfferOption[] = [];
    const idsBySlug: Record<string, string> = {};
    for (const link of vendorRoster) {
      const market = markets.get(link.market_id);
      if (!market) continue;
      if (options?.marketSlug && market.slug !== options.marketSlug) continue;
      idsBySlug[market.slug] = market.id;
      const dates = pickupDatesFor({
        now,
        pickup: menu.offer_pickup,
        preorder: menu.offer_preorder,
        reserve,
        vendorDays: link.days,
        schedules: schedules.get(market.id) ?? [],
        overrides: overrides.get(market.id) ?? [],
      });
      for (const date of dates) choices.push(toOption(market.slug, market.name, date));
    }
    if (!choices.length) continue;
    const cart = linkReady && cardOpen && checkoutAllowsVendor(settings, vendor.id);
    found.set(menu.id, {
      itemId: menu.id,
      name: menu.name,
      vendorSlug: vendor.slug,
      vendorName: vendor.name,
      imageUrl: menuItemPhotoUrl(menu.image_url, menu.id),
      priceCents: reserve ? null : menu.price_cents,
      reserve,
      cart,
      phoneListed: Boolean(vendor.phone),
      options: choices,
      vendorId: vendor.id,
      sellerUserId: vendor.claimed_by,
      accountId: account?.accountId || null,
      marketIds: idsBySlug,
    });
  }
  return found;
}
