import "server-only";

import { after } from "next/server";
import type Stripe from "stripe";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { checkoutSiteOrigin } from "@/lib/site-host";
import { expirePublishedDirectory } from "@/lib/revalidate-directory";
import {
  applicationFeeCents,
  applicationFeeRefundCents,
  canadianPhone,
  cardStatementParts,
  checkoutAmountMatches,
  checkoutTotalCents,
  CONFIRM_REMINDER_MS,
  confirmationDeadline,
  confirmationExpired,
  confirmReminderDue,
  feeAfterRefund,
  feeCreditAfterReturn,
  futurePickupStart,
  ledgerFee,
  introUntilFromFirstPaid,
  itemRefundedCents,
  pickupCloseInstant,
  pickupCounted,
  platformFeeBinds,
  returnedCents,
  sameDayPickupStart,
  serviceFeeRefunded,
  scheduleForOverride,
  serviceFeeCents,
  shopperCancelAllowed,
  shopperNoShowAllowed,
  stallCheckoutBinds,
  stallExpireBinds,
  stallMailTo,
  stallOrderOwnedBy,
  stallProductDescription,
  sweepVendorFilter,
  torontoDate,
  VENDOR_SALES_OPEN,
  type CheckoutDetails,
  type FeeOverride,
  type FeeSchedule,
} from "@/lib/selling";
import { capabilityFlags, CONNECT_PREVIEW_API_VERSION, getStripe, integrationIdentifier } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/admin";
import { menuItemPhotoUrl, publishedMenuSelectMissingPhoto } from "@/lib/menu-item-photo-url";
import { sendOrderMail } from "@/lib/order-mail";
import { reservesAtStall } from "@/lib/product-hits";
import { portalListingHref } from "@/lib/vendor-portal";
import { applyCartChargeReturn, cartLineRefundCents, clearCartDispute, markCartDispute } from "@/lib/app-cart-payments";

type OrderRow = {
  id: string;
  buyer_id: string | null;
  vendor_id: string;
  item_name: string;
  unit_price_cents: number;
  quantity: number;
  charge_cents: number;
  fulfillment: string;
  fulfillment_note: string | null;
  pickup_name: string | null;
  market_name: string | null;
  delivery_name: string | null;
  delivery_line1: string | null;
  delivery_city: string | null;
  delivery_region: string | null;
  delivery_postal: string | null;
  terms_snapshot: string | null;
  buyer_email: string | null;
  status: string;
  refunded_cents: number;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  paid_at: string | null;
  service_fee_cents: number;
  service_fee_refunded: boolean;
  commission_cents: number;
  commission_bps: number;
  flat_fee_cents: number;
  ready_at: string | null;
  confirmed_at: string | null;
  declined_at: string | null;
  picked_up_at: string | null;
  pickup_starts_at: string | null;
  pickup_ends_at: string | null;
  refund_cause: "shopper" | "vendor" | null;
  created_at: string | null;
  disputed_at: string | null;
  stripe_account_id: string | null;
  seller_user_id: string | null;
  vendor_charge_id: string | null;
};

function checkoutOrigin() {
  return checkoutSiteOrigin(SITE_URL);
}

function service() {
  return createServiceClient();
}

function intentId(value: Stripe.Checkout.Session["payment_intent"]) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

function paidStatus(chargeCents: number, refundedCents: number) {
  if (refundedCents >= chargeCents) return "refunded";
  if (refundedCents > 0) return "partially_refunded";
  return "paid";
}

async function vendorSlug(vendorId: string) {
  const db = service();
  if (!db) return null;
  const { data } = await db.from("vendors").select("slug").eq("id", vendorId).maybeSingle();
  return typeof data?.slug === "string" ? data.slug : null;
}

function refreshDirectoryLater(paths: string[]) {
  const extra = paths.filter((path) => path.length > 0);
  after(() => {
    expirePublishedDirectory(extra);
  });
}

function checkoutEmail(session: Stripe.Checkout.Session) {
  const email = session.customer_details?.email?.trim();
  if (!email || email.length > 320) return null;
  return email;
}

function paymentIntentId(value: string | Stripe.PaymentIntent | null | undefined) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export async function refreshStallCapabilities(vendorId: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return null;
  const { data: row } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, card_payments_active, payouts_active")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (!row || typeof row.stripe_account_id !== "string") return null;
  const accountId = row.stripe_account_id;
  const account = await stripe.v2.core.accounts.retrieve(
    accountId,
    { include: ["configuration.merchant"] },
    { apiVersion: CONNECT_PREVIEW_API_VERSION },
  );
  const flags = capabilityFlags(account);
  const changed =
    flags.cardPaymentsActive !== row.card_payments_active ||
    flags.payoutsActive !== row.payouts_active;
  if (changed) {
    await db
      .from("vendor_stripe_accounts")
      .update({
        card_payments_active: flags.cardPaymentsActive,
        payouts_active: flags.payoutsActive,
        updated_at: new Date().toISOString(),
      })
      .eq("vendor_id", vendorId);
    const slug = await vendorSlug(vendorId);
    // Revalidation cannot run during render. The stall editor calls this while rendering.
    refreshDirectoryLater([`/vendor/${vendorId}`, slug ? `/vendors/${slug}` : ""]);
  }
  return flags;
}

async function saveStallAccount(
  vendorId: string,
  accountId: string,
  ownerUserId: string,
  flags: { cardPaymentsActive: boolean; payoutsActive: boolean },
) {
  const db = service();
  if (!db) return { error: "Payments are not available yet." as const };
  const { error } = await db.from("vendor_stripe_accounts").insert({
    vendor_id: vendorId,
    stripe_account_id: accountId,
    owner_user_id: ownerUserId,
    card_payments_active: flags.cardPaymentsActive,
    payouts_active: flags.payoutsActive,
  });
  if (!error) return { error: null };
  const { data: raced } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, owner_user_id")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (raced?.owner_user_id === ownerUserId && typeof raced.stripe_account_id === "string") {
    return { error: null };
  }
  console.error("vendor account save", error.code);
  return { error: "Could not save the payment account." as const };
}

export async function createStallAccount(input: {
  vendorId: string;
  userId: string;
  displayName: string;
  email: string;
  supportEmail?: string | null;
  phone?: string | null;
  website?: string | null;
  slug?: string | null;
  categories?: (string | null)[];
}) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return { error: "Payments are not available yet." as const, accountId: null };
  const { data: vendor } = await db
    .from("vendors")
    .select("claimed_by")
    .eq("id", input.vendorId)
    .maybeSingle();
  if (vendor?.claimed_by !== input.userId) {
    return { error: "That vendor is not yours." as const, accountId: null };
  }
  const { data: existing } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, owner_user_id")
    .eq("vendor_id", input.vendorId)
    .maybeSingle();
  if (
    typeof existing?.stripe_account_id === "string" &&
    existing.owner_user_id === input.userId
  ) {
    await prefillStallAccount(existing.stripe_account_id, input);
    return { error: null, accountId: existing.stripe_account_id };
  }
  if (existing) {
    const { count, error } = await db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("vendor_id", input.vendorId)
      .in("status", ["paid", "reserved", "partially_refunded"]);
    if (error || (count ?? 0) > 0) {
      return { error: "This vendor already has orders on its payment account." as const, accountId: null };
    }
    await db.from("vendor_stripe_accounts").delete().eq("vendor_id", input.vendorId);
  }

  // The idempotency key retries the account this owner created. Ownership lives
  // on vendor_stripe_accounts, not on metadata the stall could edit.
  const statement = cardStatementParts(input.displayName);
  const publishedSupport = input.supportEmail?.trim() ?? "";
  const support = publishedSupport.includes("@") ? { email: publishedSupport } : null;
  const accountParams = {
    display_name: input.displayName.slice(0, 200),
    contact_email: input.email,
    dashboard: "express" as const,
    identity: { country: "ca" as const },
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { requested: true as const },
        },
        ...(statement
          ? { statement_descriptor: { descriptor: statement.descriptor, prefix: statement.prefix } }
          : {}),
        ...(support ? { support } : {}),
      },
    },
    defaults: {
      currency: "cad" as const,
      locales: ["en-CA" as const],
      responsibilities: {
        fees_collector: "stripe" as const,
        losses_collector: "stripe" as const,
      },
    },
    metadata: { vendor_id: input.vendorId, owner_user_id: input.userId },
    include: ["configuration.merchant" as const],
  };
  const accountOptions = {
    idempotencyKey: `stall-account-${input.vendorId}-${input.userId}`,
    apiVersion: CONNECT_PREVIEW_API_VERSION,
  };
  let account;
  try {
    account = await stripe.v2.core.accounts.create(accountParams, accountOptions);
  } catch (err) {
    const status =
      err && typeof err === "object" && "statusCode" in err ? Number(err.statusCode) : 0;
    if (status < 400 || status >= 500) throw err;
    account = await stripe.v2.core.accounts.create(
      {
        ...accountParams,
        configuration: {
          merchant: {
            capabilities: { card_payments: { requested: true } },
          },
        },
      },
      {
        idempotencyKey: `stall-account-${input.vendorId}-${input.userId}-plain`,
        apiVersion: CONNECT_PREVIEW_API_VERSION,
      },
    );
  }
  const flags = capabilityFlags(account);
  const saved = await saveStallAccount(input.vendorId, account.id, input.userId, flags);
  if (saved.error) return { error: saved.error, accountId: null };
  await prefillStallAccount(account.id, input);
  await prefillStallProfile(account.id, input);
  return { error: null, accountId: account.id };
}

