import "server-only";

import { getMarketBySlug } from "@/lib/data/catalog";

/** Listings that share one profile switch. Order is the order of the choices. */
const FLOOR_PAIRS = [
  [
    { slug: "st-lawrence-market", label: "South Market" },
    { slug: "st-lawrence-farmers-market", label: "Saturday farmers" },
  ],
] as const;

export type MarketFloorChoice = {
  slug: string;
  label: string;
  vendorCount: number;
  href: string;
};

export type MarketFloorSwitch = {
  activeSlug: string;
  floors: MarketFloorChoice[];
};

function floorPair(slug: string) {
  return FLOOR_PAIRS.find((pair) => pair.some((floor) => floor.slug === slug)) ?? null;
}

/**
 * Both listings in a pair, with links from `hrefFor`. The count is the roster
 * already loaded for the page. Undefined when this market is not in a pair, or
 * when either listing fails to load.
 */
export async function loadMarketFloorSwitch(
  activeSlug: string,
  hrefFor: (slug: string) => string,
): Promise<MarketFloorSwitch | undefined> {
  const pair = floorPair(activeSlug);
  if (!pair) return undefined;
  const markets = await Promise.all(pair.map((floor) => getMarketBySlug(floor.slug)));
  if (markets.some((market) => market == null)) return undefined;
  return {
    activeSlug,
    floors: pair.map((floor, index) => ({
      slug: floor.slug,
      label: floor.label,
      vendorCount: markets[index]!.vendors.length,
      href: hrefFor(floor.slug),
    })),
  };
}
