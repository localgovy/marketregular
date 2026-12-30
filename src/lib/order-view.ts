import { formatPrice } from "@/lib/format";
import type { CartConflict } from "@/lib/cart";

export type OrderChargeView = {
  id: string;
  status: string;
  confirmedAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  subtotalCents: number;
  serviceFeeCents: number;
  pickupCode: string | null;
  lines: Array<Record<string, unknown>>;
};

export type OrderGroupView = {
  key: string;
  vendorId: string;
  marketId: string;
  pickupOn: string;
  startsAt: string;
  endsAt: string;
  fulfillment: string;
  charges: OrderChargeView[];
};

export function canReportNoShow(input: {
  status: string;
  startsAt: string;
  endsAt: string;
  now: number;
}) {
  if (!["paid", "partially_refunded", "reserved"].includes(input.status)) return false;
  const starts = Date.parse(input.startsAt);
  const ends = Date.parse(input.endsAt);
  return Number.isFinite(starts) && Number.isFinite(ends) && input.now >= starts && input.now <= ends;
}

export function orderGroups(loaded: {
  charges: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
}): OrderGroupView[] {
  const map = new Map<string, OrderGroupView>();
  for (const charge of loaded.charges) {
    const key = typeof charge.pickup_group_id === "string" ? charge.pickup_group_id : String(charge.id);
    const group = map.get(key) ?? {
      key,
      vendorId: String(charge.vendor_id ?? ""),
      marketId: String(charge.market_id ?? ""),
      pickupOn: String(charge.pickup_on ?? ""),
      startsAt: String(charge.pickup_starts_at ?? ""),
      endsAt: String(charge.pickup_ends_at ?? ""),
      fulfillment: String(charge.fulfillment ?? "pickup"),
      charges: [],
    };
    group.charges.push({
      id: String(charge.id),
      status: String(charge.status ?? ""),
      confirmedAt: typeof charge.confirmed_at === "string" ? charge.confirmed_at : null,
      readyAt: typeof charge.ready_at === "string" ? charge.ready_at : null,
      pickedUpAt: typeof charge.picked_up_at === "string" ? charge.picked_up_at : null,
      subtotalCents: Number(charge.subtotal_cents ?? 0),
      serviceFeeCents: Number(charge.service_fee_cents ?? 0),
      pickupCode: typeof charge.pickup_code === "string" ? charge.pickup_code : null,
      lines: loaded.orders.filter((order) => order.vendor_charge_id === charge.id),
    });
    map.set(key, group);
  }
  return [...map.values()];
}

export function orderConflictLines(conflicts: CartConflict[]) {
  return conflicts.map((conflict) => {
    if (conflict.reason === "price" && conflict.priceCents != null) {
      return `${conflict.name}: Use the new price, ${formatPrice(conflict.priceCents)}`;
    }
    if (conflict.reason === "date") return `${conflict.name}: Choose a new date`;
    if (conflict.reason === "paused") return `${conflict.name}: Online orders are paused`;
    if (conflict.reason === "phone") return `${conflict.name}: This vendor needs a public phone number`;
    return `${conflict.name}: No longer available`;
  });
}
