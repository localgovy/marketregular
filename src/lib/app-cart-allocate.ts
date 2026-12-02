export type CartLine = {
  id: string;
  chargeCents: number;
  refundedCents: number;
  status: string;
};

/** Apply a cumulative Stripe refund across bag lines. The service fee is returned only once every item is refunded. */
export function allocateReturned(
  lines: CartLine[],
  serviceFee: number,
  serviceRefunded: boolean,
  cumulative: number,
) {
  const already =
    lines.reduce((sum, line) => sum + line.refundedCents, 0) + (serviceRefunded ? serviceFee : 0);
  if (cumulative < already) return { lines, serviceRefunded };
  let left = cumulative - already;
  const next = lines.map((line) => ({ ...line }));
  let fee = serviceRefunded;
  for (const line of next) {
    if (left <= 0) break;
    const room = line.chargeCents - line.refundedCents;
    const take = Math.min(Math.max(room, 0), left);
    line.refundedCents += take;
    left -= take;
  }
  if (left > 0 && !fee && left === serviceFee) {
    fee = true;
    left = 0;
  }
  if (left > 0) throw new Error("vendor refund was not recorded");
  return { lines: next, serviceRefunded: fee };
}
