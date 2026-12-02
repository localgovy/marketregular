import "server-only";

import type { User } from "@supabase/supabase-js";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { recordStallCartCheckout } from "@/lib/app-cart-payments";
import {
  cardStatementParts,
  commissionCents,
  MAX_NOTE,
  MAX_PICKUP_NAME,
  MAX_QUANTITY,
  scheduleForOverride,
  serviceFeeCents,
  type FeeOverride,
  type FeeSchedule,
} from "@/lib/selling";
import { getStripe, integrationIdentifier } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vendor-portal";
import {
  loadSellable,
  loadStallMarkets,
  pickupEndFor,
  pickupStartFor,
  refreshStallCapabilities,
} from "@/lib/stall-payments";

const MAX_STALLS = 12;
const MAX_LINES = 40;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type LineInput = { menuItemId: string; quantity: number; priceCents?: number };
type StallInput = {
  vendorSlug: string;
  marketId: string;
  fulfillment: "pickup" | "preorder";
  note: string | null;
  lines: LineInput[];
};

export type CheckoutStallResult = {
  vendorSlug: string;
  vendorName: string;
  chargeId: string | null;
  status: "pay" | "reserved" | "error";
  url?: string;
  error?: string;
};

function service() {
  return createServiceClient();
}

function readBody(value: unknown): { pickupName: string; stalls: StallInput[] } | { error: string } {
  if (!value || typeof value !== "object") return { error: "That bag is missing." };
  const body = value as { pickupName?: unknown; stalls?: unknown };
  const pickupName = typeof body.pickupName === "string" ? body.pickupName.trim() : "";
  if (!pickupName || pickupName.length > MAX_PICKUP_NAME) return { error: "Add the name for pickup." };
  if (!Array.isArray(body.stalls) || body.stalls.length < 1 || body.stalls.length > MAX_STALLS) {
    return { error: "Add something from a stall first." };
  }
  const stalls: StallInput[] = [];
  let lineCount = 0;
  for (const raw of body.stalls) {
    if (!raw || typeof raw !== "object") return { error: "That bag is missing a stall." };
    const stall = raw as {
      vendorSlug?: unknown;
      marketId?: unknown;
      fulfillment?: unknown;
      note?: unknown;
      lines?: unknown;
    };
    if (typeof stall.vendorSlug !== "string" || !SLUG.test(stall.vendorSlug)) return { error: "That stall is missing." };
    if (typeof stall.marketId !== "string" || !isUuid(stall.marketId)) return { error: "Pick a market for each stall." };
    if (stall.fulfillment !== "pickup" && stall.fulfillment !== "preorder") {
      return { error: "Pick pickup or preorder." };
    }
    const note = typeof stall.note === "string" ? stall.note.trim().slice(0, MAX_NOTE) : "";
    if (!Array.isArray(stall.lines) || stall.lines.length < 1) return { error: "That stall has nothing to buy." };
    const lines: LineInput[] = [];
    const seen = new Set<string>();
    for (const item of stall.lines) {
      if (!item || typeof item !== "object") return { error: "That item is missing." };
      const line = item as { menuItemId?: unknown; quantity?: unknown; priceCents?: unknown };
      if (typeof line.menuItemId !== "string" || !isUuid(line.menuItemId) || seen.has(line.menuItemId)) {
        return { error: "That item is missing." };
      }
      seen.add(line.menuItemId);
      const quantity = typeof line.quantity === "number" ? line.quantity : Number(line.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
        return { error: "Quantity must be between 1 and 20." };
      }
      const priceCents = typeof line.priceCents === "number" ? line.priceCents : undefined;
      lines.push({ menuItemId: line.menuItemId, quantity, priceCents });
      lineCount += 1;
    }
    if (lineCount > MAX_LINES) return { error: "That bag is too large." };
    stalls.push({
      vendorSlug: stall.vendorSlug,
      marketId: stall.marketId,
      fulfillment: stall.fulfillment,
      note: note || null,
      lines,
    });
  }
  return { pickupName, stalls };
}

async function feeScheduleFor(vendorId: string): Promise<FeeSchedule> {
  const db = service();
  if (!db) return scheduleForOverride(null);
  const { data } = await db
    .from("vendor_fee_overrides")
    .select("intro_bps, standard_bps, flat_cents, intro_until")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (!data || typeof data.intro_bps !== "number" || typeof data.standard_bps !== "number") {
    return scheduleForOverride(null);
  }
  const override: FeeOverride = {
    introBps: data.intro_bps,
    standardBps: data.standard_bps,
    flatCents: typeof data.flat_cents === "number" ? data.flat_cents : 0,
    introUntil: typeof data.intro_until === "string" ? data.intro_until : null,
  };
  return scheduleForOverride(override);
}

