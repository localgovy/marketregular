import "server-only";

import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { cartRequestHash, readCartCheckout, type CartCheckoutRequest } from "@/lib/cart-request";
import { reuseWebCartPurchase } from "@/lib/cart-retry";
import { checkoutAllowsVendor, loadCheckoutSettings } from "@/lib/checkout-mode";
import { chunkIds } from "@/lib/data/id-chunks";
import { resolveOffers, type ResolvedOffer } from "@/lib/offers";
import { pickupCode } from "@/lib/order-link";
import type { CartConflict } from "@/lib/cart";
import {
  cardStatementParts,
  commissionCents,
  INTERNET_AGREEMENT_CENTS,
  scheduleForOverride,
  serviceFeeCents,
  type FeeOverride,
  type FeeSchedule,
} from "@/lib/selling";
import { checkoutExpiresAt } from "@/lib/sale-windows";
import { stallCheckoutOwner } from "@/lib/stall-checkout-binding";
import { getStripe } from "@/lib/stripe";
import { refreshStallCapabilities } from "@/lib/stall-payments";
import { expireCartChargeSession, mailCartReservation, recordStallCartCheckout } from "@/lib/app-cart-payments";
import { createServiceClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vendor-portal";
import { cartCheckoutIdentifier } from "@/lib/cart-checkout-id";

export type { CartConflict };

type QuotedLine = {
  menuItemId: string;
  quantity: number;
  name: string;
  priceCents: number;
  reserve: boolean;
  offer: ResolvedOffer;
  terms: string | null;
};

type QuotedGroup = {
  vendorId: string;
  vendorSlug: string;
  vendorName: string;
  vendorPhone: string | null;
  marketId: string;
  marketSlug: string;
  marketName: string;
  date: string;
  kind: "pickup" | "preorder";
  note: string | null;
  startsAt: string;
  endsAt: string;
  orderBy: string;
  lines: QuotedLine[];
  subtotalCents: number;
  serviceFeeCents: number;
  reserveOnly: boolean;
};

const UNAVAILABLE = "We could not check availability. Your cart is unchanged.";

function service() {
  return createServiceClient();
}

async function feeScheduleFor(vendorId: string): Promise<FeeSchedule> {
  const db = service();
  if (!db) return scheduleForOverride(null);
  const { data, error } = await db
    .from("vendor_fee_overrides")
    .select("intro_bps, standard_bps, flat_cents, intro_until")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (error) throw new Error(UNAVAILABLE);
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

async function termsFor(itemIds: string[]) {
  const db = service();
  const terms = new Map<string, string | null>();
  if (!db || !itemIds.length) return terms;
  for (const slice of chunkIds(itemIds)) {
    const { data, error } = await db.from("published_menus").select("id, offer_terms").in("id", slice);
    if (error) throw new Error(UNAVAILABLE);
    for (const row of data ?? []) {
      if (typeof row.id === "string") terms.set(row.id, typeof row.offer_terms === "string" ? row.offer_terms : null);
    }
  }
  return terms;
}

export async function quoteWebCart(payload: unknown, now = new Date()) {
  const parsed = readCartCheckout(payload);
  if ("error" in parsed) return { error: parsed.error, conflicts: [] as CartConflict[], groups: [] as QuotedGroup[] };
  let offers: Map<string, ResolvedOffer>;
  let settings;
  try {
    settings = await loadCheckoutSettings();
    const ids = parsed.groups.flatMap((group) => group.lines.map((line) => line.menuItemId));
    offers = await resolveOffers(ids, { now });
  } catch {
    return { error: UNAVAILABLE, conflicts: [] as CartConflict[], groups: [] as QuotedGroup[] };
  }
  const terms = await termsFor([...offers.keys()]).catch(() => null);
  if (!terms) return { error: UNAVAILABLE, conflicts: [] as CartConflict[], groups: [] as QuotedGroup[] };

  const conflicts: CartConflict[] = [];
  const groups: QuotedGroup[] = [];

  for (const group of parsed.groups) {
    const lines: QuotedLine[] = [];
    for (const line of group.lines) {
      const offer = offers.get(line.menuItemId);
      if (!offer || offer.vendorSlug !== group.vendorSlug) {
        conflicts.push({ menuItemId: line.menuItemId, name: offer?.name ?? "Item", reason: "gone", priceCents: offer?.priceCents ?? null, dates: [], marketSlug: group.marketSlug, date: group.date, kind: group.kind });
        continue;
      }
      if (!offer.reserve && line.priceCents == null) {
        conflicts.push({
          menuItemId: offer.itemId,
          name: offer.name,
          reason: "price",
          priceCents: offer.priceCents,
          dates: offer.options,
          marketSlug: group.marketSlug,
          date: group.date,
          kind: group.kind,
        });
        continue;
      }
      if (!checkoutAllowsVendor(settings, offer.vendorId) || !offer.cart) {
        conflicts.push({
          menuItemId: offer.itemId,
          name: offer.name,
          reason: "paused",
          priceCents: offer.priceCents,
          dates: offer.options,
          marketSlug: group.marketSlug,
          date: group.date,
          kind: group.kind,
        });
        continue;
      }
      if (!offer.reserve && line.priceCents != null && line.priceCents !== offer.priceCents) {
        conflicts.push({
          menuItemId: offer.itemId,
          name: offer.name,
          reason: "price",
          priceCents: offer.priceCents,
          dates: offer.options,
          marketSlug: group.marketSlug,
          date: group.date,
          kind: group.kind,
        });
        continue;
      }
      const option = offer.options.find((row) => row.marketSlug === group.marketSlug && row.date === group.date && row.kind === group.kind);
      if (!option) {
        conflicts.push({
          menuItemId: offer.itemId,
          name: offer.name,
          reason: offer.options.length ? "date" : "gone",
          priceCents: offer.priceCents,
          dates: offer.options,
          marketSlug: group.marketSlug,
          date: group.date,
          kind: group.kind,
        });
        continue;
      }
      lines.push({
        menuItemId: offer.itemId,
        quantity: line.quantity,
        name: offer.name,
        priceCents: offer.reserve ? 0 : (offer.priceCents ?? 0),
        reserve: offer.reserve,
        offer,
        terms: terms.get(offer.itemId) ?? null,
      });
    }
    if (!lines.length) continue;
    const first = lines[0]!.offer;
    const option = first.options.find((row) => row.marketSlug === group.marketSlug && row.date === group.date && row.kind === group.kind);
    const marketId = first.marketIds[group.marketSlug];
    if (!option || !marketId) {
      for (const line of lines) {
        conflicts.push({ menuItemId: line.menuItemId, name: line.name, reason: "date", priceCents: line.offer.priceCents, dates: line.offer.options, marketSlug: group.marketSlug, date: group.date, kind: group.kind });
      }
      continue;
    }
    const paid = lines.filter((line) => !line.reserve);
    const subtotalCents = paid.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
    if (subtotalCents > INTERNET_AGREEMENT_CENTS && !first.phoneListed) {
      for (const line of lines) {
        conflicts.push({ menuItemId: line.menuItemId, name: line.name, reason: "phone", priceCents: line.offer.priceCents, dates: line.offer.options, marketSlug: group.marketSlug, date: group.date, kind: group.kind });
      }
      continue;
    }
    groups.push({
      vendorId: first.vendorId,
      vendorSlug: group.vendorSlug,
      vendorName: first.vendorName,
      vendorPhone: first.phoneListed ? "listed" : null,
      marketId,
      marketSlug: group.marketSlug,
      marketName: option.marketName,
      date: group.date,
      kind: group.kind,
      note: group.note,
      startsAt: option.startsAt,
      endsAt: option.endsAt,
      orderBy: option.orderBy,
      lines,
      subtotalCents,
      serviceFeeCents: paid.length ? serviceFeeCents(subtotalCents) : 0,
      reserveOnly: paid.length === 0,
    });
  }

  if (conflicts.length) return { error: "Something in the cart changed.", conflicts, groups };
  if (!groups.length) return { error: "Add something to the cart first.", conflicts, groups };
  return { error: null, conflicts, groups, request: parsed };
}

export async function startWebCart(input: {
  payload: unknown;
  buyerId: string | null;
  quoted?: Awaited<ReturnType<typeof quoteWebCart>>;
}) {
  const parsed = readCartCheckout(input.payload);
  if ("error" in parsed) {
    return { error: parsed.error, conflicts: [] as CartConflict[], purchaseId: null };
  }
  const db = service();
  if (!db) return { error: "Payments are not available yet.", conflicts: [], purchaseId: null };
  const existing = await db
    .from("purchases")
    .select("id, buyer_id, guest_email")
    .eq("attempt_id", parsed.attemptId)
    .maybeSingle();
  if (existing.error) return { error: UNAVAILABLE, conflicts: [], purchaseId: null };
  if (existing.data?.id) {
    const reused = reuseWebCartPurchase({
      existing: {
        id: existing.data.id as string,
        buyer_id: typeof existing.data.buyer_id === "string" ? existing.data.buyer_id : null,
        guest_email: typeof existing.data.guest_email === "string" ? existing.data.guest_email : null,
      },
      buyerId: input.buyerId,
      guestEmail: parsed.email,
    });
    if ("error" in reused) {
      return { error: reused.error, conflicts: [], purchaseId: null };
    }
    return { error: null, conflicts: [], purchaseId: reused.purchaseId };
  }
  const quoted = input.quoted ?? await quoteWebCart(input.payload);
  if (quoted.error || !quoted.request) {
    return { error: quoted.error ?? "Could not start checkout.", conflicts: quoted.conflicts, purchaseId: null };
  }
  const request = quoted.request;
  const hash = cartRequestHash(request);

  const groups = [];
  for (const group of quoted.groups) {
    const reserved = group.lines.filter((line) => line.reserve);
    const cards = group.lines.filter((line) => !line.reserve);
    const pickupGroupId = crypto.randomUUID();
    const code = pickupCode();
    if (reserved.length) {
      groups.push(await groupPayload(request, {
        ...group,
        lines: reserved,
        reserveOnly: true,
        subtotalCents: 0,
        serviceFeeCents: 0,
      }, pickupGroupId, code));
    }
    if (cards.length) {
      const paidSubtotal = cards.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
      groups.push(await groupPayload(request, {
        ...group,
        lines: cards,
        reserveOnly: false,
        subtotalCents: paidSubtotal,
        serviceFeeCents: serviceFeeCents(paidSubtotal),
      }, pickupGroupId, code));
    }
  }
  const created = await db.rpc("create_web_purchase", {
    p_purchase: {
      buyer_id: input.buyerId,
      guest_email: request.email,
      pickup_name: request.pickupName,
      attempt_id: request.attemptId,
      request_hash: hash,
    },
    p_groups: groups,
  });
  if (created.error || !created.data?.[0]?.out_purchase_id) {
    const message = created.error?.message ?? "";
    if (message.includes("attempt_conflict")) {
      return { error: "This checkout changed. Refresh and try again.", conflicts: [], purchaseId: null };
    }
    if (message.includes("seller_changed")) {
      return { error: "This vendor cannot take that order yet.", conflicts: [], purchaseId: null };
    }
    return { error: "Could not start that purchase.", conflicts: [], purchaseId: null };
  }
  const purchaseId = created.data[0].out_purchase_id as string;
  if (created.data[0].out_created) {
    const reserved = await db.from("vendor_charges").select("id").eq("purchase_id", purchaseId).eq("status", "reserved");
    if (reserved.error) throw new Error("reservation could not be read");
    for (const row of reserved.data ?? []) {
      if (typeof row.id === "string") await mailCartReservation(row.id);
    }
  }
  return { error: null, conflicts: [], purchaseId };
}

async function groupPayload(
  request: CartCheckoutRequest,
  group: QuotedGroup,
  pickupGroupId: string,
  code: string,
) {
  const schedule = group.reserveOnly ? { commissionBps: 0, flatCents: 0 } : await feeScheduleFor(group.vendorId);
  const commission = group.reserveOnly ? 0 : commissionCents(group.subtotalCents, schedule);
  return {
    vendor_id: group.vendorId,
    seller_user_id: group.lines[0]!.offer.sellerUserId,
    market_id: group.marketId,
    market_name: group.marketName,
    pickup_on: group.date,
    pickup_starts_at: group.startsAt,
    pickup_ends_at: group.endsAt,
    order_by: group.orderBy,
    pickup_code: code,
    pickup_group_id: pickupGroupId,
    fulfillment: group.kind,
    fulfillment_note: group.note,
    status: group.reserveOnly ? "reserved" : "pending",
    subtotal_cents: group.subtotalCents,
    service_fee_cents: group.serviceFeeCents,
    commission_cents: commission,
    commission_bps: schedule.commissionBps,
    flat_fee_cents: schedule.flatCents,
    stripe_account_id: group.lines[0]?.offer.accountId || null,
    lines: group.lines.map((line) => ({
      menu_item_id: line.menuItemId,
      item_name: line.name,
      unit_price_cents: line.priceCents,
      quantity: line.quantity,
      charge_cents: line.priceCents * line.quantity,
      terms_snapshot: line.terms,
    })),
  };
}

export async function payWebCharge(input: {
  purchaseId: string;
  chargeId: string;
  buyerId: string | null;
  access: boolean;
}) {
  void input.buyerId;
  if (!input.access || !isUuid(input.purchaseId) || !isUuid(input.chargeId)) {
    return { status: "error" as const, error: "That payment is missing." as const, url: null };
  }
  const db = service();
  const stripe = getStripe();
  if (!db || !stripe) return { status: "error" as const, error: "Payments are not available yet." as const, url: null };
  const chargeRead = await db.from("vendor_charges").select("*").eq("id", input.chargeId).eq("purchase_id", input.purchaseId).maybeSingle();
  if (chargeRead.error) return { status: "error" as const, error: UNAVAILABLE, url: null };
  const charge = chargeRead.data;
  if (!charge || typeof charge.vendor_id !== "string") return { status: "error" as const, error: "That payment is missing." as const, url: null };
  if (charge.status === "paid") return { status: "paid" as const, error: null, url: null };
  if (charge.status !== "pending" && charge.status !== "expired") {
    return { status: "closed" as const, error: "That payment is no longer open." as const, url: null };
  }

  if (typeof charge.stripe_checkout_session_id === "string" && typeof charge.stripe_account_id === "string") {
    let session;
    try {
      session = await stripe.checkout.sessions.retrieve(
        charge.stripe_checkout_session_id,
        {},
        { stripeAccount: charge.stripe_account_id },
      );
    } catch {
      return { status: "error" as const, error: "Could not start that payment." as const, url: null };
    }
    if (session.payment_status === "paid") {
      await recordStallCartCheckout(session, charge.stripe_account_id);
      return { status: "paid" as const, error: null, url: null };
    }
    if (session.url && session.status === "open") return { status: "redirect" as const, error: null, url: session.url };
    if (session.status === "expired") {
      const released = await db.rpc("release_cart_session", { p_charge_id: charge.id, p_session_id: session.id });
      if (released.error) return { status: "error" as const, error: "Could not start that payment." as const, url: null };
      if (released.data !== true) {
        const again = await db.from("vendor_charges").select("*").eq("id", input.chargeId).eq("purchase_id", input.purchaseId).maybeSingle();
        if (again.error || !again.data) return { status: "error" as const, error: "Could not start that payment." as const, url: null };
        if (again.data.status === "paid") return { status: "paid" as const, error: null, url: null };
        if (typeof again.data.stripe_checkout_session_id === "string" && again.data.stripe_checkout_session_id !== session.id) {
          return payWebCharge(input);
        }
      }
    }
  }

  const retryLater = () => ({ status: "error" as const, error: "Could not start that payment." as const, url: null });
  const paid = () => ({ status: "paid" as const, error: null, url: null });
  const redirect = (url: string) => ({ status: "redirect" as const, error: null, url });

  try {
  const settings = await loadCheckoutSettings();
  if (!checkoutAllowsVendor(settings, charge.vendor_id)) {
    return { status: "closed" as const, error: "Checkout is closed." as const, url: null };
  }

  const linesRead = await db
    .from("orders")
    .select("menu_item_id, unit_price_cents, quantity, item_name")
    .eq("vendor_charge_id", charge.id);
  if (linesRead.error) return { status: "error" as const, error: UNAVAILABLE, url: null };
  const itemIds = (linesRead.data ?? []).flatMap((row) => (typeof row.menu_item_id === "string" ? [row.menu_item_id] : []));
  const offers = await resolveOffers(itemIds);
  let marketSlug = "";
  if (typeof charge.market_id === "string") {
    const market = await db.from("published_markets").select("slug").eq("id", charge.market_id).maybeSingle();
    if (typeof market.data?.slug === "string") marketSlug = market.data.slug;
  }
  const conflicts: CartConflict[] = [];
  for (const row of linesRead.data ?? []) {
    if (typeof row.menu_item_id !== "string") continue;
    const offer = offers.get(row.menu_item_id);
    const date = typeof charge.pickup_on === "string" ? charge.pickup_on : "";
    const kind = charge.fulfillment === "preorder" ? "preorder" as const : "pickup" as const;
    if (!offer || !offer.cart) {
      conflicts.push({ menuItemId: row.menu_item_id, name: offer?.name ?? String(row.item_name ?? "Item"), reason: offer ? "paused" : "gone", priceCents: offer?.priceCents ?? null, dates: offer?.options ?? [], marketSlug, date, kind });
      continue;
    }
    if (!offer.reserve && Number(row.unit_price_cents) !== offer.priceCents) {
      conflicts.push({ menuItemId: offer.itemId, name: offer.name, reason: "price", priceCents: offer.priceCents, dates: offer.options, marketSlug, date, kind });
      continue;
    }
    const option = offer.options.find((item) =>
      item.date === charge.pickup_on && item.kind === charge.fulfillment && (!marketSlug || item.marketSlug === marketSlug),
    );
    if (!option || Date.parse(option.orderBy) <= Date.now()) {
      conflicts.push({ menuItemId: offer.itemId, name: offer.name, reason: "date", priceCents: offer.priceCents, dates: offer.options, marketSlug, date, kind });
    }
  }
  if (conflicts.length) {
    return { status: "changed" as const, error: "Something in the cart changed.", url: null, conflicts };
  }

  const accountId = typeof charge.stripe_account_id === "string" ? charge.stripe_account_id : "";
  const sellerId = accountId ? await stallCheckoutOwner(db, charge.vendor_id, accountId).catch(() => null) : null;
  if (!sellerId) return { status: "error" as const, error: "This vendor cannot take a card yet." as const, url: null };
  const flags = await refreshStallCapabilities(charge.vendor_id, accountId);
  if (!flags?.cardPaymentsActive) {
    return { status: "error" as const, error: "This vendor cannot take a card yet." as const, url: null };
  }

  const expiresAt = checkoutExpiresAt(new Date(), {
    startsAt: String(charge.pickup_starts_at ?? ""),
    endsAt: String(charge.pickup_ends_at ?? ""),
  });
  if (!expiresAt) return { status: "closed" as const, error: "That pickup window is closing." as const, url: null };
  const begun = await db.rpc("begin_cart_payment", { p_charge_id: charge.id, p_expires_at: expiresAt });
  if (begun.error || !begun.data?.[0]) return retryLater();
  if (typeof begun.data[0].session_id === "string" && begun.data[0].session_id) {
    const linked = await stripe.checkout.sessions.retrieve(begun.data[0].session_id, {}, { stripeAccount: accountId });
    if (linked.payment_status === "paid") {
      await recordStallCartCheckout(linked, accountId);
      return paid();
    }
    if (linked.url && linked.status === "open") return redirect(linked.url);
  }
  const attempt = Number(begun.data[0].attempt ?? 1);
  const orders = linesRead.data ?? [];
  const vendor = await db.from("vendors").select("name").eq("id", charge.vendor_id).maybeSingle();
  if (vendor.error) return { status: "error" as const, error: UNAVAILABLE, url: null };
  const vendorName = typeof vendor.data?.name === "string" ? vendor.data.name : "Vendor";
  const statement = cardStatementParts(vendorName)?.suffix;
  const expires = Math.floor(Date.parse(String(begun.data[0].expires_at ?? expiresAt)) / 1000);
  const buyer = await db.from("orders").select("buyer_email").eq("vendor_charge_id", charge.id).limit(1).maybeSingle();

  const createSession = async (attemptNumber: number, expiresUnix: number) =>
    stripe.checkout.sessions.create(
      {
        mode: "payment",
        integration_identifier: cartCheckoutIdentifier(charge.id),
        customer_email: typeof buyer.data?.buyer_email === "string" ? buyer.data.buyer_email : undefined,
        client_reference_id: charge.id,
        expires_at: expiresUnix,
        adaptive_pricing: { enabled: false },
        excluded_payment_method_types: ["acss_debit", "affirm", "afterpay_clearpay", "klarna", "customer_balance"],
        automatic_tax: { enabled: false },
        custom_text: { submit: { message: `This pays ${vendorName.slice(0, 80)}.` } },
        metadata: {
          kind: "stall_cart_charge",
          vendor_charge_id: charge.id,
          vendor_id: charge.vendor_id,
          payment_attempt: String(attemptNumber),
        },
        line_items: [
          ...orders.map((item) => ({
            quantity: Number(item.quantity ?? 1),
            price_data: {
              currency: "cad",
              unit_amount: Number(item.unit_price_cents ?? 0),
              product_data: { name: String(item.item_name ?? "Item").slice(0, 120), description: vendorName.slice(0, 200) },
            },
          })),
          {
            quantity: 1,
            price_data: {
              currency: "cad",
              unit_amount: Number(charge.service_fee_cents ?? 0),
              product_data: { name: "Service fee", description: SITE_NAME },
            },
          },
        ],
        payment_intent_data: {
          application_fee_amount: Number(charge.commission_cents ?? 0) + Number(charge.service_fee_cents ?? 0),
          ...(statement ? { statement_descriptor_suffix: statement } : {}),
        },
        success_url: `${SITE_URL}/orders/${input.purchaseId}?session_id={CHECKOUT_SESSION_ID}&charge=${charge.id}`,
        cancel_url: `${SITE_URL}/orders/${input.purchaseId}?cancelled=1&charge=${charge.id}`,
      },
      { stripeAccount: accountId, idempotencyKey: `web-cart-${charge.id}-${attemptNumber}` },
    );

    const readChargeLink = async () => {
      const row = await db
        .from("vendor_charges")
        .select("status, payment_attempt, stripe_checkout_session_id")
        .eq("id", charge.id)
        .maybeSingle();
      return {
        error: row.error,
        status: typeof row.data?.status === "string" ? row.data.status : "",
        sessionId: typeof row.data?.stripe_checkout_session_id === "string" ? row.data.stripe_checkout_session_id : null,
      };
    };
    const openLinkedSession = async (sessionId: string) => {
      const linked = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: accountId });
      if (linked.payment_status === "paid") {
        await recordStallCartCheckout(linked, accountId);
        return paid();
      }
      if (linked.url && linked.status === "open") return redirect(linked.url);
      return retryLater();
    };
    const freshSession = async (created: { id: string }) =>
      stripe.checkout.sessions.retrieve(created.id, {}, { stripeAccount: accountId });

    let session;
    try {
      session = await freshSession(await createSession(attempt, expires));
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      const code = err && typeof err === "object" && "code" in err ? String(err.code) : "";
      if (message.includes("same parameters") || code === "idempotency_error") {
        const abandoned = await db.rpc("abandon_cart_payment", { p_charge_id: charge.id, p_attempt: attempt });
        if (abandoned.error || abandoned.data !== true) return retryLater();
        const nextExpiry = checkoutExpiresAt(new Date(), {
          startsAt: String(charge.pickup_starts_at ?? ""),
          endsAt: String(charge.pickup_ends_at ?? ""),
        });
        if (!nextExpiry) return { status: "closed" as const, error: "That pickup window is closing." as const, url: null };
        const again = await db.rpc("begin_cart_payment", { p_charge_id: charge.id, p_expires_at: nextExpiry });
        if (again.error || !again.data?.[0]) return retryLater();
        session = await freshSession(await createSession(
          Number(again.data[0].attempt ?? attempt + 1),
          Math.floor(Date.parse(String(again.data[0].expires_at ?? nextExpiry)) / 1000),
        ));
      } else if (code === "idempotency_key_in_use" || message.includes("in progress")) {
        const now = await readChargeLink();
        if (now.sessionId) return openLinkedSession(now.sessionId);
        return retryLater();
      } else {
        throw err;
      }
    }
    if (session.status !== "open") {
      if (session.payment_status === "paid") {
        await recordStallCartCheckout(session, accountId);
        return paid();
      }
      if (session.status === "expired" || session.status === "complete") {
        const abandoned = await db.rpc("abandon_cart_payment", { p_charge_id: charge.id, p_attempt: attempt });
        if (abandoned.error || abandoned.data !== true) {
          const released = await db.rpc("release_cart_session", { p_charge_id: charge.id, p_session_id: session.id });
          if (released.error || released.data !== true) return retryLater();
        }
        const nextExpiry = checkoutExpiresAt(new Date(), {
          startsAt: String(charge.pickup_starts_at ?? ""),
          endsAt: String(charge.pickup_ends_at ?? ""),
        });
        if (!nextExpiry) return { status: "closed" as const, error: "That pickup window is closing." as const, url: null };
        const again = await db.rpc("begin_cart_payment", { p_charge_id: charge.id, p_expires_at: nextExpiry });
        if (again.error || !again.data?.[0]) return retryLater();
        session = await freshSession(await createSession(
          Number(again.data[0].attempt ?? attempt + 1),
          Math.floor(Date.parse(String(again.data[0].expires_at ?? nextExpiry)) / 1000),
        ));
      }
    }
    if (!session.url || session.status !== "open") return retryLater();
    if (await stallCheckoutOwner(db, charge.vendor_id, accountId) !== sellerId) {
      const now = await readChargeLink();
      if (now.sessionId !== session.id) await expireCartChargeSession(charge.id, session.id);
      return { status: "error" as const, error: "This vendor cannot take a card yet." as const, url: null };
    }
    const saved = await db
      .from("vendor_charges")
      .update({ stripe_checkout_session_id: session.id })
      .eq("id", charge.id)
      .eq("status", "pending")
      .eq("payment_attempt", Number(session.metadata?.payment_attempt ?? attempt))
      .is("stripe_checkout_session_id", null)
      .select("id");
    if (!saved.error && saved.data?.length) return redirect(session.url);
    const now = await readChargeLink();
    if (saved.error || now.error) return retryLater();
    if (now.status === "paid") return paid();
    if (now.sessionId === session.id) return redirect(session.url);
    if (now.sessionId) return openLinkedSession(now.sessionId);
    await expireCartChargeSession(charge.id, session.id);
    return retryLater();
  } catch (err) {
    console.error("web cart checkout", err instanceof Error ? err.message : "stripe");
    return retryLater();
  }
}