/** New accounts only, so it never overwrites what the vendor entered with Stripe. */
async function prefillStallProfile(
  accountId: string,
  input: {
    displayName: string;
    website?: string | null;
    slug?: string | null;
    categories?: (string | null)[];
  },
) {
  const stripe = getStripe();
  if (!stripe) return;
  const site = input.website ? portalListingHref(input.website) : null;
  const listing = input.slug ? `${SITE_URL}/vendors/${input.slug}` : null;
  const businessUrl = [site, listing].find(
    (href): href is string => typeof href === "string" && href.startsWith("https://"),
  );
  const name = input.displayName.trim().slice(0, 100);
  try {
    await stripe.v2.core.accounts.update(
      accountId,
      {
        defaults: {
          profile: {
            ...(businessUrl ? { business_url: businessUrl } : {}),
            ...(name ? { doing_business_as: name } : {}),
            product_description: stallProductDescription(name, input.categories ?? []),
          },
        },
      },
      { apiVersion: CONNECT_PREVIEW_API_VERSION },
    );
  } catch (err) {
    console.error("vendor account profile", err instanceof Error ? err.message : "stripe");
  }
}

async function prefillStallAccount(
  accountId: string,
  input: {
    displayName: string;
    supportEmail?: string | null;
    phone?: string | null;
    website?: string | null;
  },
) {
  const stripe = getStripe();
  if (!stripe) return;
  const phone = canadianPhone(input.phone);
  const site = input.website ? portalListingHref(input.website) : null;
  const url = typeof site === "string" && site.startsWith("https://") ? site : null;
  const statement = cardStatementParts(input.displayName);
  const publishedSupport = input.supportEmail?.trim() ?? "";
  const supportEmail = publishedSupport.includes("@") ? publishedSupport : null;
  const displayName = input.displayName.trim().slice(0, 200);
  if (!phone && !url && !statement && !supportEmail && !displayName) return;
  try {
    await stripe.v2.core.accounts.update(
      accountId,
      {
        ...(displayName ? { display_name: displayName } : {}),
        ...(phone ? { contact_phone: phone } : {}),
        configuration: {
          merchant: {
            ...(statement
              ? { statement_descriptor: { descriptor: statement.descriptor, prefix: statement.prefix } }
              : {}),
            ...(supportEmail || phone || url
              ? {
                  support: {
                    ...(supportEmail ? { email: supportEmail } : {}),
                    ...(phone ? { phone } : {}),
                    ...(url ? { url } : {}),
                  },
                }
              : {}),
          },
        },
      },
      { apiVersion: CONNECT_PREVIEW_API_VERSION },
    );
  } catch (err) {
    console.error("vendor account prefill", err instanceof Error ? err.message : "stripe");
  }
}

/** Copy the public stall listing onto Stripe after the owner saves the profile. */
export async function syncStallPublicProfile(input: {
  vendorId: string;
  userId: string;
  displayName: string;
  supportEmail?: string | null;
  phone?: string | null;
  website?: string | null;
}) {
  const db = service();
  if (!db) return;
  const { data } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, owner_user_id")
    .eq("vendor_id", input.vendorId)
    .eq("owner_user_id", input.userId)
    .maybeSingle();
  if (typeof data?.stripe_account_id !== "string" || data.owner_user_id !== input.userId) return;
  await prefillStallAccount(data.stripe_account_id, input);
}

export async function createAccountSession(vendorId: string, userId: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return null;
  const { data } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, owner_user_id")
    .eq("vendor_id", vendorId)
    .eq("owner_user_id", userId)
    .maybeSingle();
  const accountId = data?.stripe_account_id;
  if (typeof accountId !== "string") return null;
  const session = await stripe.accountSessions.create(
    {
      account: accountId,
      components: {
        account_onboarding: { enabled: true },
        notification_banner: { enabled: true },
        account_management: { enabled: true },
        payments: { enabled: true },
        payouts: { enabled: true },
      },
    },
    { apiVersion: CONNECT_PREVIEW_API_VERSION },
  );
  return session.client_secret;
}

export async function createStallDashboardLink(vendorId: string, userId: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return { error: "Payments are not available yet." as const, url: null };
  const { data } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, owner_user_id")
    .eq("vendor_id", vendorId)
    .eq("owner_user_id", userId)
    .maybeSingle();
  const accountId = data?.stripe_account_id;
  if (typeof accountId !== "string") return { error: "Set up payments first." as const, url: null };
  try {
    const link = await stripe.accounts.createLoginLink(accountId);
    if (!link.url) return { error: "Could not open the vendor dashboard." as const, url: null };
    return { error: null, url: link.url };
  } catch (err) {
    console.error("vendor dashboard", err instanceof Error ? err.message : "stripe");
    return { error: "Could not open the vendor dashboard." as const, url: null };
  }
}

async function stallAccountId(vendorId: string) {
  const db = service();
  if (!db) return null;
  const { data } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  return typeof data?.stripe_account_id === "string" ? data.stripe_account_id : null;
}

/** True only when the lookup worked and the row is not there. */
async function orderGone(id: string) {
  const db = service();
  if (!db) return false;
  const { data, error } = await db.from("orders").select("id").eq("id", id).maybeSingle();
  return !error && !data;
}

async function loadOrder(id: string) {
  const db = service();
  if (!db) return null;
  const { data } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const order = data as OrderRow;
  order.service_fee_cents = Number(order.service_fee_cents ?? 0);
  order.service_fee_refunded = order.service_fee_refunded === true;
  order.commission_cents = Number(order.commission_cents ?? 0);
  order.commission_bps = Number(order.commission_bps ?? 400);
  order.flat_fee_cents = Number(order.flat_fee_cents ?? 0);
  order.ready_at = order.ready_at ?? null;
  order.confirmed_at = order.confirmed_at ?? null;
  order.declined_at = order.declined_at ?? null;
  order.picked_up_at = order.picked_up_at ?? null;
  order.pickup_starts_at = order.pickup_starts_at ?? null;
  order.pickup_ends_at = order.pickup_ends_at ?? null;
  order.refund_cause = order.refund_cause === "vendor" || order.refund_cause === "shopper" ? order.refund_cause : null;
  order.created_at = order.created_at ?? null;
  order.pickup_name = typeof order.pickup_name === "string" ? order.pickup_name : null;
  order.market_name = typeof order.market_name === "string" ? order.market_name : null;
  order.disputed_at = typeof order.disputed_at === "string" ? order.disputed_at : null;
  order.stripe_account_id = typeof order.stripe_account_id === "string" ? order.stripe_account_id : null;
  order.seller_user_id = typeof order.seller_user_id === "string" ? order.seller_user_id : null;
  order.vendor_charge_id = typeof order.vendor_charge_id === "string" ? order.vendor_charge_id : null;
  return order;
}

async function chargeAccountId(order: OrderRow) {
  if (order.stripe_account_id) return order.stripe_account_id;
  return stallAccountId(order.vendor_id);
}

async function syncFee(order: OrderRow, actualApplicationFeeCents?: number | null) {
  if (order.status === "pending" || order.status === "expired" || order.status === "reserved") return;
  const db = service();
  if (!db) throw new Error("vendor fee was not recorded");
  const parts = feeAfterRefund({
    subtotalCents: order.charge_cents,
    refundedSubtotalCents: order.refunded_cents,
    schedule: {
      commissionBps: order.commission_bps,
      flatCents: order.flat_fee_cents,
    },
    serviceFeeCents: order.service_fee_cents,
    serviceFeeReturned: order.service_fee_refunded,
    retainPlatformFee: order.refund_cause !== "vendor",
  });
  const recorded = ledgerFee(parts, actualApplicationFeeCents);
  const expectedFee = parts.voided
    ? 0
    : parts.commissionCents + parts.flatCents + parts.serviceFeeCents;
  if (
    !parts.voided &&
    typeof actualApplicationFeeCents === "number" &&
    actualApplicationFeeCents !== expectedFee
  ) {
    console.error("vendor application fee mismatch", order.id, expectedFee, actualApplicationFeeCents);
  }
  const { data: existing } = await db
    .from("platform_fees")
    .select("earned_on")
    .eq("order_id", order.id)
    .maybeSingle();
  const earnedOn =
    typeof existing?.earned_on === "string" ? existing.earned_on : torontoDate();
  const row = {
    vendor_id: order.vendor_id,
    order_id: order.id,
    percent_cents: recorded.percentCents,
    flat_cents: recorded.flatCents,
    service_fee_cents: recorded.serviceFeeCents,
    voided: recorded.voided,
    collected_on_charge: true,
    earned_on: earnedOn,
  };
  if (existing) {
    const { error } = await db.from("platform_fees").update(row).eq("order_id", order.id);
    if (error) throw new Error("vendor fee was not recorded");
    return;
  }
  const { error } = await db.from("platform_fees").insert(row);
  if (error && error.code !== "23505") throw new Error("vendor fee was not recorded");
}