async function expireCharge(chargeId: string) {
  const db = service();
  if (!db) return;
  await db.from("orders").update({ status: "expired" }).eq("vendor_charge_id", chargeId).eq("status", "pending");
  await db.from("vendor_charges").update({ status: "expired" }).eq("id", chargeId).eq("status", "pending");
}

export async function startAppCheckout(user: User, payload: unknown) {
  const parsed = readBody(payload);
  if ("error" in parsed) return { error: parsed.error as string, purchaseId: null, stalls: [] as CheckoutStallResult[] };
  const db = service();
  if (!db) return { error: "Payments are not available yet.", purchaseId: null, stalls: [] as CheckoutStallResult[] };
  const { data: purchase, error } = await db
    .from("purchases")
    .insert({ buyer_id: user.id })
    .select("id")
    .single();
  if (error || !purchase) return { error: "Could not start that purchase.", purchaseId: null, stalls: [] as CheckoutStallResult[] };
  const purchaseId = purchase.id as string;
  const stalls: CheckoutStallResult[] = [];
  for (const stall of parsed.stalls) {
    const group = await checkoutStall(user, purchaseId, parsed.pickupName, stall);
    stalls.push(...group);
  }
  return { error: null, purchaseId, stalls };
}

async function checkoutStall(
  user: User,
  purchaseId: string,
  pickupName: string,
  stall: StallInput,
): Promise<CheckoutStallResult[]> {
  const loaded = [];
  for (const line of stall.lines) {
    const sellable = await loadSellable(stall.vendorSlug, line.menuItemId);
    if (!sellable) {
      return [{ vendorSlug: stall.vendorSlug, vendorName: stall.vendorSlug, chargeId: null, status: "error", error: "Something in that bag is not for sale." }];
    }
    if (line.priceCents != null && line.priceCents !== sellable.price_cents) {
      return [{ vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "A price changed. Refresh and try again." }];
    }
    const offered = stall.fulfillment === "pickup" ? sellable.offer_pickup : sellable.offer_preorder;
    if (!offered) {
      return [{ vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: `${sellable.name} is not available that way.` }];
    }
    loaded.push({ line, sellable });
  }
  const vendorName = loaded[0]?.sellable.vendor_name ?? stall.vendorSlug;
  const vendorId = loaded[0]?.sellable.vendor_id;
  if (!vendorId || loaded.some((item) => item.sellable.vendor_id !== vendorId)) {
    return [{ vendorSlug: stall.vendorSlug, vendorName, chargeId: null, status: "error", error: "Those items are not from the same stall." }];
  }
  const markets = await loadStallMarkets(vendorId);
  const market = markets.find((item) => item.id === stall.marketId);
  if (!market) {
    return [{ vendorSlug: stall.vendorSlug, vendorName, chargeId: null, status: "error", error: "Pick a market that stall sells at." }];
  }
  const reserved = loaded.filter((item) => item.sellable.reserve);
  const cards = loaded.filter((item) => !item.sellable.reserve);
  const results: CheckoutStallResult[] = [];
  if (reserved.length) results.push(await placeReserved(user, purchaseId, pickupName, stall, market.name, reserved));
  if (cards.length) results.push(await placeCard(user, purchaseId, pickupName, stall, market.name, cards));
  return results;
}

type Priced = {
  line: LineInput;
  sellable: NonNullable<Awaited<ReturnType<typeof loadSellable>>>;
};

