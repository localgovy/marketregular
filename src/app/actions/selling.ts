"use server";

import { requireAdmin } from "@/lib/admin";
import { requireWritableUser } from "@/lib/writable-user";
import { chosenMarket, parseCheckoutDetails, saleReady, VENDOR_SALES_OPEN } from "@/lib/selling";
import {
  cancelShopperOrder,
  confirmFeeCheckout,
  confirmStallOrder,
  createStallAccount,
  createStallDashboardLink,
  declineStallOrder,
  loadSellable,
  loadStallMarkets,
  markOrderPickedUp,
  markOrderReady,
  pauseStallCheckouts,
  refundConfirmedStallOrder,
  reportVendorNoShow,
  setOrderPickupStart,
  startFeeCheckout,
  startStallCheckout as openStallCheckout,
} from "@/lib/stall-payments";
import { stripeChargesConfigured, stripeCheckoutRedirect, stripeConnectConfigured } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { isUuid, parseVendorPortal } from "@/lib/vendor-portal";
import { revalidatePublishedDirectory } from "@/lib/revalidate-directory";
import { vendorTermsCurrent } from "@/lib/record-terms-acceptance";
import { sendSellingReadyMail } from "@/lib/vendor-portal-mail";
import { redirect } from "next/navigation";

async function ownedListing(vendorId: string) {
  const gate = await requireWritableUser();
  if (gate.error || !gate.supabase || !gate.user) {
    return { error: (gate.error ?? "Sign in first.") as "Sign in first." | "Set a password first.", user: null, listing: null };
  }
  const { supabase, user } = gate;
  if (!isUuid(vendorId)) return { error: "That vendor is missing." as const, user: null, listing: null };
  const { data, error } = await supabase.rpc("owns_vendor", { p_id: vendorId });
  if (error || data !== true) {
    return { error: "That vendor is not yours." as const, user: null, listing: null };
  }
  const portal = await supabase.rpc("my_vendor_portal");
  const listing = parseVendorPortal(portal.data).find((row) => row.id === vendorId) ?? null;
  if (!listing) return { error: "That vendor is not yours." as const, user: null, listing: null };
  return { error: null, user, listing };
}

export async function setVendorSelling(formData: FormData) {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Admins only." };
  const id = String(formData.get("vendor_id") ?? "");
  if (!isUuid(id)) return { error: "That vendor is missing." };
  const approved = formData.get("selling_approved") === "on";
  const { data: current, error: readError } = await supabase
    .from("vendors")
    .select("selling_approved, claimed_by")
    .eq("id", id)
    .maybeSingle();
  if (readError || !current) return { error: "Could not update selling." };
  const loaded = formData.get("selling_loaded");
  if (loaded !== "on" && loaded !== "off") {
    return { error: "Selling changed after this page opened. Reload this page." };
  }
  if ((loaded === "on") !== (current.selling_approved === true)) {
    return { error: "Selling changed after this page opened. Reload this page." };
  }
  const { data, error } = await supabase
    .from("vendors")
    .update({ selling_approved: approved })
    .eq("id", id)
    .eq("selling_approved", current.selling_approved)
    .select("slug")
    .maybeSingle();
  if (error) return { error: "Could not update selling." };
  if (!data) return { error: "Selling changed after this page opened. Reload this page." };
  let mailFailed = false;
  if (approved && current.selling_approved !== true && typeof current.claimed_by === "string") {
    const { data: owner } = await supabase.auth.admin.getUserById(current.claimed_by);
    const email = owner.user?.email;
    if (email) {
      const mailed = await sendSellingReadyMail(email, id);
      mailFailed = !mailed.sent;
    }
  }
  revalidatePublishedDirectory([`/vendors/${data.slug}`, `/admin/vendors/${id}`, `/vendor/${id}`]);
  if (!approved) {
    try {
      await pauseStallCheckouts(id);
    } catch (err) {
      console.error("vendor checkout pause", id, err instanceof Error ? err.message : "failed");
      return {
        error: "Selling is off, but we couldn’t verify that all open checkout sessions were closed. The order sweep will retry.",
      };
    }
  }
  if (mailFailed) return { error: "Selling is on. The email did not send." };
  return {
    error: null,
    message: approved
      ? "Saved. This vendor can sell once card payments are on."
      : "Saved. Selling is off.",
  };
}