export async function recordStallCheckout(
  session: Stripe.Checkout.Session,
  stripeAccount: string | null,
) {
  if (session.metadata?.kind !== "stall_order") return;
  if (session.payment_status !== "paid") return;
  const orderId = session.metadata.order_id;
  if (!orderId) throw new Error("vendor checkout was not recorded");
  const order = await loadOrder(orderId);
  if (!order) {
    if (!(await orderGone(orderId))) throw new Error("vendor checkout was not recorded");
    console.error("vendor checkout for a missing order", orderId);
    return;
  }
  if (
    !checkoutAmountMatches(
      session.currency,
      session.amount_subtotal,
      session.amount_total,
      order.charge_cents + order.service_fee_cents,
    )
  ) {
    throw new Error("vendor checkout amount mismatch");
  }
  const actualFee = await applicationFeeOnCharge(session, stripeAccount);
  const vendorAccount = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
  if (
    !stallCheckoutBinds({
      storedSessionId: order.stripe_checkout_session_id,
      sessionId: session.id,
      eventAccount: stripeAccount,
      vendorAccount,
    })
  ) {
    throw new Error("vendor checkout session mismatch");
  }
  const db = service();
  if (!db) throw new Error("vendor checkout was not recorded");
  const buyerEmail = order.buyer_email ?? checkoutEmail(session);
  const next = paidStatus(order.charge_cents, order.refunded_cents);
  const wasUnpaid = order.status === "pending" || order.status === "expired";
  if (wasUnpaid || order.status === "paid") {
    const { data: updated, error } = await db
      .from("orders")
      .update({
        status: next,
        paid_at: order.paid_at ?? new Date().toISOString(),
        stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: intentId(session.payment_intent) ?? order.stripe_payment_intent_id,
        ...(buyerEmail && !order.buyer_email ? { buyer_email: buyerEmail } : {}),
      })
      .eq("id", order.id)
      .in("status", wasUnpaid ? ["pending", "expired"] : ["paid"])
      .select("id");
    if (error) throw new Error("vendor checkout was not recorded");
    if (wasUnpaid && updated?.length) {
      const paid = await loadOrder(order.id);
      if (!paid) throw new Error("vendor checkout was not recorded");
      await sendPaidOrderMail(paid);
      await syncFee(paid, actualFee);
      await stampIntroWindow(paid);
      const slug = await vendorSlug(order.vendor_id);
      refreshDirectoryLater([slug ? `/vendors/${slug}` : ""]);
      return;
    }
  }
  const fresh = await loadOrder(order.id);
  if (fresh?.paid_at) {
    await syncFee(fresh, actualFee);
    await stampIntroWindow(fresh);
  }
  const slug = await vendorSlug(order.vendor_id);
  refreshDirectoryLater([slug ? `/vendors/${slug}` : ""]);
}

export async function recordPlatformFee(
  session: Stripe.Checkout.Session,
  stripeAccount: string | null,
) {
  if (session.metadata?.kind !== "platform_fee") return;
  if (session.payment_status !== "paid") return;
  const db = service();
  if (!db) return;
  const { data: expected } = await db
    .from("platform_fee_sessions")
    .select("vendor_id, amount_cents, seller_user_id")
    .eq("stripe_checkout_session_id", session.id)
    .maybeSingle();
  const vendorId = session.metadata.vendor_id ?? null;
  const amount = session.amount_total;
  const expectedVendorId = typeof expected?.vendor_id === "string" ? expected.vendor_id : null;
  const expectedAmountCents =
    typeof expected?.amount_cents === "number" ? expected.amount_cents : null;
  if (
    !platformFeeBinds({
      eventAccount: stripeAccount,
      currency: session.currency,
      expectedVendorId,
      expectedAmountCents,
      sessionVendorId: vendorId,
      paidAmountCents: amount,
    }) ||
    !expectedVendorId ||
    expectedAmountCents == null
  ) {
    return;
  }
  const sellerUserId =
    typeof expected?.seller_user_id === "string" ? expected.seller_user_id : null;
  if (!sellerUserId) return;
  const { error } = await db.from("platform_fee_payments").insert({
    vendor_id: expectedVendorId,
    amount_cents: expectedAmountCents,
    stripe_checkout_session_id: session.id,
    seller_user_id: sellerUserId,
  });
  if (error && error.code !== "23505") console.error("vendor fee payment", error.code);
  refreshDirectoryLater([`/vendor/${expectedVendorId}`]);
}

export async function expireStallCheckout(session: Stripe.Checkout.Session) {
  if (session.metadata?.kind !== "stall_order") return;
  const orderId = session.metadata.order_id;
  if (!orderId) return;
  const order = await loadOrder(orderId);
  if (!order || !stallExpireBinds(order.stripe_checkout_session_id, session.id)) return;
  const db = service();
  if (!db) return;
  await db
    .from("orders")
    .update({ status: "expired" })
    .eq("id", orderId)
    .eq("status", "pending")
    .eq("stripe_checkout_session_id", session.id);
}

/** Null means no order matches. A failed lookup throws so Stripe retries. */
async function findOrderForCharge(charge: Stripe.Charge, stripeAccount: string | null) {
  const paymentIntent = paymentIntentId(charge.payment_intent);
  if (!paymentIntent) return null;
  const db = service();
  const stripe = getStripe();
  if (!db || !stripe) throw new Error("vendor order lookup failed");
  const { data, error } = await db
    .from("orders")
    .select("*")
    .eq("stripe_payment_intent_id", paymentIntent)
    .maybeSingle();
  if (error) throw new Error("vendor order lookup failed");
  if (data) {
    const order = data as OrderRow;
    order.stripe_account_id = typeof order.stripe_account_id === "string" ? order.stripe_account_id : null;
    if (!stripeAccount) return order;
    const accountId = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
    return accountId === stripeAccount ? order : null;
  }
  if (!stripeAccount) return null;
  const listed = await stripe.checkout.sessions.list(
    { payment_intent: paymentIntent, limit: 1 },
    { stripeAccount },
  );
  const sessionId = listed.data[0]?.id;
  if (!sessionId) return null;
  const { data: bySession, error: sessionError } = await db
    .from("orders")
    .select("*")
    .eq("stripe_checkout_session_id", sessionId)
    .maybeSingle();
  if (sessionError) throw new Error("vendor order lookup failed");
  if (!bySession) return null;
  const order = bySession as OrderRow;
  order.stripe_account_id = typeof order.stripe_account_id === "string" ? order.stripe_account_id : null;
  const accountId = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
  return accountId === stripeAccount ? order : null;
}

/** What Stripe kept, which can be less than requested when the charge nets less than the fee. */
async function applicationFeeOnCharge(session: Stripe.Checkout.Session, stripeAccount: string | null) {
  const stripe = getStripe();
  const paymentIntent = intentId(session.payment_intent);
  if (!stripe || !paymentIntent) return null;
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent,
    { expand: ["latest_charge"] },
    stripeAccount ? { stripeAccount } : {},
  );
  const requested = typeof intent.application_fee_amount === "number" ? intent.application_fee_amount : null;
  const charge = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const feeId = charge ? applicationFeeId(charge) : null;
  if (!feeId) return requested;
  try {
    const fee = await stripe.applicationFees.retrieve(feeId);
    return fee.amount;
  } catch {
    return requested;
  }
}

async function applyReturnedAmount(order: OrderRow, returned: number, paymentIntent: string | null) {
  const db = service();
  if (!db) return;
  const itemRefunded = itemRefundedCents(order.charge_cents, order.service_fee_cents, returned);
  const refunded = returnedCents(order.charge_cents, order.refunded_cents, itemRefunded);
  const feeReturned = order.service_fee_refunded || serviceFeeRefunded(order.charge_cents, order.service_fee_cents, returned);
  if (
    paymentIntent &&
    order.stripe_payment_intent_id &&
    order.stripe_payment_intent_id !== paymentIntent
  ) {
    return;
  }
  const open = order.status === "pending" || order.status === "expired";
  const status = open ? order.status : paidStatus(order.charge_cents, refunded);
  const patch = {
    refunded_cents: refunded,
    service_fee_refunded: feeReturned,
    status,
    ...(paymentIntent && !order.stripe_payment_intent_id
      ? { stripe_payment_intent_id: paymentIntent }
      : {}),
  };
  const write = db.from("orders").update(patch).eq("id", order.id).lt("refunded_cents", refunded);
  const { data, error } = await (open
    ? write.in("status", ["pending", "expired"])
    : write.in("status", ["paid", "partially_refunded", "refunded", "refund_pending"])
  ).select("id");
  if (error) throw new Error("vendor refund was not recorded");
  if (!data?.length && open) {
    const current = await loadOrder(order.id);
    if (current && current.status !== "pending" && current.status !== "expired") {
      await applyReturnedAmount(current, returned, paymentIntent);
      return;
    }
  }
  const fresh = await loadOrder(order.id);
  if (fresh) await syncFee(fresh);
}