async function placeReserved(
  user: User,
  purchaseId: string,
  pickupName: string,
  stall: StallInput,
  marketName: string,
  lines: Priced[],
): Promise<CheckoutStallResult> {
  const db = service();
  const sellable = lines[0]?.sellable;
  if (!db || !sellable) return { vendorSlug: stall.vendorSlug, vendorName: stall.vendorSlug, chargeId: null, status: "error", error: "Could not reserve that." };
  const { data: owner } = await db.from("vendors").select("claimed_by").eq("id", sellable.vendor_id).maybeSingle();
  if (typeof owner?.claimed_by !== "string") {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "This stall cannot take a reservation yet." };
  }
  const { data: charge, error } = await db
    .from("vendor_charges")
    .insert({
      purchase_id: purchaseId,
      vendor_id: sellable.vendor_id,
      status: "reserved",
      subtotal_cents: lines.reduce((sum, item) => sum + item.sellable.price_cents * item.line.quantity, 0),
      service_fee_cents: 0,
      commission_cents: 0,
      commission_bps: 0,
      flat_fee_cents: 0,
      stripe_account_id: sellable.stripe_account_id || null,
    })
    .select("id")
    .single();
  if (error || !charge) {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "Could not reserve that." };
  }
  const rows = [];
  for (const item of lines) {
    rows.push({
      buyer_id: user.id,
      vendor_id: sellable.vendor_id,
      seller_user_id: owner.claimed_by,
      menu_item_id: item.sellable.id,
      item_name: item.sellable.name,
      unit_price_cents: item.sellable.price_cents,
      quantity: item.line.quantity,
      charge_cents: item.sellable.price_cents * item.line.quantity,
      fulfillment: stall.fulfillment,
      fulfillment_note: stall.note,
      pickup_name: pickupName,
      market_name: marketName,
      terms_snapshot: item.sellable.offer_terms,
      buyer_email: user.email ?? null,
      status: "reserved",
      paid_at: new Date().toISOString(),
      service_fee_cents: 0,
      commission_cents: 0,
      commission_bps: 0,
      flat_fee_cents: 0,
      purchase_id: purchaseId,
      vendor_charge_id: charge.id,
      stripe_account_id: item.sellable.stripe_account_id || null,
      pickup_starts_at: await pickupStartFor(sellable.vendor_id, stall.fulfillment, stall.marketId),
      pickup_ends_at: stall.fulfillment === "preorder" ? null : await pickupEndFor(sellable.vendor_id, stall.marketId),
    });
  }
  const inserted = await db.from("orders").insert(rows);
  if (inserted.error) {
    await db.from("vendor_charges").delete().eq("id", charge.id);
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "Could not reserve that." };
  }
  return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: charge.id as string, status: "reserved" };
}

