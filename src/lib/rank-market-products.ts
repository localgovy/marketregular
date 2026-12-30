export type RankableMarketProduct = {
  id: string;
  name: string;
  vendorId: string;
  vendorName: string;
  priceCents: number | null;
  imageUrl: string | null;
  canBuy: boolean;
  menuOrder?: number | null;
};

export function rankMarketProducts<T extends RankableMarketProduct>(items: readonly T[]): T[] {
  const byVendor = new Map<string, T[]>();
  for (const item of items) {
    const list = byVendor.get(item.vendorId) ?? [];
    list.push(item);
    byVendor.set(item.vendorId, list);
  }
  const rankedVendors = [...byVendor.values()].map((list) =>
    [...list].sort((a, b) => {
      if (a.canBuy !== b.canBuy) return a.canBuy ? -1 : 1;
      const photoA = a.imageUrl ? 0 : 1;
      const photoB = b.imageUrl ? 0 : 1;
      if (photoA !== photoB) return photoA - photoB;
      const priceA = a.priceCents ?? Number.POSITIVE_INFINITY;
      const priceB = b.priceCents ?? Number.POSITIVE_INFINITY;
      if (priceA !== priceB) return priceA - priceB;
      const orderA = a.menuOrder ?? Number.POSITIVE_INFINITY;
      const orderB = b.menuOrder ?? Number.POSITIVE_INFINITY;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    }),
  );
  const rows: Array<T & { vendorRank: number }> = [];
  for (const list of rankedVendors) {
    list.forEach((item, index) => rows.push({ ...item, vendorRank: index + 1 }));
  }
  return rows
    .sort((a, b) => {
      if (a.canBuy !== b.canBuy) return a.canBuy ? -1 : 1;
      if (a.vendorRank !== b.vendorRank) return a.vendorRank - b.vendorRank;
      const photoA = a.imageUrl ? 0 : 1;
      const photoB = b.imageUrl ? 0 : 1;
      if (photoA !== photoB) return photoA - photoB;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    })
    .map((row) => {
      const { vendorRank, ...item } = row;
      void vendorRank;
      return item as unknown as T;
    });
}