const SALES_CLOSED = "Listing for sale is closed for now.";

export async function beginStallPayments(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.listing || !gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!gate.listing.selling_approved) return { error: "Selling is not approved for this vendor." };
  if (!stripeConnectConfigured()) return { error: "Payments are not available yet." };
  if (!gate.user.email) return { error: "This account needs an email before payments can start." };
  if (!(await vendorTermsCurrent(gate.user.id))) return { error: "Agree to the terms on this page first." };
  try {
    const created = await createStallAccount({
      vendorId,
      userId: gate.user.id,
      displayName: gate.listing.name,
      email: gate.user.email,
      supportEmail: gate.listing.email,
      phone: gate.listing.phone,
      website: gate.listing.website,
      slug: gate.listing.slug,
      categories: gate.listing.menus.map((item) => item.product_category),
    });
    if (created.error) return { error: created.error };
  } catch (err) {
    console.error("vendor account", err instanceof Error ? err.message : "stripe");
    return { error: "Could not start payments." };
  }
  revalidatePublishedDirectory([`/vendor/${vendorId}`, `/vendors/${gate.listing.slug}`]);
  return { error: null, message: "Payment setup is ready." };
}

export async function payStallFee(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.listing || !gate.user) return { error: gate.error ?? "That vendor is not yours." };
  const opened = await startFeeCheckout(
    vendorId,
    gate.listing.fee_balance_cents,
    gate.user.email ?? null,
    gate.user.id,
  );
  return { error: opened.error };
}

export async function openStallDashboard(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.listing || !gate.user) return { error: gate.error ?? "That vendor is not yours." };
  const opened = await createStallDashboardLink(vendorId, gate.user.id);
  if (opened.error || !opened.url) return { error: opened.error ?? "Could not open the vendor dashboard." };
  redirect(opened.url);
}

export async function confirmStallOrderAction(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const db = createServiceClient();
  const { data: line } = db
    ? await db.from("orders").select("vendor_charge_id").eq("id", orderId).maybeSingle()
    : { data: null };
  if (typeof line?.vendor_charge_id === "string") {
    const { confirmWebCartCharge } = await import("@/lib/web-cart");
    const grouped = await confirmWebCartCharge(vendorId, line.vendor_charge_id, gate.user.id);
    if (grouped.error) return { error: grouped.error };
    revalidatePublishedDirectory([`/vendor/${vendorId}`]);
    return { error: null, message: grouped.message ?? "Confirmed." };
  }
  const saved = await confirmStallOrder(vendorId, orderId, gate.user.id);
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: saved.message ?? "Confirmed." };
}

export async function declineStallOrderAction(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await declineStallOrder(vendorId, orderId, gate.user.id);
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: "Declined. The shopper is refunded." };
}

export async function refundStallOrderAction(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const [cause, ...extraCauses] = formData.getAll("refund_cause");
  if ((cause !== "shopper" && cause !== "vendor") || extraCauses.length) {
    return { error: "Choose who requested the cancellation." };
  }
  const db = createServiceClient();
  const { data: line } = db
    ? await db.from("orders").select("vendor_charge_id").eq("id", orderId).maybeSingle()
    : { data: null };
  if (typeof line?.vendor_charge_id === "string") {
    const itemId = String(formData.get("refund_item_id") ?? "");
    const { refundVendorOrder } = await import("@/lib/vendor-orders");
    const saved = await refundVendorOrder({
      vendorId,
      chargeId: line.vendor_charge_id,
      userId: gate.user.id,
      orderId: isUuid(itemId) ? itemId : undefined,
      cause,
    });
    if (saved.error) return { error: saved.error };
    revalidatePublishedDirectory([`/vendor/${vendorId}`]);
    return { error: null, message: saved.message ?? "Refund requested." };
  }
  const saved = await refundConfirmedStallOrder(vendorId, orderId, gate.user.id, cause);
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: cause === "vendor" ? "Order cancelled." : "Refund requested." };
}

export async function markStallOrderReady(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await markOrderReady(vendorId, orderId, gate.user.id);
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: "Marked ready for pickup." };
}

export async function markStallOrderPickedUp(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await markOrderPickedUp(vendorId, orderId, gate.user.id);
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: "message" in saved && saved.message ? saved.message : "Marked as picked up." };
}