async function placeCard(
  user: User,
  purchaseId: string,
  pickupName: string,
  stall: StallInput,
  marketName: string,
  lines: Priced[],
): Promise<CheckoutStallResult> {
  const db = service();
  const stripe = getStripe();
  const sellable = lines[0]?.sellable;
  if (!db || !sellable) {
    return { vendorSlug: stall.vendorSlug, vendorName: stall.vendorSlug, chargeId: null, status: "error", error: "Payments are not available yet." };
  }
  if (!stripe) {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "Payments are not available yet." };
  }
  const flags = await refreshStallCapabilities(sellable.vendor_id);
  if (!flags?.cardPaymentsActive || !sellable.stripe_account_id) {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "This stall cannot take a card yet." };
  }
  const { data: owner } = await db.from("vendors").select("claimed_by").eq("id", sellable.vendor_id).maybeSingle();
  if (typeof owner?.claimed_by !== "string") {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "This stall cannot take a card yet." };
  }
  const schedule = await feeScheduleFor(sellable.vendor_id);
  const subtotal = lines.reduce((sum, item) => sum + item.sellable.price_cents * item.line.quantity, 0);
  const serviceCents = serviceFeeCents(subtotal);
  const commission = commissionCents(subtotal, schedule);
  if (commission + serviceCents >= subtotal + serviceCents) {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "That price is too small for a card payment." };
  }
  const { data: charge, error } = await db
    .from("vendor_charges")
    .insert({
      purchase_id: purchaseId,
      vendor_id: sellable.vendor_id,
      status: "pending",
      subtotal_cents: subtotal,
      service_fee_cents: serviceCents,
      commission_cents: commission,
      commission_bps: schedule.commissionBps,
      flat_fee_cents: schedule.flatCents,
      stripe_account_id: sellable.stripe_account_id,
    })
    .select("id")
    .single();
  if (error || !charge) {
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "Could not start that payment." };
  }
  const chargeId = charge.id as string;
  const percent = Math.round((subtotal * schedule.commissionBps) / 10_000);
  let assigned = 0;
  const rows = [];
  for (const [index, item] of lines.entries()) {
    const lineCharge = item.sellable.price_cents * item.line.quantity;
    const share = Math.round((lineCharge * schedule.commissionBps) / 10_000);
    const linePercent = index === lines.length - 1 ? percent - assigned : share;
    assigned += linePercent;
    rows.push({
      buyer_id: user.id,
      vendor_id: sellable.vendor_id,
      seller_user_id: owner.claimed_by,
      menu_item_id: item.sellable.id,
      item_name: item.sellable.name,
      unit_price_cents: item.sellable.price_cents,
      quantity: item.line.quantity,
      charge_cents: lineCharge,
      fulfillment: stall.fulfillment,
      fulfillment_note: stall.note,
      pickup_name: pickupName,
      market_name: marketName,
      terms_snapshot: item.sellable.offer_terms,
      buyer_email: user.email ?? null,
      status: "pending",
      service_fee_cents: 0,
      commission_cents: Math.max(0, linePercent),
      commission_bps: schedule.commissionBps,
      flat_fee_cents: 0,
      purchase_id: purchaseId,
      vendor_charge_id: chargeId,
      stripe_account_id: sellable.stripe_account_id,
      pickup_starts_at: await pickupStartFor(sellable.vendor_id, stall.fulfillment, stall.marketId),
      pickup_ends_at: stall.fulfillment === "preorder" ? null : await pickupEndFor(sellable.vendor_id, stall.marketId),
    });
  }
  const inserted = await db.from("orders").insert(rows);
  if (inserted.error) {
    await db.from("vendor_charges").delete().eq("id", chargeId);
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId: null, status: "error", error: "Could not start that payment." };
  }
  const statement = cardStatementParts(sellable.vendor_name)?.suffix;
  const returnQuery = `purchase=${purchaseId}&charge=${chargeId}`;
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        integration_identifier: integrationIdentifier("stall_checkout"),
        customer_email: user.email ?? undefined,
        client_reference_id: chargeId,
        adaptive_pricing: { enabled: false },
        excluded_payment_method_types: ["acss_debit", "affirm", "afterpay_clearpay", "klarna", "customer_balance"],
        automatic_tax: { enabled: false },
        custom_text: { submit: { message: `This pays ${sellable.vendor_name.slice(0, 80)}.` } },
        metadata: { kind: "stall_cart_charge", vendor_charge_id: chargeId, vendor_id: sellable.vendor_id },
        line_items: [
          ...lines.map((item) => ({
            quantity: item.line.quantity,
            price_data: {
              currency: "cad",
              unit_amount: item.sellable.price_cents,
              product_data: {
                name: item.sellable.name.slice(0, 120),
                description: sellable.vendor_name.slice(0, 200),
              },
            },
          })),
          {
            quantity: 1,
            price_data: {
              currency: "cad",
              unit_amount: serviceCents,
              product_data: { name: "Service fee", description: SITE_NAME },
            },
          },
        ],
        payment_intent_data: {
          application_fee_amount: commission + serviceCents,
          ...(statement ? { statement_descriptor_suffix: statement } : {}),
        },
        success_url: `${SITE_URL}/app/return?${returnQuery}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${SITE_URL}/app/return?${returnQuery}&cancelled=1`,
      },
      { stripeAccount: sellable.stripe_account_id, idempotencyKey: `stall-cart-${chargeId}` },
    );
    if (!session.url) {
      await expireCharge(chargeId);
      return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId, status: "error", error: "Could not start that payment." };
    }
    const saved = await db
      .from("vendor_charges")
      .update({ stripe_checkout_session_id: session.id })
      .eq("id", chargeId)
      .eq("status", "pending")
      .select("id");
    if (saved.error || !saved.data?.length) {
      await expireCharge(chargeId);
      return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId, status: "error", error: "Could not start that payment." };
    }
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId, status: "pay", url: session.url };
  } catch (err) {
    console.error("cart checkout", err instanceof Error ? err.message : "stripe");
    await expireCharge(chargeId);
    return { vendorSlug: stall.vendorSlug, vendorName: sellable.vendor_name, chargeId, status: "error", error: "Could not start that payment." };
  }
}

export async function listAppPurchases(buyerId: string) {
  const db = service();
  if (!db) return [];
  const { data: purchases } = await db
    .from("purchases")
    .select("id, created_at")
    .eq("buyer_id", buyerId)
    .order("created_at", { ascending: false })
    .limit(40);
  const ids = (purchases ?? []).map((row) => row.id).filter((id): id is string => typeof id === "string");
  if (!ids.length) return [];
  return shapePurchases(ids, purchases ?? []);
}

export async function getAppPurchase(buyerId: string, purchaseId: string) {
  if (!isUuid(purchaseId)) return null;
  const db = service();
  if (!db) return null;
  const { data: purchase } = await db
    .from("purchases")
    .select("id, created_at, buyer_id")
    .eq("id", purchaseId)
    .maybeSingle();
  if (!purchase || purchase.buyer_id !== buyerId) return null;
  const [shaped] = await shapePurchases([purchaseId], [purchase]);
  return shaped ?? null;
}

