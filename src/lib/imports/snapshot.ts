import { openDaysFromSchedules, type MarketPortalListing } from "@/lib/market-portal";
import type { MenuIdentity } from "@/lib/imports/prices";
import type { OwnedPortalListing, OwnedPortalMenuItem } from "@/lib/vendor-portal";

export type MarketImportSnapshot = {
  kind: "market";
  listingId: string;
  listingName: string;
  openDays: number[];
  roster: { id: string; name: string; stall: string | null; days: number[] }[];
};

export type VendorMenuProjection = MenuIdentity & { revision: string };

export type VendorImportSnapshot = {
  kind: "vendor";
  listingId: string;
  listingName: string;
  menu: VendorMenuProjection[];
};

export type ImportSnapshot = MarketImportSnapshot | VendorImportSnapshot;

function menuProjection(item: OwnedPortalMenuItem): VendorMenuProjection | null {
  if (!item.revision) return null;
  return {
    id: item.id,
    name: item.name,
    priceCents: item.price_cents,
    forSale: item.for_sale,
    containsAlcohol: item.contains_alcohol,
    productCategory: item.product_category,
    revision: item.revision,
  };
}

/** Allowlisted fields only. Portal contacts, orders, and other listings stay out. */
export function marketSnapshot(listing: MarketPortalListing): MarketImportSnapshot {
  return {
    kind: "market",
    listingId: listing.id,
    listingName: listing.name,
    openDays: openDaysFromSchedules(listing.schedules),
    roster: listing.stalls.map((stall) => ({
      id: stall.vendor_id,
      name: stall.vendor_name,
      stall: stall.stall,
      days: [...stall.days],
    })),
  };
}

export function vendorSnapshot(listing: Pick<OwnedPortalListing, "id" | "name" | "menus">): VendorImportSnapshot {
  return {
    kind: "vendor",
    listingId: listing.id,
    listingName: listing.name,
    menu: listing.menus.flatMap((item) => {
      const projection = menuProjection(item);
      return projection ? [projection] : [];
    }),
  };
}