async function applyPlatformFeeReturn(charge: Stripe.Charge, returned: number) {
  const paymentIntent = paymentIntentId(charge.payment_intent);
  if (!paymentIntent || charge.amount <= 0) return;
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return;
  const listed = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
  const session = listed.data[0];
  if (session?.metadata?.kind !== "platform_fee") return;
  if (charge.currency?.toLowerCase() !== "cad") return;
  const { data: payment } = await db
    .from("platform_fee_payments")
    .select("amount_cents")
    .eq("stripe_checkout_session_id", session.id)
    .maybeSingle();
  if (typeof payment?.amount_cents !== "number") {
    throw new Error("vendor fee payment is not recorded yet");
  }
  const next = feeCreditAfterReturn(payment.amount_cents, charge.amount, returned);
  if (next.action === "keep") return;
  if (next.action === "lower") {
    const { error } = await db
      .from("platform_fee_payments")
      .update({ amount_cents: next.amountCents })
      .eq("stripe_checkout_session_id", session.id)
      .gt("amount_cents", next.amountCents);
    if (error) throw new Error("vendor fee credit was not recorded");
  } else {
    const { error } = await db
      .from("platform_fee_payments")
      .delete()
      .eq("stripe_checkout_session_id", session.id);
    if (error) throw new Error("vendor fee credit was not recorded");
  }
  const vendorId = session.metadata.vendor_id;
  if (typeof vendorId === "string") refreshDirectoryLater([`/vendor/${vendorId}`]);
}

function applicationFeeId(charge: Stripe.Charge) {
  if (!charge.application_fee) return null;
  return typeof charge.application_fee === "string" ? charge.application_fee : charge.application_fee.id;
}

function stripeErrorCode(err: unknown) {
  if (err && typeof err === "object" && "code" in err) return String((err as { code?: string }).code);
  return "";
}

function idempotentReplay(err: unknown) {
  if (!err || typeof err !== "object" || !("headers" in err)) return false;
  const headers = (err as { headers?: unknown }).headers;
  if (!headers) return false;
  const value =
    typeof (headers as { get?: (name: string) => string | null }).get === "function"
      ? (headers as { get: (name: string) => string | null }).get("idempotent-replayed")
      : (headers as Record<string, string>)["idempotent-replayed"];
  return String(value ?? "").toLowerCase() === "true";
}

async function createRemainingRefund(
  stripe: NonNullable<ReturnType<typeof getStripe>>,
  paymentIntentId: string,
  accountId: string,
  orderId: string,
) {
  const keys = [`stall-refund-${orderId}`, `stall-refund-${orderId}-retry`];
  let last: unknown;
  for (const [index, idempotencyKey] of keys.entries()) {
    try {
      return await stripe.refunds.create(
        { payment_intent: paymentIntentId },
        { stripeAccount: accountId, idempotencyKey },
      );
    } catch (err) {
      last = err;
      if (stripeErrorCode(err) === "charge_already_refunded" || !idempotentReplay(err) || index === keys.length - 1) {
        throw err;
      }
    }
  }
  throw last;
}

async function refundApplicationFee(
  charge: Stripe.Charge,
  stripeAccount: string | null,
  order: OrderRow,
  returned: number,
) {
  const stripe = getStripe();
  if (!stripe) throw new Error("application fee was not refunded");
  let current = charge;
  if (!applicationFeeId(current)) {
    current = stripeAccount
      ? await stripe.charges.retrieve(charge.id, {}, { stripeAccount })
      : await stripe.charges.retrieve(charge.id);
  }
  const feeId = applicationFeeId(current);
  if (!feeId) throw new Error("application fee was not refunded");
  const fee = await stripe.applicationFees.retrieve(feeId);
  const refundedSubtotal = itemRefundedCents(order.charge_cents, order.service_fee_cents, returned);
  const serviceReturned =
    order.service_fee_refunded || serviceFeeRefunded(order.charge_cents, order.service_fee_cents, returned);
  const refundCents = applicationFeeRefundCents({
    applicationFeeCents: fee.amount,
    alreadyRefundedCents: fee.amount_refunded,
    subtotalCents: order.charge_cents,
    refundedSubtotalCents: refundedSubtotal,
    schedule: { commissionBps: order.commission_bps, flatCents: order.flat_fee_cents },
    serviceFeeCents: order.service_fee_cents,
    serviceFeeReturned: serviceReturned,
    retainPlatformFee: order.refund_cause !== "vendor",
  });
  if (refundCents <= 0) return;
  try {
    await stripe.applicationFees.createRefund(
      feeId,
      { amount: refundCents },
      { idempotencyKey: `app-fee-${charge.id}-${returned}` },
    );
  } catch (err) {
    if (stripeErrorCode(err) === "charge_already_refunded") return;
    throw new Error("application fee was not refunded");
  }
}

async function applyChargeReturn(charge: Stripe.Charge, returned: number, stripeAccount: string | null) {
  if (returned <= 0) return;
  if (charge.currency?.toLowerCase() !== "cad") {
    if (stripeAccount) throw new Error("vendor refund was not recorded");
    return;
  }
  const cartHandled = await applyCartChargeReturn(charge, returned, stripeAccount);
  if (cartHandled) return;
  const order = await findOrderForCharge(charge, stripeAccount);
  if (order) {
    order.charge_cents = Number(order.charge_cents ?? 0);
    order.service_fee_cents = Number(order.service_fee_cents ?? 0);
    order.commission_bps = Number(order.commission_bps ?? 400);
    order.flat_fee_cents = Number(order.flat_fee_cents ?? 0);
    order.service_fee_refunded = order.service_fee_refunded === true;
    await applyReturnedAmount(order, returned, paymentIntentId(charge.payment_intent));
    await refundApplicationFee(charge, stripeAccount, order, returned);
    return;
  }
  if (!stripeAccount) {
    await applyPlatformFeeReturn(charge, returned);
    return;
  }
  console.error("vendor refund for a missing order", charge.id);
}

export async function applyStallRefund(charge: Stripe.Charge, stripeAccount: string | null) {
  await applyChargeReturn(charge, charge.amount_refunded, stripeAccount);
}

export async function applyRefundUpdate(refund: Stripe.Refund, stripeAccount: string | null) {
  if (refund.status !== "succeeded") return;
  const stripe = getStripe();
  if (!stripe) throw new Error("vendor refund was not recorded");
  const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
  if (!chargeId) throw new Error("vendor refund was not recorded");
  const charge = stripeAccount
    ? await stripe.charges.retrieve(chargeId, {}, { stripeAccount })
    : await stripe.charges.retrieve(chargeId);
  await applyStallRefund(charge, stripeAccount);
}

async function disputeCharge(dispute: Stripe.Dispute, stripeAccount: string | null) {
  const stripe = getStripe();
  if (!stripe) throw new Error("dispute was not recorded");
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
  if (!chargeId) throw new Error("dispute was not recorded");
  return stripeAccount
    ? stripe.charges.retrieve(chargeId, {}, { stripeAccount })
    : stripe.charges.retrieve(chargeId);
}

export async function applyOpenDispute(dispute: Stripe.Dispute, stripeAccount: string | null) {
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const charge = await disputeCharge(dispute, stripeAccount);
  const order = await findOrderForCharge(charge, stripeAccount);
  if (!order) {
    const at = dispute.created ? new Date(dispute.created * 1000).toISOString() : new Date().toISOString();
    if (await markCartDispute(charge, stripeAccount, at)) return;
    if (stripeAccount) console.error("dispute for a missing order", charge.id);
    return;
  }
  const { error } = await db
    .from("orders")
    .update({ disputed_at: dispute.created ? new Date(dispute.created * 1000).toISOString() : new Date().toISOString() })
    .eq("id", order.id)
    .is("disputed_at", null);
  if (error) throw new Error("dispute was not recorded");
}

export async function applyLostDispute(dispute: Stripe.Dispute, stripeAccount: string | null) {
  if (dispute.status !== "lost") return;
  const charge = await disputeCharge(dispute, stripeAccount);
  const returned = Math.min(charge.amount, charge.amount_refunded + dispute.amount);
  await applyChargeReturn(charge, returned, stripeAccount);
}

export async function applyClosedDispute(dispute: Stripe.Dispute, stripeAccount: string | null) {
  if (dispute.status === "lost") {
    await applyLostDispute(dispute, stripeAccount);
    return;
  }
  if (dispute.status !== "won" && dispute.status !== "warning_closed") return;
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const charge = await disputeCharge(dispute, stripeAccount);
  const order = await findOrderForCharge(charge, stripeAccount);
  if (!order) {
    if (await clearCartDispute(charge, stripeAccount)) return;
    return;
  }
  const { error } = await db.from("orders").update({ disputed_at: null }).eq("id", order.id);
  if (error) throw new Error("dispute was not recorded");
}