export async function saveStallPickupStart(formData: FormData) {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const gate = await ownedListing(vendorId);
  if (!gate.user) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await setOrderPickupStart(
    vendorId,
    orderId,
    gate.user.id,
    String(formData.get("pickup_starts") ?? ""),
  );
  if (saved.error) return { error: saved.error };
  revalidatePublishedDirectory([`/vendor/${vendorId}`]);
  return { error: null, message: "Pickup time saved." };
}

export async function cancelBuyerOrder(formData: FormData) {
  const gate = await requireWritableUser();
  if (gate.error || !gate.user) return { error: gate.error ?? "Sign in first." };
  const user = gate.user;
  const orderId = String(formData.get("order_id") ?? "");
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await cancelShopperOrder(orderId, user.id);
  if (saved.error) return { error: saved.error };
  return { error: null, message: "Cancelled." };
}

export async function reportBuyerNoShow(formData: FormData) {
  const gate = await requireWritableUser();
  if (gate.error || !gate.user) return { error: gate.error ?? "Sign in first." };
  const user = gate.user;
  const orderId = String(formData.get("order_id") ?? "");
  if (!isUuid(orderId)) return { error: "That order is missing." };
  const saved = await reportVendorNoShow(orderId, user.id);
  if (saved.error) return { error: saved.error };
  return { error: null, message: "Reported. You are refunded in full." };
}

export async function settleStallFeeReturn(vendorId: string, sessionId: string) {
  const gate = await ownedListing(vendorId);
  if (!gate.listing) return;
  if (!sessionId.startsWith("cs_")) return;
  try {
    await confirmFeeCheckout(vendorId, sessionId);
  } catch (err) {
    console.error("vendor fee confirm", err instanceof Error ? err.message : "stripe");
  }
}