export async function confirmWebCharge(purchaseId: string, chargeId: string, sessionId: string) {
  const db = service();
  const stripe = getStripe();
  if (!db || !stripe || !sessionId.startsWith("cs_")) return;
  const { data: charge, error } = await db
    .from("vendor_charges")
    .select("stripe_account_id, stripe_checkout_session_id")
    .eq("id", chargeId)
    .eq("purchase_id", purchaseId)
    .maybeSingle();
  if (error || !charge || charge.stripe_checkout_session_id !== sessionId || typeof charge.stripe_account_id !== "string") return;
  const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: charge.stripe_account_id });
  await recordStallCartCheckout(session, charge.stripe_account_id);
}

export async function confirmWebCartCharge(vendorId: string, chargeId: string, userId: string) {
  const { confirmVendorOrder } = await import("@/lib/vendor-orders");
  return confirmVendorOrder({ vendorId, chargeId, userId });
}

export async function loadWebPurchase(purchaseId: string) {
  const db = service();
  if (!db || !isUuid(purchaseId)) return null;
  const purchase = await db
    .from("purchases")
    .select("id, buyer_id, guest_email, pickup_name, link_version, created_at, source")
    .eq("id", purchaseId)
    .maybeSingle();
  if (purchase.error || !purchase.data) return null;
  const [{ data: charges, error: chargeError }, { data: orders, error: orderError }] = await Promise.all([
    db.from("vendor_charges").select("*").eq("purchase_id", purchaseId).order("created_at"),
    db.from("orders").select("*").eq("purchase_id", purchaseId).order("created_at"),
  ]);
  if (chargeError || orderError) throw new Error("order could not be read");
  const vendorIds = [...new Set((charges ?? []).map((row) => row.vendor_id).filter((id): id is string => typeof id === "string"))];
  const marketIds = [...new Set((charges ?? []).map((row) => row.market_id).filter((id): id is string => typeof id === "string"))];
  const [{ data: vendors }, { data: markets }] = await Promise.all([
    vendorIds.length ? db.from("vendors").select("id, name, slug, phone, email").in("id", vendorIds) : Promise.resolve({ data: [] }),
    marketIds.length ? db.from("markets").select("id, name, slug, address, city").in("id", marketIds) : Promise.resolve({ data: [] }),
  ]);
  return { purchase: purchase.data, charges: charges ?? [], orders: orders ?? [], vendors: vendors ?? [], markets: markets ?? [] };
}
