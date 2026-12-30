export function quickViewHistory(opening: boolean) {
  return opening ? "push" as const : "replace" as const;
}

export function quickViewShouldClose(search: string) {
  return !new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("item");
}

export function quickViewPopAction(hasRequest: boolean, search: string) {
  if (!hasRequest) return "ignore" as const;
  return quickViewShouldClose(search) ? "close" as const : "keep" as const;
}

export function quickViewAction(offer: { cart: boolean } | null) {
  if (!offer) return "none" as const;
  if (!offer.cart) return "unavailable" as const;
  return "add" as const;
}

export function quickViewReplaceQuantity(
  replaceKey: string | undefined,
  lines: Array<{ itemId: string; vendorSlug: string; marketSlug: string; date: string; kind: string; quantity: number }>,
) {
  if (!replaceKey) return 1;
  const line = lines.find((row) => `${row.itemId}|${row.vendorSlug}|${row.marketSlug}|${row.date}|${row.kind}` === replaceKey);
  return line?.quantity ?? 1;
}

export function quickViewUrl(href: string, itemId: string | null) {
  const url = new URL(href);
  if (itemId) url.searchParams.set("item", itemId);
  else url.searchParams.delete("item");
  return `${url.pathname}${url.search}${url.hash}`;
}
