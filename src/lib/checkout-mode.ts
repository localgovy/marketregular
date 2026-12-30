import "server-only";

import { createServiceClient } from "@/lib/supabase/admin";

export type CheckoutMode = "off" | "test" | "open";

export type CheckoutSettings = {
  mode: CheckoutMode;
  testVendorIds: string[];
};

const CLOSED: CheckoutSettings = { mode: "off", testVendorIds: [] };

export async function loadCheckoutSettings(): Promise<CheckoutSettings> {
  const db = createServiceClient();
  if (!db) return CLOSED;
  const { data, error } = await db
    .from("checkout_settings")
    .select("mode, test_vendor_ids")
    .eq("id", true)
    .maybeSingle();
  if (error || !data) return CLOSED;
  const mode = data.mode === "test" || data.mode === "open" ? data.mode : "off";
  const ids = Array.isArray(data.test_vendor_ids)
    ? data.test_vendor_ids.filter((id): id is string => typeof id === "string")
    : [];
  return { mode, testVendorIds: ids };
}

/** New cart payments. Open payments still settle when this is false. */
export function checkoutAllowsVendor(settings: CheckoutSettings, vendorId: string) {
  if (settings.mode === "open") return true;
  if (settings.mode === "test") return settings.testVendorIds.includes(vendorId);
  return false;
}

export async function webCartOpenFor(vendorId?: string) {
  const settings = await loadCheckoutSettings();
  if (settings.mode === "off") return false;
  if (!vendorId) return settings.mode === "open" || settings.testVendorIds.length > 0;
  return checkoutAllowsVendor(settings, vendorId);
}
