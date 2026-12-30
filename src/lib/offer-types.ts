export type OfferOption = {
  key: string;
  marketSlug: string;
  marketName: string;
  date: string;
  kind: "pickup" | "preorder";
  startsAt: string;
  endsAt: string;
  orderBy: string;
};

export type LiveOffer = {
  itemId: string;
  name: string;
  vendorSlug: string;
  vendorName: string;
  imageUrl: string | null;
  priceCents: number | null;
  reserve: boolean;
  cart: boolean;
  phoneListed: boolean;
  options: OfferOption[];
};

export function publicOffer(offer: LiveOffer & Record<string, unknown>): LiveOffer {
  return {
    itemId: offer.itemId,
    name: offer.name,
    vendorSlug: offer.vendorSlug,
    vendorName: offer.vendorName,
    imageUrl: offer.imageUrl,
    priceCents: offer.priceCents,
    reserve: offer.reserve,
    cart: offer.cart,
    phoneListed: offer.phoneListed,
    options: offer.options,
  };
}
