export type CartDrawerOrdering = "checking" | "open" | "paused" | "error";

export function acceptCartCheck(started: number, latest: number, cancelled: boolean) {
  return !cancelled && started === latest;
}

export function cartDrawerCheckKey(open: boolean, generation: number, lineKeyText: string) {
  return open ? `${generation}:${lineKeyText}` : "";
}

export function cartDrawerShownOrdering(
  checkKey: string,
  readyKey: string,
  lineCount: number,
  ordering: CartDrawerOrdering,
): CartDrawerOrdering {
  if (checkKey && lineCount > 0 && readyKey !== checkKey) return "checking";
  return ordering;
}

export function cartDrawerOrdering(body: { ok: boolean; offers: Record<string, { cart?: boolean } | null | undefined> }) {
  if (!body.ok) return "error" as const;
  const offers = Object.values(body.offers);
  if (offers.some((offer) => offer?.cart)) return "open" as const;
  if (offers.some((offer) => offer && offer.cart === false)) return "paused" as const;
  return "open" as const;
}
