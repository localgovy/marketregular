import type { CellGrid } from "@/lib/imports/regions";
import type { MarketImportSnapshot, VendorImportSnapshot } from "@/lib/imports/snapshot";
import { menuRevision } from "@/lib/imports/server/hashes";

export const CEDAR_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
export const LAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
export const MARKET_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
export const VENDOR_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
export const HONEY_SMALL_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddd12";
export const HONEY_LARGE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddd13";

export const cedarGrid: CellGrid = [
  ["Saturday roster"],
  ["Business name", "Booth", "Confirmed weekdays", "Application status", "Email"],
  ["Cedar Orchard", "007", "Saturday", "Approved", "orchard@example.com"],
  ["Lake Bakery", "B2", "Saturday", "Pending", ""],
];

export const honeyGrid: CellGrid = [
  ["Item code", "Product name", "Size", "Retail price CAD", "Wholesale"],
  ["0012", "Honey", "250 g", "$7.50", "$4.00"],
  ["0013", "Honey", "500 g", "$12.00", "$7.00"],
];

export const misleadingPriceGrid: CellGrid = [
  ["Price", "Notes"],
  ["7.50", "Call the buyer"],
];

export const duplicatePriceGrid: CellGrid = [
  ["Retail price CAD", "Market retail CAD"],
  ["$7.50", "$8.00"],
];

export const oneOffGrid: CellGrid = [
  ["Business name", "Confirmed weekdays"],
  ["Cedar Orchard", "2026-07-04"],
];

export const vendorStatusGrid: CellGrid = [
  ["Business name", "Vendor status", "Confirmed weekdays"],
  ["Cedar Orchard", "Final", "Saturday"],
];

export const bilingualNegativeGrid: CellGrid = [
  ["Nom du commerce", "Application status", "Jours confirmés"],
  ["Boulangerie du lac", "Refusé", "Samedi"],
];

export function cedarMarket(): MarketImportSnapshot {
  return {
    kind: "market",
    listingId: MARKET_ID,
    listingName: "East Market",
    openDays: [6],
    roster: [
      { id: CEDAR_ID, name: "Cedar Orchard", stall: "A1", days: [6] },
      { id: LAKE_ID, name: "Lake Bakery", stall: "B2", days: [6] },
    ],
  };
}

export function honeyVendor(): VendorImportSnapshot {
  const small = {
    id: HONEY_SMALL_ID,
    name: "Honey 250 g",
    priceCents: 700,
    forSale: false,
    containsAlcohol: false,
    productCategory: null,
  };
  const large = {
    id: HONEY_LARGE_ID,
    name: "Honey 500 g",
    priceCents: 1100,
    forSale: false,
    containsAlcohol: false,
    productCategory: null,
  };
  return {
    kind: "vendor",
    listingId: VENDOR_ID,
    listingName: "Cedar Orchard",
    menu: [
      { ...small, revision: menuRevision(small) },
      { ...large, revision: menuRevision(large) },
    ],
  };
}
