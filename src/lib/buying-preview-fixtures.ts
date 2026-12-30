import type { CartLine } from "@/lib/cart";
import type { LiveOffer } from "@/lib/offer-types";

export const PREVIEW_ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const PREVIEW_JAM = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const PREVIEW_WINE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const PREVIEW_PAUSED = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
export const PREVIEW_GONE = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";
export const PREVIEW_LIMIT = "dddddddd-dddd-4ddd-8ddd-ddddddddddd3";
export const PREVIEW_ADD = "dddddddd-dddd-4ddd-8ddd-ddddddddddd4";
export const PREVIEW_DATE = "dddddddd-dddd-4ddd-8ddd-ddddddddddd5";

const ST_LAWRENCE = {
  key: "st-lawrence-market|2026-12-30|pickup",
  marketSlug: "st-lawrence-market",
  marketName: "St. Lawrence Market",
  date: "2026-12-30",
  kind: "pickup" as const,
  startsAt: "2026-12-30T13:00:00.000Z",
  endsAt: "2026-12-30T21:00:00.000Z",
  orderBy: "2026-12-30T20:25:00.000Z",
};

const EVERGREEN = {
  key: "evergreen-brick-works-saturday-farmers-market|2027-01-02|pickup",
  marketSlug: "evergreen-brick-works-saturday-farmers-market",
  marketName: "Evergreen Brick Works",
  date: "2027-01-02",
  kind: "pickup" as const,
  startsAt: "2027-01-02T13:00:00.000Z",
  endsAt: "2027-01-02T21:00:00.000Z",
  orderBy: "2027-01-02T20:25:00.000Z",
};

function previewOffer(
  itemId: string,
  name: string,
  vendorSlug: string,
  vendorName: string,
  reserve: boolean,
  extra?: Partial<LiveOffer>,
): LiveOffer {
  return {
    itemId,
    name,
    vendorSlug,
    vendorName,
    imageUrl: null,
    priceCents: reserve ? null : 800,
    reserve,
    cart: true,
    phoneListed: true,
    options: [ST_LAWRENCE, EVERGREEN],
    ...extra,
  };
}

export function buyingPreviewOffers(): LiveOffer[] {
  return [
    previewOffer(PREVIEW_ITEM, "Sourdough", "kind-bakery", "Kind Bakery", false),
    previewOffer(PREVIEW_JAM, "Jam", "evergreen-jam", "Evergreen Jam", false, { priceCents: 600 }),
    previewOffer(PREVIEW_WINE, "Cider", "harbour-cider", "Harbour Cider", true),
    previewOffer(PREVIEW_PAUSED, "Paused loaf", "kind-bakery", "Kind Bakery", false, { cart: false }),
    previewOffer(PREVIEW_LIMIT, "Limit loaf", "kind-bakery", "Kind Bakery", false),
    {
      ...previewOffer(PREVIEW_ADD, "Add loaf", "kind-bakery", "Kind Bakery", false),
      options: [ST_LAWRENCE],
    },
    previewOffer(PREVIEW_DATE, "Date loaf", "kind-bakery", "Kind Bakery", false, { options: [EVERGREEN] }),
  ];
}

export function buyingPreviewMissingIds() {
  return [PREVIEW_GONE];
}

export const PREVIEW_SAMPLE_LINE: CartLine = {
  itemId: PREVIEW_ITEM,
  vendorSlug: "kind-bakery",
  vendorName: "Kind Bakery",
  marketSlug: "st-lawrence-market",
  marketName: "St. Lawrence Market",
  date: "2026-12-30",
  kind: "pickup",
  quantity: 1,
  name: "Sourdough",
  priceCents: 800,
  reserve: false,
  startsAt: ST_LAWRENCE.startsAt,
  endsAt: ST_LAWRENCE.endsAt,
  orderBy: ST_LAWRENCE.orderBy,
};

export function previewChangedCartLines(): CartLine[] {
  return [
    {
      ...PREVIEW_SAMPLE_LINE,
      itemId: PREVIEW_DATE,
      name: "Date loaf",
      needsNewDate: true,
    },
    {
      ...PREVIEW_SAMPLE_LINE,
      itemId: PREVIEW_JAM,
      name: "Jam",
      vendorSlug: "evergreen-jam",
      vendorName: "Evergreen Jam",
      priceCents: 500,
      newPriceCents: 600,
    },
  ];
}

export function previewUnavailableCartLines(): CartLine[] {
  return [{
    ...PREVIEW_SAMPLE_LINE,
    itemId: PREVIEW_GONE,
    name: "Gone loaf",
    unavailable: true,
  }];
}