export async function syncAccountEvent(accountId: string) {
  const db = service();
  if (!db) return;
  const { data } = await db
    .from("vendor_stripe_accounts")
    .select("vendor_id")
    .eq("stripe_account_id", accountId)
    .maybeSingle();
  if (typeof data?.vendor_id === "string") await refreshStallCapabilities(data.vendor_id);
}

type Sellable = {
  id: string;
  vendor_id: string;
  name: string;
  price_cents: number;
  offer_delivery: boolean;
  offer_pickup: boolean;
  offer_preorder: boolean;
  offer_terms: string | null;
  can_buy: boolean;
  vendor_name: string;
  vendor_slug: string;
  stripe_account_id: string;
  image_url: string | null;
  product_category: string | null;
  reserve: boolean;
};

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

async function stampIntroWindow(order: OrderRow) {
  const db = service();
  if (!db || !order.paid_at) throw new Error("intro window was not recorded");
  const { error } = await db
    .from("vendor_fee_overrides")
    .update({ intro_until: introUntilFromFirstPaid(new Date(order.paid_at)) })
    .eq("vendor_id", order.vendor_id)
    .is("intro_until", null);
  if (error) throw new Error("intro window was not recorded");
}

export async function loadStallMarkets(vendorId: string) {
  const db = service();
  if (!db) return [];
  const { data: links } = await db.from("published_stalls").select("market_id").eq("vendor_id", vendorId);
  const ids = [
    ...new Set(
      (links ?? [])
        .map((row) => row.market_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  ];
  if (!ids.length) return [];
  const { data: markets } = await db.from("published_markets").select("id, name").in("id", ids);
  return (markets ?? [])
    .flatMap((row) => {
      if (typeof row.id !== "string" || typeof row.name !== "string" || !row.name.trim()) return [];
      return [{ id: row.id, name: row.name.trim() }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

async function marketSessions(vendorId: string, marketId: string | null) {
  if (!marketId) return [];
  const db = service();
  if (!db) return [];
  const { data: linked } = await db
    .from("market_vendors")
    .select("market_id")
    .eq("vendor_id", vendorId)
    .eq("market_id", marketId)
    .maybeSingle();
  if (!linked) return [];
  const { data: sessions } = await db
    .from("market_schedules")
    .select("weekday, opens_at, closes_at, season_start, season_end")
    .eq("market_id", marketId);
  return (sessions ?? []).flatMap((row) => {
    if (typeof row.weekday !== "number" || typeof row.opens_at !== "string" || typeof row.closes_at !== "string") {
      return [];
    }
    return [
      {
        weekday: row.weekday,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
        seasonStart: typeof row.season_start === "string" ? row.season_start : null,
        seasonEnd: typeof row.season_end === "string" ? row.season_end : null,
      },
    ];
  });
}

export async function pickupStartFor(vendorId: string, fulfillment: string, marketId: string | null) {
  if (fulfillment !== "pickup") return null;
  return sameDayPickupStart(new Date(), await marketSessions(vendorId, marketId));
}

export async function pickupEndFor(vendorId: string, marketId: string | null, day = torontoDate()) {
  return pickupCloseInstant(day, await marketSessions(vendorId, marketId));
}

async function ownerEmail(userId: unknown) {
  const db = service();
  if (!db || typeof userId !== "string") return null;
  try {
    const { data } = await db.auth.admin.getUserById(userId);
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

async function orderMailContext(order: OrderRow) {
  const db = service();
  if (!db) return null;
  const { data: vendor } = await db
    .from("vendors")
    .select("name, slug, email, claimed_by")
    .eq("id", order.vendor_id)
    .maybeSingle();
  if (!vendor || typeof vendor.name !== "string" || typeof vendor.slug !== "string") return null;
  const listed = typeof vendor.email === "string" ? vendor.email : null;
  return {
    vendorId: order.vendor_id,
    vendorName: vendor.name,
    vendorSlug: vendor.slug,
    stallEmails: stallMailTo(await ownerEmail(vendor.claimed_by), listed),
    confirmBy: order.confirmed_at ? null : confirmationDeadline(order.paid_at ?? order.created_at),
  };
}

async function sendPaidOrderMail(order: OrderRow) {
  const context = await orderMailContext(order);
  if (!context) return;
  await sendOrderMail({
    kind: "paid",
    order,
    ...context,
  });
}

async function sendReservedOrderMail(order: OrderRow) {
  const context = await orderMailContext(order);
  if (!context) return;
  await sendOrderMail({
    kind: "reserved",
    order,
    ...context,
  });
}

export async function loadSellable(slug: string, itemId: string): Promise<Sellable | null> {
  if (!VENDOR_SALES_OPEN) return null;
  const db = service();
  if (!db) return null;
  const { data: vendor } = await db
    .from("published_vendors")
    .select("id, name, slug")
    .eq("slug", slug)
    .maybeSingle();
  if (!vendor || vendor.slug !== slug) return null;
  const menuColumns =
    "id, vendor_id, name, price_cents, product_category, contains_alcohol, offer_delivery, offer_pickup, offer_preorder, offer_terms, can_buy";
  let itemResult = await db
    .from("published_menus")
    .select(`${menuColumns}, image_url`)
    .eq("id", itemId)
    .eq("vendor_id", vendor.id)
    .maybeSingle();
  if (itemResult.error && publishedMenuSelectMissingPhoto(itemResult.error)) {
    itemResult = await db
      .from("published_menus")
      .select(menuColumns)
      .eq("id", itemId)
      .eq("vendor_id", vendor.id)
      .maybeSingle();
  }
  if (
    itemResult.error &&
    (itemResult.error.message ?? "").toLowerCase().includes("contains_alcohol")
  ) {
    const bare =
      "id, vendor_id, name, price_cents, product_category, offer_delivery, offer_pickup, offer_preorder, offer_terms, can_buy";
    itemResult = await db
      .from("published_menus")
      .select(`${bare}, image_url`)
      .eq("id", itemId)
      .eq("vendor_id", vendor.id)
      .maybeSingle();
    if (itemResult.error && publishedMenuSelectMissingPhoto(itemResult.error)) {
      itemResult = await db
        .from("published_menus")
        .select(bare)
        .eq("id", itemId)
        .eq("vendor_id", vendor.id)
        .maybeSingle();
    }
  }
  const item = itemResult.data;
  if (!item?.can_buy || typeof item.price_cents !== "number") return null;
  const category =
    "product_category" in item && typeof item.product_category === "string" ? item.product_category : null;
  const containsAlcohol = "contains_alcohol" in item && item.contains_alcohol === true;
  const reserve = reservesAtStall(category, containsAlcohol);
  const { data: account } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, card_payments_active")
    .eq("vendor_id", vendor.id)
    .maybeSingle();
  if (!reserve && (!account?.card_payments_active || typeof account.stripe_account_id !== "string")) return null;
  return {
    id: item.id,
    vendor_id: vendor.id,
    name: item.name,
    price_cents: item.price_cents,
    offer_delivery: false,
    offer_pickup: item.offer_pickup,
    offer_preorder: item.offer_preorder,
    offer_terms: item.offer_terms,
    can_buy: true,
    vendor_name: vendor.name,
    vendor_slug: vendor.slug,
    stripe_account_id: typeof account?.stripe_account_id === "string" ? account.stripe_account_id : "",
    image_url: menuItemPhotoUrl(
      "image_url" in item ? item.image_url : null,
      item.id,
    ),
    product_category: category,
    reserve,
  };
}

export async function startStallCheckout(input: {
  sellable: Sellable;
  buyerId: string;
  email: string | null;
  details: CheckoutDetails;
}) {
  const stripe = getStripe();
  const db = service();
  if (!db) return { error: "Payments are not available yet." as const };
  if (input.sellable.reserve) return startReservation(input);
  if (!stripe) return { error: "Payments are not available yet." as const };
  const flags = await refreshStallCapabilities(input.sellable.vendor_id);
  if (!flags?.cardPaymentsActive) return { error: "This vendor cannot take a card yet." as const };

  const { details, sellable, buyerId } = input;
  if (details.fulfillment === "delivery") return { error: "Delivery is not available." as const };
  const chargeCents = sellable.price_cents * details.quantity;
  const schedule = await feeScheduleFor(sellable.vendor_id);
  const serviceCents = serviceFeeCents(chargeCents);
  const feeCents = applicationFeeCents(chargeCents, schedule);
  const percentCents = Math.round((chargeCents * schedule.commissionBps) / 10_000);
  if (feeCents >= checkoutTotalCents(chargeCents)) {
    return { error: "That price is too small for a card payment." as const };
  }
  const { data: owner } = await db
    .from("vendors")
    .select("claimed_by")
    .eq("id", sellable.vendor_id)
    .maybeSingle();
  if (typeof owner?.claimed_by !== "string") {
    return { error: "This vendor cannot take a card yet." as const };
  }

  const { data: inserted, error } = await db
    .from("orders")
    .insert({
      buyer_id: buyerId,
      vendor_id: sellable.vendor_id,
      seller_user_id: owner.claimed_by,
      menu_item_id: sellable.id,
      item_name: sellable.name,
      unit_price_cents: sellable.price_cents,
      quantity: details.quantity,
      charge_cents: chargeCents,
      fulfillment: details.fulfillment,
      fulfillment_note: details.note,
      pickup_name: details.pickupName,
      market_name: details.marketName,
      delivery_name: details.delivery?.name ?? null,
      delivery_line1: details.delivery?.line1 ?? null,
      delivery_city: details.delivery?.city ?? null,
      delivery_region: details.delivery?.region ?? null,
      delivery_postal: details.delivery?.postal ?? null,
      terms_snapshot: sellable.offer_terms,
      buyer_email: input.email,
      status: "pending",
      service_fee_cents: serviceCents,
      commission_cents: percentCents + schedule.flatCents,
      commission_bps: schedule.commissionBps,
      flat_fee_cents: schedule.flatCents,
      pickup_starts_at: await pickupStartFor(sellable.vendor_id, details.fulfillment, details.marketId),
      pickup_ends_at:
        details.fulfillment === "preorder"
          ? null
          : await pickupEndFor(sellable.vendor_id, details.marketId),
      stripe_account_id: sellable.stripe_account_id,
    })
    .select("id")
    .single();
  if (error || !inserted) return { error: "Could not start that order." as const };

  const orderId = inserted.id as string;
  const origin = await checkoutOrigin();
  const statementSuffix = cardStatementParts(sellable.vendor_name)?.suffix;
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        integration_identifier: integrationIdentifier("stall_checkout"),
        customer_email: input.email ?? undefined,
        client_reference_id: orderId,
        // The order, fee, and refund are recorded in CAD. A converted charge would not match.
        adaptive_pricing: { enabled: false },
        // A bank debit or pay-later plan cannot be returned before the pickup window.
        excluded_payment_method_types: [
          "acss_debit",
          "affirm",
          "afterpay_clearpay",
          "klarna",
          "customer_balance",
        ],
        automatic_tax: { enabled: false },
        custom_text: {
          submit: { message: `This pays ${sellable.vendor_name.slice(0, 80)}.` },
        },
        metadata: {
          kind: "stall_order",
          order_id: orderId,
          vendor_id: sellable.vendor_id,
        },
        line_items: [
          {
            quantity: details.quantity,
            price_data: {
              currency: "cad",
              unit_amount: sellable.price_cents,
              product_data: {
                name: sellable.name.slice(0, 120),
                description: sellable.vendor_name.slice(0, 200),
              },
            },
          },
          {
            quantity: 1,
            price_data: {
              currency: "cad",
              unit_amount: serviceCents,
              product_data: {
                name: "Service fee",
                description: SITE_NAME,
              },
            },
          },
        ],
        payment_intent_data: {
          application_fee_amount: feeCents,
          ...(statementSuffix ? { statement_descriptor_suffix: statementSuffix } : {}),
        },
        success_url: `${origin}/vendors/${sellable.vendor_slug}/orders/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/vendors/${sellable.vendor_slug}/buy/${sellable.id}?cancelled=1`,
      },
      {
        stripeAccount: sellable.stripe_account_id,
        idempotencyKey: `stall-order-${orderId}`,
      },
    );
    if (!session.url) {
      await db.from("orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
      return { error: "Could not start that payment." as const };
    }
    const saved = await db
      .from("orders")
      .update({ stripe_checkout_session_id: session.id })
      .eq("id", orderId)
      .eq("status", "pending")
      .select("id");
    if (saved.error || !saved.data?.length) {
      await db.from("orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
      return { error: "Could not start that payment." as const };
    }
    return { error: null, url: session.url };
  } catch (err) {
    console.error("vendor checkout", err instanceof Error ? err.message : "stripe");
    await db.from("orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
    return { error: "Could not start that payment." as const };
  }
}

export async function confirmStallCheckout(input: {
  orderId: string;
  buyerId: string;
  sessionId: string;
}) {
  const stripe = getStripe();
  const db = service();
  const order = await loadOrder(input.orderId);
  if (!order || order.buyer_id !== input.buyerId) return { order: null, confirmFailed: false };
  if (!stripe || !db) return { order, confirmFailed: true };
  const accountId = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
  if (!accountId) return { order, confirmFailed: true };
  try {
    const session = await stripe.checkout.sessions.retrieve(input.sessionId, {}, {
      stripeAccount: accountId,
    });
    if (session.metadata?.order_id !== order.id) return { order, confirmFailed: false };
    await recordStallCheckout(session, accountId);
  } catch (err) {
    console.error("vendor checkout confirm", err instanceof Error ? err.message : "stripe");
    return { order: (await loadOrder(order.id)) ?? order, confirmFailed: true };
  }
  return { order: (await loadOrder(order.id)) ?? order, confirmFailed: false };
}

export async function startFeeCheckout(
  vendorId: string,
  balanceCents: number,
  email: string | null,
  sellerUserId: string,
) {
  void vendorId;
  void balanceCents;
  void email;
  void sellerUserId;
  return { error: "The vendor fee is taken on each paid order." as const, url: null };
}

export async function confirmFeeCheckout(vendorId: string, sessionId: string) {
  const stripe = getStripe();
  if (!stripe) return;
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.vendor_id !== vendorId) return;
  await recordPlatformFee(session, null);
}

async function startReservation(input: {
  sellable: Sellable;
  buyerId: string;
  email: string | null;
  details: CheckoutDetails;
}) {
  const db = service();
  if (!db) return { error: "Payments are not available yet." as const };
  const { details, sellable, buyerId } = input;
  if (details.fulfillment === "delivery") return { error: "Delivery is not available." as const };
  const { data: owner } = await db
    .from("vendors")
    .select("claimed_by")
    .eq("id", sellable.vendor_id)
    .maybeSingle();
  if (typeof owner?.claimed_by !== "string") {
    return { error: "This vendor cannot take a reservation yet." as const };
  }
  const { data: inserted, error } = await db
    .from("orders")
    .insert({
      buyer_id: buyerId,
      vendor_id: sellable.vendor_id,
      seller_user_id: owner.claimed_by,
      menu_item_id: sellable.id,
      item_name: sellable.name,
      unit_price_cents: sellable.price_cents,
      quantity: details.quantity,
      charge_cents: sellable.price_cents * details.quantity,
      fulfillment: details.fulfillment,
      fulfillment_note: details.note,
      pickup_name: details.pickupName,
      market_name: details.marketName,
      terms_snapshot: sellable.offer_terms,
      buyer_email: input.email,
      status: "reserved",
      paid_at: new Date().toISOString(),
      service_fee_cents: 0,
      commission_cents: 0,
      commission_bps: 0,
      flat_fee_cents: 0,
      pickup_starts_at: await pickupStartFor(sellable.vendor_id, details.fulfillment, details.marketId),
      pickup_ends_at:
        details.fulfillment === "preorder"
          ? null
          : await pickupEndFor(sellable.vendor_id, details.marketId),
      stripe_account_id: sellable.stripe_account_id || null,
    })
    .select("id")
    .single();
  if (error || !inserted) return { error: "Could not save that reservation." as const };
  const order = await loadOrder(inserted.id as string);
  if (order) await sendReservedOrderMail(order);
  const origin = await checkoutOrigin();
  return {
    error: null,
    url: `${origin}/vendors/${sellable.vendor_slug}/orders/${inserted.id}`,
    reserved: true as const,
  };
}

async function ownedOrder(vendorId: string, orderId: string, userId: string) {
  const db = service();
  if (!db) return null;
  const { data: vendor } = await db.from("vendors").select("claimed_by").eq("id", vendorId).maybeSingle();
  if (vendor?.claimed_by !== userId) return null;
  const order = await loadOrder(orderId);
  if (!order || !stallOrderOwnedBy(order, vendorId, userId)) return null;
  return order;
}

export async function markOrderReady(vendorId: string, orderId: string, userId: string) {
  const db = service();
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!db || !order) return { error: "That order is not yours." as const };
  if (order.disputed_at) {
    return { error: "This payment is being reviewed. Respond in the payments panel above." as const };
  }
  if (order.status !== "paid" && order.status !== "partially_refunded" && order.status !== "reserved") {
    return { error: "That order is not ready to hand over." as const };
  }
  if (!order.ready_at) {
    const readyAt = new Date().toISOString();
    const { data: ready, error } = await db
      .from("orders")
      .update({ ready_at: readyAt })
      .eq("id", order.id)
      .is("ready_at", null)
      .is("disputed_at", null)
      .select("id");
    if (error) return { error: "Could not mark that order ready." as const };
    if (!ready?.length) {
      const current = await loadOrder(order.id);
      if (current?.disputed_at) {
        return { error: "This payment is being reviewed. Respond in the payments panel above." as const };
      }
      return { error: null };
    }
    const fresh = await loadOrder(order.id);
    if (fresh?.buyer_email) {
      const context = await orderMailContext(fresh);
      if (context) await sendOrderMail({ kind: "ready", order: fresh, ...context });
    }
  }
  return { error: null };
}

export async function setOrderPickupStart(
  vendorId: string,
  orderId: string,
  userId: string,
  raw: string,
) {
  const db = service();
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!db || !order) return { error: "That order is not yours." as const };
  const next = futurePickupStart(raw, new Date(), order.pickup_starts_at);
  if (next.error || !next.starts) return { error: next.error ?? "That pickup time is not allowed." };
  const starts = next.starts;
  if (order.pickup_starts_at && Date.parse(order.pickup_starts_at) === Date.parse(starts)) {
    return { error: null };
  }
  const markets = await loadStallMarkets(vendorId);
  const marketId = markets.find((market) => market.name === order.market_name)?.id ?? null;
  const ends = await pickupEndFor(vendorId, marketId, torontoDate(new Date(starts)));
  const { error } = await db
    .from("orders")
    .update({ pickup_starts_at: starts, pickup_ends_at: ends })
    .eq("id", order.id);
  if (error) return { error: "Could not save the pickup time." as const };
  const fresh = await loadOrder(order.id);
  if (fresh?.buyer_email) {
    const context = await orderMailContext(fresh);
    if (context) await sendOrderMail({ kind: "pickup", order: fresh, ...context });
  }
  return { error: null };
}

async function ensurePaymentIntent(order: OrderRow) {
  if (order.stripe_payment_intent_id) return order;
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db || !order.stripe_checkout_session_id) return order;
  const accountId = await chargeAccountId(order);
  if (!accountId) return order;
  const session = await stripe.checkout.sessions.retrieve(
    order.stripe_checkout_session_id,
    {},
    { stripeAccount: accountId },
  );
  const paymentIntent = intentId(session.payment_intent);
  if (!paymentIntent) return order;
  await db.from("orders").update({ stripe_payment_intent_id: paymentIntent }).eq("id", order.id);
  return (await loadOrder(order.id)) ?? { ...order, stripe_payment_intent_id: paymentIntent };
}

async function sendCancelledOrderMail(order: OrderRow, mail: "cancelled" | "declined" | "refunded" = "cancelled") {
  const context = await orderMailContext(order);
  if (!context) return;
  await sendOrderMail({ kind: mail, order, ...context });
}

const OPEN_DISPUTE = new Set([
  "needs_response",
  "warning_needs_response",
  "under_review",
  "warning_under_review",
]);

export async function reconcileStallPayment(order: OrderRow) {
  const stripe = getStripe();
  const accountId = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
  const paymentIntentId = order.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntentId) return (await loadOrder(order.id)) ?? order;
  if (!["paid", "partially_refunded", "refund_pending"].includes(order.status)) {
    return (await loadOrder(order.id)) ?? order;
  }
  try {
    const intent = await stripe.paymentIntents.retrieve(
      paymentIntentId,
      { expand: ["latest_charge"] },
      { stripeAccount: accountId },
    );
    const charge = intent.latest_charge;
    if (!charge || typeof charge === "string") return (await loadOrder(order.id)) ?? order;
    if (charge.amount_refunded > 0) {
      await applyReturnedAmount(order, charge.amount_refunded, paymentIntentId);
    }
    const disputes = await stripe.disputes.list({ charge: charge.id, limit: 10 }, { stripeAccount: accountId });
    const open = disputes.data.find((dispute) => OPEN_DISPUTE.has(dispute.status));
    const db = service();
    if (db && open) {
      await db
        .from("orders")
        .update({
          disputed_at: new Date(open.created * 1000).toISOString(),
        })
        .eq("id", order.id)
        .is("disputed_at", null);
    } else if (db && order.disputed_at && disputes.data.length > 0 && disputes.data.every((dispute) => dispute.status === "won" || dispute.status === "warning_closed")) {
      await db.from("orders").update({ disputed_at: null }).eq("id", order.id);
    }
    for (const dispute of disputes.data) {
      if (dispute.status === "lost") await applyLostDispute(dispute, accountId);
    }
  } catch (err) {
    console.error("vendor payment reconcile", err instanceof Error ? err.message : "stripe");
  }
  return (await loadOrder(order.id)) ?? order;
}

export async function reconcileBuyerOrder(orderId: string, buyerId: string) {
  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== buyerId) return null;
  return reconcileStallPayment(order);
}

async function refundRecordedFee(order: OrderRow, returned: number) {
  const stripe = getStripe();
  const accountId = await chargeAccountId(order);
  const paymentIntentId = order.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntentId || returned <= 0) return;
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntentId,
    { expand: ["latest_charge"] },
    { stripeAccount: accountId },
  );
  const charge = intent.latest_charge;
  if (!charge || typeof charge === "string") return;
  await refundApplicationFee(charge, accountId, order, returned);
}