async function shapePurchases(
  ids: string[],
  purchases: Array<{ id?: string; created_at?: string }>,
) {
  const db = service();
  if (!db) return [];
  const [{ data: orders }, { data: charges }] = await Promise.all([
    db
      .from("orders")
      .select("id, purchase_id, vendor_id, vendor_charge_id, item_name, quantity, charge_cents, status, fulfillment, market_name")
      .in("purchase_id", ids),
    db
      .from("vendor_charges")
      .select("id, purchase_id, vendor_id, status, service_fee_cents, subtotal_cents")
      .in("purchase_id", ids),
  ]);
  const vendorIds = [...new Set((orders ?? []).map((row) => row.vendor_id).filter((id): id is string => typeof id === "string"))];
  const { data: vendors } = vendorIds.length
    ? await db.from("vendors").select("id, name, slug").in("id", vendorIds)
    : { data: [] };
  return purchases.flatMap((purchase) => {
    if (typeof purchase.id !== "string") return [];
    const purchaseOrders = (orders ?? []).filter((row) => row.purchase_id === purchase.id);
    const byVendor = new Map<string, typeof purchaseOrders>();
    for (const order of purchaseOrders) {
      if (typeof order.vendor_id !== "string") continue;
      const list = byVendor.get(order.vendor_id) ?? [];
      list.push(order);
      byVendor.set(order.vendor_id, list);
    }
    const stalls = [...byVendor.entries()].map(([vendorId, lines]) => {
      const vendor = (vendors ?? []).find((item) => item.id === vendorId);
      const charge = (charges ?? []).find((item) => item.purchase_id === purchase.id && item.vendor_id === vendorId && item.status !== "reserved");
      const reserved = (charges ?? []).find((item) => item.purchase_id === purchase.id && item.vendor_id === vendorId && item.status === "reserved");
      return {
        vendorName: typeof vendor?.name === "string" ? vendor.name : "Stall",
        vendorSlug: typeof vendor?.slug === "string" ? vendor.slug : "",
        status: typeof charge?.status === "string" ? charge.status : reserved ? "reserved" : "pending",
        serviceFeeCents: Number(charge?.service_fee_cents ?? 0),
        lines: lines.flatMap((line) => {
          if (typeof line.id !== "string" || typeof line.item_name !== "string") return [];
          return [
            {
              id: line.id,
              name: line.item_name,
              quantity: Number(line.quantity ?? 1),
              priceCents: Number(line.charge_cents ?? 0),
              status: typeof line.status === "string" ? line.status : "pending",
              reserve: line.status === "reserved" || line.status === "cancelled",
              marketName: typeof line.market_name === "string" ? line.market_name : null,
            },
          ];
        }),
      };
    });
    return [{ id: purchase.id, createdAt: purchase.created_at ?? null, stalls }];
  });
}

export async function confirmAppCharge(buyerId: string, purchaseId: string, chargeId: string, sessionId: string) {
  if (!isUuid(purchaseId) || !isUuid(chargeId) || !sessionId.startsWith("cs_")) return { error: "That payment is missing." };
  const db = service();
  const stripe = getStripe();
  if (!db || !stripe) return { error: "Payments are not available yet." };
  const { data: purchase } = await db.from("purchases").select("buyer_id").eq("id", purchaseId).maybeSingle();
  if (purchase?.buyer_id !== buyerId) return { error: "That payment is missing." };
  const { data: charge } = await db
    .from("vendor_charges")
    .select("stripe_account_id, stripe_checkout_session_id")
    .eq("id", chargeId)
    .eq("purchase_id", purchaseId)
    .maybeSingle();
  if (!charge || charge.stripe_checkout_session_id !== sessionId || typeof charge.stripe_account_id !== "string") {
    return { error: "That payment is missing." };
  }
  const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: charge.stripe_account_id });
  await recordStallCartCheckout(session, charge.stripe_account_id);
  return { error: null };
}

export async function cancelAppCharge(buyerId: string, chargeId: string) {
  if (!isUuid(chargeId)) return { error: "That payment is missing." };
  const db = service();
  if (!db) return { error: "Could not cancel that payment." };
  const { data: charge } = await db
    .from("vendor_charges")
    .select("id, purchase_id, status")
    .eq("id", chargeId)
    .maybeSingle();
  if (!charge || typeof charge.purchase_id !== "string") return { error: "That payment is missing." };
  const { data: purchase } = await db.from("purchases").select("buyer_id").eq("id", charge.purchase_id).maybeSingle();
  if (purchase?.buyer_id !== buyerId) return { error: "That payment is missing." };
  if (charge.status !== "pending") return { error: null };
  await db.from("orders").update({ status: "expired" }).eq("vendor_charge_id", chargeId).eq("status", "pending");
  await db.from("vendor_charges").update({ status: "expired" }).eq("id", chargeId).eq("status", "pending");
  return { error: null };
}
