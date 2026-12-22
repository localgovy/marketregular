import { menuRevision } from "@/lib/imports/server/hashes";
import type { OwnedPortalMenuItem, PortalMenuItem } from "@/lib/vendor-portal";

/** The portal RPC folds the alcohol category into its display flag. */
export function projectOwnedMenuItem(item: PortalMenuItem, rawAlcohol: boolean | undefined): OwnedPortalMenuItem {
  const containsAlcohol = item.product_category === "alcohol" ? rawAlcohol : item.contains_alcohol;
  return {
    ...item,
    revision: containsAlcohol === undefined ? null : menuRevision({
      id: item.id,
      name: item.name,
      priceCents: item.price_cents,
      forSale: item.for_sale,
      containsAlcohol,
      productCategory: item.product_category,
    }),
  };
}