async function claimShopperRefund(orderId: string, cause: "shopper" | "vendor" = "shopper") {
  const db = service();
  if (!db) return false;
  const { data, error } = await db
    .from("orders")
    .update({ status: "refund_pending", refund_cause: cause })
    .eq("id", orderId)
    .in("status", ["paid", "partially_refunded"])
    .is("disputed_at", null)
    .select("id");
  if (error) throw new Error("vendor refund was not recorded");
  return Boolean(data?.length);
}

async function releaseShopperRefund(order: OrderRow) {
  const db = service();
  if (!db) return;
  const status = order.refunded_cents > 0 ? "partially_refunded" : "paid";
  await db.from("orders").update({ status }).eq("id", order.id).eq("status", "refund_pending");
}

export async function cancelShopperOrder(orderId: string, buyerId: string) {
  const db = service();
  const loaded = await reconcileBuyerOrder(orderId, buyerId);
  if (!db || !loaded || loaded.buyer_id !== buyerId) return { error: "That order is missing." as const };
  if (loaded.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
  if (
    !shopperCancelAllowed({
      status: loaded.status,
      confirmedAt: loaded.confirmed_at,
      pickedUpAt: loaded.picked_up_at,
      disputedAt: loaded.disputed_at,
    })
  ) {
    return { error: "This order can no longer be cancelled here." as const };
  }
  const current = await loadOrder(loaded.id);
  if (
    !current ||
    !shopperCancelAllowed({
      status: current.status,
      confirmedAt: current.confirmed_at,
      pickedUpAt: current.picked_up_at,
      disputedAt: current.disputed_at,
    })
  ) {
    return { error: "This order can no longer be cancelled here." as const };
  }
  if (current.status === "reserved") return refundHeldOrder(current, "shopper");
  return refundHeldOrder(current, "shopper");
}

async function refundCartPaidOrder(
  order: OrderRow,
  cause: "shopper" | "vendor",
  mail: "cancelled" | "declined" | "refunded",
) {
  const db = service();
  if (!db || !order.vendor_charge_id) return { error: "Could not refund that order." as const };
  if (order.disputed_at) return { error: "This payment is being reviewed." as const };
  if (order.status !== "paid" && order.status !== "partially_refunded") {
    return { error: "That order cannot be refunded." as const };
  }
  const target = await cartLineRefundCents(order.vendor_charge_id, order.id);
  if (!target || target.amount <= 0) return { error: "That payment is not ready to refund." as const };
  const claimed = await claimShopperRefund(order.id, cause);
  if (!claimed) {
    const again = await loadOrder(order.id);
    if (again?.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
    return { error: "That order can no longer be refunded." as const };
  }
  if (cause === "vendor") {
    await db.from("orders").update({ declined_at: new Date().toISOString() }).eq("id", order.id);
  }
  const stripe = getStripe();
  if (!stripe) {
    await releaseShopperRefund(order);
    return { error: "That payment is not ready to refund." as const };
  }
  try {
    const refund = await stripe.refunds.create(
      { payment_intent: target.paymentIntentId, amount: target.amount },
      { stripeAccount: target.accountId, idempotencyKey: `stall-cart-refund-${order.id}` },
    );
    if (refund.status === "pending" || refund.status === "requires_action") {
      return { error: null, message: "The refund is on its way." as const };
    }
    if (refund.status !== "succeeded") {
      await releaseShopperRefund(order);
      return { error: "Could not refund that order." as const };
    }
    const intent = await stripe.paymentIntents.retrieve(
      target.paymentIntentId,
      { expand: ["latest_charge"] },
      { stripeAccount: target.accountId },
    );
    const latest = intent.latest_charge;
    if (latest && typeof latest === "object") {
      await applyCartChargeReturn(latest, latest.amount_refunded, target.accountId);
    }
  } catch (err) {
    await releaseShopperRefund(order);
    console.error("cart refund", err instanceof Error ? err.message : "stripe");
    return { error: "Could not refund that order." as const };
  }
  await sendCancelledOrderMail(order, mail);
  return { error: null };
}

async function refundHeldOrder(
  order: OrderRow,
  cause: "shopper" | "vendor",
  mail: "cancelled" | "declined" | "refunded" = cause === "vendor" ? "declined" : "cancelled",
) {
  const db = service();
  if (!db) return { error: "Could not refund that order." as const };
  if (order.disputed_at) return { error: "This payment is being reviewed." as const };
  if (order.status === "refunded" || order.status === "cancelled") return { error: null };
  if (order.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
  if (order.status === "reserved") {
    const { data, error } = await db
      .from("orders")
      .update({
        status: "cancelled",
        refund_cause: cause,
        ...(cause === "vendor" ? { declined_at: new Date().toISOString() } : {}),
      })
      .eq("id", order.id)
      .eq("status", "reserved")
      .is("disputed_at", null)
      .select("id");
    if (error || !data?.length) return { error: "That order can no longer be cancelled." as const };
    await sendCancelledOrderMail(order, mail);
    return { error: null };
  }
  if (order.vendor_charge_id) return refundCartPaidOrder(order, cause, mail);
  if (order.status !== "paid" && order.status !== "partially_refunded") {
    return { error: "That order cannot be refunded." as const };
  }
  const claimed = await claimShopperRefund(order.id, cause);
  if (!claimed) {
    const again = await loadOrder(order.id);
    if (again?.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
    return { error: "That order can no longer be refunded." as const };
  }
  if (cause === "vendor") {
    await db.from("orders").update({ declined_at: new Date().toISOString() }).eq("id", order.id);
  }
  const prepared = await ensurePaymentIntent(order);
  const stripe = getStripe();
  const accountId = await chargeAccountId(prepared);
  const paymentIntentId = prepared.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntentId) {
    await releaseShopperRefund(order);
    return { error: "That payment is not ready to refund." as const };
  }
  const pending = { ...prepared, status: "refund_pending", refund_cause: cause };
  try {
    const refund = await createRemainingRefund(stripe, paymentIntentId, accountId, order.id);
    if (refund.status === "pending" || refund.status === "requires_action") {
      return { error: null, message: "The refund is on its way." as const };
    }
    if (refund.status !== "succeeded") {
      await releaseShopperRefund(order);
      return { error: "Could not refund that order." as const };
    }
  } catch (err) {
    if (stripeErrorCode(err) === "charge_already_refunded") {
      const intent = await stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ["latest_charge"] },
        { stripeAccount: accountId },
      );
      const latestCharge = intent.latest_charge;
      const returned = latestCharge && typeof latestCharge === "object" ? latestCharge.amount_refunded : 0;
      if (returned > 0) {
        await applyReturnedAmount(pending, returned, paymentIntentId);
        const fresh = await loadOrder(order.id);
        if (fresh) await refundRecordedFee(fresh, returned);
        return { error: null };
      }
    }
    await releaseShopperRefund(order);
    console.error("vendor refund", err instanceof Error ? err.message : "stripe");
    return { error: "Could not refund that order." as const };
  }
  const returned = order.charge_cents + order.service_fee_cents;
  await applyReturnedAmount(pending, returned, paymentIntentId);
  const fresh = await loadOrder(order.id);
  if (fresh) await refundRecordedFee(fresh, returned);
  await sendCancelledOrderMail(order, mail);
  return { error: null };
}

export async function confirmStallOrder(vendorId: string, orderId: string, userId: string) {
  const db = service();
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!db || !order) return { error: "That order is not yours." as const };
  if (order.disputed_at) return { error: "This payment is being reviewed." as const };
  if (order.confirmed_at) return { error: null };
  if (order.status !== "paid" && order.status !== "partially_refunded" && order.status !== "reserved") {
    return { error: "That order cannot be confirmed." as const };
  }
  const anchor = order.paid_at ?? order.created_at;
  if (confirmationExpired(anchor, null)) {
    await refundHeldOrder(order, "vendor");
    return { error: "That order was open for 24 hours, so it was cancelled." as const };
  }
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("orders")
    .update({ confirmed_at: now, ready_at: order.ready_at ?? now })
    .eq("id", order.id)
    .is("confirmed_at", null)
    .is("disputed_at", null)
    .select("id");
  if (error || !data?.length) return { error: "Could not confirm that order." as const };
  const fresh = await loadOrder(order.id);
  if (fresh) {
    const context = await orderMailContext(fresh);
    if (context) await sendOrderMail({ kind: "confirmed", order: fresh, ...context });
  }
  return { error: null, message: "Confirmed." as const };
}