export async function placeStallOrder(formData: FormData): Promise<{ error: string | null }> {
  if (!VENDOR_SALES_OPEN) return { error: SALES_CLOSED };
  const gate = await requireWritableUser();
  if (gate.error || !gate.user) return { error: gate.error ?? "Sign in first." };
  const user = gate.user;
  const slug = String(formData.get("vendor_slug") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  if (!isUuid(itemId) || !/^[a-z0-9-]+$/.test(slug)) return { error: "That item is missing." };
  const attemptId = formData.get("attempt_id");
  if (typeof attemptId !== "string" || !isUuid(attemptId)) {
    return { error: "Refresh this page to start checkout." };
  }
  const sellable = await loadSellable(slug, itemId);
  if (!sellable) return { error: "That item is not for sale." };
  const shownPrice = String(formData.get("unit_price_cents") ?? "");
  if (!/^\d+$/.test(shownPrice) || Number(shownPrice) !== sellable.price_cents) {
    return { error: "The price changed. Refresh and try again." };
  }
  const parsed = parseCheckoutDetails({
    fulfillment: String(formData.get("fulfillment") ?? ""),
    quantity: String(formData.get("quantity") ?? ""),
    note: String(formData.get("note") ?? ""),
    pickupName: String(formData.get("pickup_name") ?? ""),
    deliveryName: String(formData.get("delivery_name") ?? ""),
    line1: String(formData.get("line1") ?? ""),
    city: String(formData.get("city") ?? ""),
    region: String(formData.get("region") ?? ""),
    postal: String(formData.get("postal") ?? ""),
    offers: {
      delivery: sellable.offer_delivery,
      pickup: sellable.offer_pickup,
      preorder: sellable.offer_preorder,
    },
  });
  if (parsed.error != null) return { error: parsed.error };
  const requestedMarketId = String(formData.get("market_id") ?? "").trim();
  const markets = await loadStallMarkets(sellable.vendor_id);
  if (!markets.length) return { error: "This vendor has no market available for this order." };
  if (!markets.some((market) => market.id === requestedMarketId)) {
    return { error: requestedMarketId ? "That market is no longer available. Refresh and try again." : "Pick a market." };
  }
  const market = chosenMarket(markets, requestedMarketId);
  if (market.error !== null) return { error: market.error };
  parsed.details.marketId = market.id;
  parsed.details.marketName = market.name;
  const shownPickupStartsAt = formData.get("shown_pickup_starts_at");
  const shownPickupEndsAt = formData.get("shown_pickup_ends_at");
  if (
    parsed.details.fulfillment === "pickup" &&
    (!market.id || typeof shownPickupStartsAt !== "string" || !Number.isFinite(Date.parse(shownPickupStartsAt)) ||
     typeof shownPickupEndsAt !== "string" || !Number.isFinite(Date.parse(shownPickupEndsAt)))
  ) {
    return { error: "A pickup window is required. Refresh to see the latest pickup options." };
  }
  const ready = saleReady({
    forSale: true,
    priceCents: sellable.price_cents,
    offers: {
      delivery: sellable.offer_delivery,
      pickup: sellable.offer_pickup,
      preorder: sellable.offer_preorder,
    },
  });
  if (ready) return { error: ready };
  if (!sellable.reserve && !stripeChargesConfigured()) return { error: "Payments are not available yet." };
  const opened = await openStallCheckout({
    sellable,
    buyerId: user.id,
    email: user.email ?? null,
    details: parsed.details,
    attemptId,
    shownPickupStartsAt: parsed.details.fulfillment === "pickup" && typeof shownPickupStartsAt === "string"
      ? shownPickupStartsAt : null,
    shownPickupEndsAt: parsed.details.fulfillment === "pickup" && typeof shownPickupEndsAt === "string"
      ? shownPickupEndsAt
      : null,
  });
  if (opened.error || !("url" in opened) || !opened.url) {
    return { error: opened.error ?? "Could not start that payment." };
  }
  if (("reserved" in opened && opened.reserved) || ("local" in opened && opened.local)) redirect(opened.url);
  const checkout = stripeCheckoutRedirect(opened.url);
  if (!checkout) return { error: "Could not start that payment." };
  redirect(checkout);
}

export async function loadBuyerOrders(userId: string) {
  const { user } = await createAuthedServerClient();
  if (!user || user.id !== userId) return [];
  const db = createServiceClient();
  if (!db) return [];
  const { data, error } = await db
    .from("orders")
    .select(
      "id, item_name, quantity, charge_cents, service_fee_cents, fulfillment, status, paid_at, ready_at, confirmed_at, picked_up_at, pickup_starts_at, disputed_at, vendor_id, vendor_charge_id, purchase_id, vendors(name, slug)",
    )
    .eq("buyer_id", userId)
    .in("status", ["paid", "partially_refunded", "refunded", "refund_pending", "reserved", "cancelled"])
    .order("paid_at", { ascending: false })
    .limit(40);
  if (error || !data) return [];
  const grouped = new Map<string, typeof data>();
  for (const row of data) {
    const key = typeof row.vendor_charge_id === "string" ? `charge:${row.vendor_charge_id}` : `order:${row.id}`;
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  return [...grouped.values()].flatMap((rows) => {
    const row = rows[0]!;
    const joined = Array.isArray(row.vendors) ? row.vendors[0] : row.vendors;
    const name =
      joined && typeof joined === "object" && "name" in joined && typeof joined.name === "string"
        ? joined.name
        : "Vendor";
    const slug =
      joined && typeof joined === "object" && "slug" in joined && typeof joined.slug === "string"
        ? joined.slug
        : "";
    const purchaseId = typeof row.purchase_id === "string" ? row.purchase_id : null;
    const itemName = rows.length === 1
      ? String(row.item_name)
      : `${String(row.item_name)} and ${rows.length - 1} more`;
    return [
      {
        id: String(row.id),
        purchaseId,
        itemName,
        quantity: rows.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0),
        chargeCents: rows.reduce((sum, line) => sum + Number(line.charge_cents ?? 0), 0),
        serviceFeeCents: Number(row.service_fee_cents ?? 0),
        fulfillment: String(row.fulfillment),
        status: String(row.status),
        readyAt: typeof row.ready_at === "string" ? row.ready_at : null,
        confirmedAt: typeof row.confirmed_at === "string" ? row.confirmed_at : null,
        pickedUpAt: typeof row.picked_up_at === "string" ? row.picked_up_at : null,
        disputedAt: typeof row.disputed_at === "string" ? row.disputed_at : null,
        pickupStartsAt: typeof row.pickup_starts_at === "string" ? row.pickup_starts_at : null,
        paidAt: typeof row.paid_at === "string" ? row.paid_at : null,
        vendorName: name,
        vendorSlug: slug,
      },
    ];
  });
}
