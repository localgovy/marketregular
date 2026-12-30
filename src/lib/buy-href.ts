const BUY = /^\/vendors\/([a-z0-9]+(?:-[a-z0-9]+)*)\/buy\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

export function itemFromBuyHref(href: string) {
  const match = BUY.exec(href);
  if (!match) return null;
  return { vendorSlug: match[1]!, itemId: match[2]! };
}

export function vendorPageFromBuyHref(href: string) {
  const parsed = itemFromBuyHref(href);
  return parsed ? `/vendors/${parsed.vendorSlug}` : "/products";
}