export async function declineStallOrder(vendorId: string, orderId: string, userId: string) {
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!order) return { error: "That order is not yours." as const };
  if (order.confirmed_at) return { error: "This order is already confirmed." as const };
  return refundHeldOrder(order, "vendor");
}

export async function refundConfirmedStallOrder(vendorId: string, orderId: string, userId: string) {
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!order) return { error: "That order is not yours." as const };
  if (!order.confirmed_at) return { error: "Confirm or decline this order first." as const };
  return refundHeldOrder(order, "shopper", "refunded");
}

export async function reportVendorNoShow(orderId: string, buyerId: string) {
  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== buyerId) return { error: "That order is missing." as const };
  if (
    !shopperNoShowAllowed({
      status: order.status,
      confirmedAt: order.confirmed_at,
      pickedUpAt: order.picked_up_at,
      pickupEndsAt: order.pickup_ends_at,
      disputedAt: order.disputed_at,
    })
  ) {
    return { error: "That report is closed." as const };
  }
  return refundHeldOrder(order, "vendor");
}

const SWEEP_PAGE = 40;

async function drainOrders(
  load: (after: string | null) => Promise<Array<{ id: string; cursor: string }> | null>,
  visit: (id: string) => Promise<void>,
) {
  const seen = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const rows = await load(after);
    if (!rows?.length) return;
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      try {
        await visit(row.id);
      } catch (err) {
        console.error("order sweep", err instanceof Error ? err.message : "failed");
      }
    }
    const next = rows[rows.length - 1]?.cursor ?? null;
    if (!next || next === after || rows.length < SWEEP_PAGE) return;
    after = next;
  }
}

