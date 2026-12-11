import { createHash } from "node:crypto";

export {
  checkoutCanStillOpen,
  checkoutExpiresAt,
  lineCanStart,
  marketPickupWindow,
  offerOnClock,
  pickupWindowOpen,
  saleCanStart,
  saleOfferAt,
  saleWindows,
  webConfirmationCause,
} from "@/lib/sale-windows";
export type {
  MarketPickupSession,
  PickupWindow,
  SaleClockInput,
  SaleRoster,
  SaleWindows,
} from "@/lib/sale-windows";

export function checkoutRequestHash<T extends object>(request: T) {
  return createHash("sha256").update(JSON.stringify(request)).digest("hex");
}
