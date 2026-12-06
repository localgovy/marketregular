import { listMarkets, listSchedules } from "@/lib/data/catalog";
import { serverNowMs } from "@/lib/clock";
import { buildVendorAtlasData, type VendorAtlasData } from "@/lib/vendor-atlas-data";
import {
  createFixture,
  vendorPreviewSnapshot,
  type VendorPreviewSnapshot,
} from "@/app/preview/_lib/vendor-portal-mock-data";
import type { Market, MarketSchedule, MenuItem, ProductCategory, VendorDetail } from "@/types/database";

const VENDOR_ID = "preview-field-and-flour";

function sameName(left: string, right: string) {
  const fold = (value: string) => value.normalize("NFKC").replace(/[’']/g, "'").toLowerCase();
  return fold(left) === fold(right);
}

function blank(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stallNote(booth: string, notes: string) {
  return [booth, notes].map((part) => part.trim()).filter(Boolean).join(". ");
}

function itemCategory(alcohol: boolean): ProductCategory | null {
  return alcohol ? "alcohol" : null;
}

function vendorFromSnapshot(
  snapshot: VendorPreviewSnapshot,
  markets: Market[],
  schedules: MarketSchedule[],
): VendorDetail {
  const placed = snapshot.markets.flatMap((placement) => {
    const market = markets.find((item) => sameName(item.name, placement.name));
    if (!market) return [];
    return [
      {
        ...market,
        stall: stallNote(placement.booth, placement.notes) || null,
        days: placement.days,
        schedules: schedules.filter((row) => row.market_id === market.id),
      },
    ];
  });
  const sectionOrder = new Map(snapshot.sections.map((name, index) => [name, index]));
  const menus: MenuItem[] = snapshot.products.map((item) => ({
    id: item.id,
    vendor_id: VENDOR_ID,
    name: item.name,
    description: item.description || null,
    price_cents: item.priceCents,
    season: item.season || null,
    dietary: item.dietary,
    menu_section: item.section || null,
    menu_section_order: sectionOrder.get(item.section) ?? null,
    product_category: itemCategory(item.alcohol),
    for_sale: item.sale,
    offer_pickup: item.pickup,
    offer_preorder: item.preorder,
    offer_terms: item.terms || null,
    can_buy: item.sale,
    contains_alcohol: item.alcohol,
    image_url: item.photoUrl,
  }));
  const { profile } = snapshot;
  return {
    id: VENDOR_ID,
    slug: profile.slug || "field-and-flour",
    name: profile.name.trim() || "Field & Flour",
    about: blank(profile.about),
    website: blank(profile.website),
    instagram: blank(profile.instagram),
    tiktok: blank(profile.tiktok),
    facebook: blank(profile.facebook),
    phone: blank(profile.phone),
    email: blank(profile.email),
    logo_url: profile.logoUrl,
    tags: profile.tags,
    status: "published",
    review_count: 0,
    rating_avg: null,
    menus,
    markets: placed,
    reviews: [],
    feed: [],
  };
}

export async function loadShopperPreview(snapshot: VendorPreviewSnapshot | null): Promise<VendorAtlasData> {
  const source = snapshot ?? vendorPreviewSnapshot(createFixture("day"));
  const [markets, schedules] = await Promise.all([listMarkets(), listSchedules()]);
  const vendor = vendorFromSnapshot(source, markets, schedules);
  return buildVendorAtlasData({
    vendor,
    contact: { phone: vendor.phone ?? null, email: vendor.email ?? null },
    claimed: true,
    nowMs: serverNowMs(),
  });
}