function sweepRows(rows: Array<{ id?: string }> | null) {
  return (rows ?? []).flatMap((row) =>
    typeof row.id === "string" ? [{ id: row.id, cursor: row.id }] : [],
  );
}

async function reconcileOpenCheckouts(vendorId?: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return;
  await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .eq("status", "pending")
        .not("stripe_checkout_session_id", "is", null)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      const { data } = await query;
      return sweepRows(data);
    },
    async (id) => {
      const order = await loadOrder(id);
      const sessionId = order?.stripe_checkout_session_id;
      if (!order || order.status !== "pending" || !sessionId) return;
      const account = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
      if (!account) return;
      const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: account });
      if (session.payment_status === "paid") await recordStallCheckout(session, account);
      else if (session.status === "expired") await expireStallCheckout(session);
    },
  );
}

const AWAITING_CONFIRM = ["paid", "partially_refunded", "reserved"];

async function remindUnconfirmedOrder(id: string, now: Date) {
  const db = service();
  if (!db) return;
  const order = await loadOrder(id);
  if (!order || order.disputed_at || order.declined_at || !AWAITING_CONFIRM.includes(order.status)) return;
  if (!confirmReminderDue(order.paid_at ?? order.created_at, order.confirmed_at, now)) return;
  const { data } = await db
    .from("orders")
    .update({ confirm_reminded_at: now.toISOString() })
    .eq("id", order.id)
    .in("status", AWAITING_CONFIRM)
    .is("confirm_reminded_at", null)
    .is("confirmed_at", null)
    .is("declined_at", null)
    .select("id");
  if (!data?.length) return;
  const context = await orderMailContext(order);
  if (context) await sendOrderMail({ kind: "reminder", order, ...context });
}

export async function sweepOrderDeadlines(now = new Date(), vendorId?: string) {
  const db = service();
  if (!db) return;
  await reconcileOpenCheckouts(vendorId);
  const remindCutoff = new Date(now.getTime() - CONFIRM_REMINDER_MS).toISOString();
  await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .in("status", AWAITING_CONFIRM)
        .is("confirmed_at", null)
        .is("declined_at", null)
        .is("confirm_reminded_at", null)
        .lt("created_at", remindCutoff)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      const { data } = await query;
      return sweepRows(data);
    },
    (id) => remindUnconfirmedOrder(id, now),
  );
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .in("status", ["paid", "partially_refunded"])
        .is("confirmed_at", null)
        .is("declined_at", null)
        .lt("paid_at", cutoff)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      const { data } = await query;
      return sweepRows(data);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order || !confirmationExpired(order.paid_at ?? order.created_at, order.confirmed_at, now)) return;
      await refundHeldOrder(order, "vendor");
    },
  );
  await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .eq("status", "reserved")
        .is("confirmed_at", null)
        .lt("created_at", cutoff)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      const { data } = await query;
      return sweepRows(data);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order || !confirmationExpired(order.paid_at ?? order.created_at, order.confirmed_at, now)) return;
      await refundHeldOrder(order, "vendor");
    },
  );
  await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .in("status", ["paid", "partially_refunded", "reserved"])
        .not("confirmed_at", "is", null)
        .is("picked_up_at", null)
        .lte("pickup_ends_at", now.toISOString())
        .or(`pickup_starts_at.is.null,pickup_starts_at.lte.${now.toISOString()}`)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      const { data } = await query;
      return sweepRows(data);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (
        !order ||
        !pickupCounted({
          pickupStartsAt: order.pickup_starts_at,
          pickupEndsAt: order.pickup_ends_at,
          now,
        })
      ) {
        return;
      }
      await db.from("orders").update({ picked_up_at: now.toISOString() }).eq("id", order.id).is("picked_up_at", null);
    },
  );
}
