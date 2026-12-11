import "server-only";

import { randomUUID } from "node:crypto";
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
  confirmationAnchor,
  confirmationDeadline,
  confirmationExpired,
  orderCanBeMarkedReady,
  confirmReminderDue,
  feeAfterRefund,
  feeCreditAfterReturn,
  futurePickupStart,
  INTERNET_AGREEMENT_CENTS,
  cartRefundIdempotencyKey,
  pendingLineRefundAction,
  REFUND_PENDING_GRACE_MS,
  refundFailureTarget,
  ledgerFee,
  introUntilFromFirstPaid,
  pickupCloseInstant,
  pickupCounted,
  platformFeeBinds,
  sameDayPickupStart,
  webRefundProgress,
  scheduleForOverride,
  serviceFeeCents,
  disputeStillOpen,
  shopperCancelAllowed,
  shopperNoShowAllowed,
  stallCheckoutBinds,
  stallExpireBinds,
  stallMailTo,
  stallOrderOwnedBy,
  stallProductDescription,
  stripeProfileUrl,
  sweepVendorFilter,
  torontoDate,
  VENDOR_SALES_OPEN,
  type CheckoutDetails,
  type FeeOverride,
  type FeeSchedule,
} from "@/lib/selling";
import { capabilityFlags, CONNECT_PREVIEW_API_VERSION, getStripe } from "@/lib/stripe";
import {
  checkoutCanStillOpen,
  checkoutExpiresAt,
  checkoutRequestHash,
  marketPickupWindow,
  pickupWindowOpen,
  webConfirmationCause,
  type MarketPickupSession,
  type PickupWindow,
} from "@/lib/web-pickup";
import { sweepInactiveStallAccounts } from "@/lib/stall-capability-sweep";
import { stallCheckoutOwner } from "@/lib/stall-checkout-binding";
import { createServiceClient } from "@/lib/supabase/admin";
import { menuItemPhotoUrl, publishedMenuSelectMissingPhoto } from "@/lib/menu-item-photo-url";
import { sendOrderMail } from "@/lib/order-mail";
import { sendRefundFailedAlert } from "@/lib/ops-mail";
import { reservesAtStall } from "@/lib/product-hits";
import { portalListingHref } from "@/lib/vendor-portal";
import { applyCartChargeReturn, cartLineRefundCents, clearCartDispute, markCartDispute } from "@/lib/app-cart-payments";
import {
  chargeRefundFeeReady,
  readWebRefunds,
  refundReplayWindow,
  requestWebRefund,
  settleWebRefundFee,
  webRefundDecision,
  type FeeRefundAttempt,
} from "@/lib/web-refund";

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
  refund_pending_at: string | null;
  refund_attempt_id: string | null;
  refund_fee_work_id: string | null;
  refund_fee_attempt: FeeRefundAttempt | null;
  created_at: string | null;
  confirm_after: string | null;
  disputed_at: string | null;
  stripe_account_id: string | null;
  seller_user_id: string | null;
  vendor_charge_id: string | null;
  market_id: string | null;
  web_checkout_request_hash: string | null;
  web_checkout_expires_at: string | null;
  web_fee_pending: boolean;
  web_payment_application_fee_cents: number | null;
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

export async function refreshStallCapabilities(vendorId: string, expectedAccountId?: string) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) return null;
  const { data: row, error: accountError } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id, card_payments_active, payouts_active")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (accountError) throw new Error("vendor payment account could not be read");
  if (!row || typeof row.stripe_account_id !== "string" ||
      (expectedAccountId && row.stripe_account_id !== expectedAccountId)) return null;
  const accountId = row.stripe_account_id;
  const account = await stripe.v2.core.accounts.retrieve(
    accountId,
    { include: ["configuration.merchant"] },
    { apiVersion: CONNECT_PREVIEW_API_VERSION, ...(expectedAccountId ? { timeout: 5000, maxNetworkRetries: 0 } : {}) },
  );
  const flags = capabilityFlags(account);
  const changed =
    flags.cardPaymentsActive !== row.card_payments_active ||
    flags.payoutsActive !== row.payouts_active;
  if (changed) {
    const { data: updated, error } = await db
      .from("vendor_stripe_accounts")
      .update({
        card_payments_active: flags.cardPaymentsActive,
        payouts_active: flags.payoutsActive,
        updated_at: new Date().toISOString(),
      })
      .eq("vendor_id", vendorId)
      .eq("stripe_account_id", accountId)
      .select("vendor_id");
    if (error) throw new Error("vendor payment capabilities could not be saved");
    if (!updated?.length) return null;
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
  const businessUrl = stripeProfileUrl(
    [site, listing].find((href): href is string => typeof href === "string" && href.startsWith("https://")),
  );
  const name = input.displayName.trim().slice(0, 100);
  const description = stallProductDescription(name, input.categories ?? []);
  const profile = {
    ...(businessUrl ? { business_url: businessUrl } : {}),
    ...(name ? { doing_business_as: name } : {}),
    product_description: description,
  };
  try {
    await stripe.v2.core.accounts.update(
      accountId,
      { defaults: { profile } },
      { apiVersion: CONNECT_PREVIEW_API_VERSION },
    );
  } catch (err) {
    if (!businessUrl || stripeErrorCode(err) !== "url_invalid") {
      console.error("vendor account profile", err instanceof Error ? err.message : "stripe");
      return;
    }
    try {
      const withoutUrl = { ...profile };
      delete withoutUrl.business_url;
      await stripe.v2.core.accounts.update(
        accountId,
        { defaults: { profile: withoutUrl } },
        { apiVersion: CONNECT_PREVIEW_API_VERSION },
      );
    } catch (retryErr) {
      console.error("vendor account profile", retryErr instanceof Error ? retryErr.message : "stripe");
    }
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
  const url = stripeProfileUrl(typeof site === "string" && site.startsWith("https://") ? site : null);
  const statement = cardStatementParts(input.displayName);
  const publishedSupport = input.supportEmail?.trim() ?? "";
  const supportEmail = publishedSupport.includes("@") ? publishedSupport : null;
  const displayName = input.displayName.trim().slice(0, 200);
  if (!phone && !url && !statement && !supportEmail && !displayName) return;
  const write = (supportUrl: string | null) => stripe.v2.core.accounts.update(
    accountId,
    {
      ...(displayName ? { display_name: displayName } : {}),
      ...(phone ? { contact_phone: phone } : {}),
      configuration: {
        merchant: {
          ...(statement
            ? { statement_descriptor: { descriptor: statement.descriptor, prefix: statement.prefix } }
            : {}),
          ...(supportEmail || phone || supportUrl
            ? {
                support: {
                  ...(supportEmail ? { email: supportEmail } : {}),
                  ...(phone ? { phone } : {}),
                  ...(supportUrl ? { url: supportUrl } : {}),
                },
              }
            : {}),
        },
      },
    },
    { apiVersion: CONNECT_PREVIEW_API_VERSION },
  );
  try {
    await write(url);
  } catch (err) {
    if (!url || stripeErrorCode(err) !== "url_invalid") {
      console.error("vendor account prefill", err instanceof Error ? err.message : "stripe");
      return;
    }
    try {
      await write(null);
    } catch (retryErr) {
      console.error("vendor account prefill", retryErr instanceof Error ? retryErr.message : "stripe");
    }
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
  const { data, error } = await db
    .from("vendor_stripe_accounts")
    .select("stripe_account_id")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (error) throw new Error("vendor payment account could not be read");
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
  const { data, error } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("vendor order could not be read");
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
  order.confirm_after = typeof order.confirm_after === "string" ? order.confirm_after : null;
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
  const { data: accepted, error } = await db.rpc("record_web_order_fee", {
    p_order_id: order.id,
    p_work_id: order.refund_fee_work_id,
    p_refunded_cents: order.refunded_cents,
    p_service_fee_refunded: order.service_fee_refunded,
    p_refund_cause: order.refund_cause,
    p_percent_cents: recorded.percentCents,
    p_flat_cents: recorded.flatCents,
    p_service_fee_cents: recorded.serviceFeeCents,
    p_voided: recorded.voided,
    p_earned_on: torontoDate(order.paid_at ? new Date(order.paid_at) : new Date()),
  });
  if (error) throw new Error("vendor fee was not recorded");
  if (accepted !== true) {
    const current = await loadOrder(order.id);
    // A concurrent refund can supersede this snapshot. Leave its work to the
    // reconciliation path; never acknowledge an unchanged, unrecorded write.
    if (current && !current.web_fee_pending && !current.refund_fee_work_id &&
        (order.web_fee_pending || order.refund_fee_work_id)) return;
    throw new Error("vendor fee snapshot changed before it was recorded");
  }
}

function storedPickup(order: OrderRow): PickupWindow | null {
  return order.pickup_starts_at && order.pickup_ends_at
    ? { startsAt: order.pickup_starts_at, endsAt: order.pickup_ends_at }
    : null;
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
  const payment = await checkoutPayment(session, stripeAccount);
  const paidAt = order.paid_at ?? payment.paidAt;
  const next = order.refunded_cents >= order.charge_cents && order.service_fee_cents > 0 && !order.service_fee_refunded
    ? "partially_refunded" : paidStatus(order.charge_cents, order.refunded_cents);
  const wasUnpaid = order.status === "pending" || order.status === "expired";
  if (wasUnpaid || order.status === "paid") {
    const { data: updated, error } = await db
      .from("orders")
      .update({
        status: next,
        paid_at: paidAt,
        stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: intentId(session.payment_intent) ?? order.stripe_payment_intent_id,
        ...(wasUnpaid ? { web_fee_pending: true, web_payment_application_fee_cents: payment.fee } : {}),
        ...(buyerEmail && !order.buyer_email ? { buyer_email: buyerEmail } : {}),
      })
      .eq("id", order.id)
      .in("status", wasUnpaid ? ["pending", "expired"] : ["paid"])
      .select("id");
    if (error) throw new Error("vendor checkout was not recorded");
    if (wasUnpaid && updated?.length) {
      let paid = await loadOrder(order.id);
      if (!paid) throw new Error("vendor checkout was not recorded");
      if (paid.web_checkout_expires_at && paid.fulfillment === "pickup" &&
          !pickupWindowOpen(storedPickup(paid), new Date())) {
        const refund = await refundHeldOrder(paid, "vendor");
        if (refund.error) throw new Error("closed pickup could not be refunded");
        paid = (await loadOrder(order.id)) ?? paid;
      } else {
        await sendPaidOrderMail(paid);
      }
      await syncCheckoutFee(paid, payment.fee);
      await stampIntroWindow(paid);
      const slug = await vendorSlug(order.vendor_id);
      refreshDirectoryLater([slug ? `/vendors/${slug}` : ""]);
      return;
    }
  }
  const fresh = await loadOrder(order.id);
  if (fresh?.paid_at) {
    await syncCheckoutFee(fresh, payment.fee);
    await stampIntroWindow(fresh);
  }
  const slug = await vendorSlug(order.vendor_id);
  refreshDirectoryLater([slug ? `/vendors/${slug}` : ""]);
}

async function syncCheckoutFee(order: OrderRow, fee: number | null) {
  if (order.refund_fee_work_id) return reconcilePendingRefundFee(order.id);
  if (order.refunded_cents || order.service_fee_refunded) return;
  if (order.web_fee_pending && order.web_payment_application_fee_cents === null) {
    if (fee === null) throw new Error("Stripe application fee is not available yet");
    const db = service();
    if (!db) throw new Error("vendor fee database is unavailable");
    const { error } = await db.from("orders").update({ web_payment_application_fee_cents: fee })
      .eq("id", order.id).eq("web_fee_pending", true).is("web_payment_application_fee_cents", null);
    if (error) throw new Error("Stripe application fee could not be saved");
  }
  await syncFee(order, order.web_payment_application_fee_cents ?? fee);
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
  const { error } = await db
    .from("orders")
    .update({ status: "expired" })
    .eq("id", orderId)
    .eq("status", "pending")
    .eq("stripe_checkout_session_id", session.id);
  if (error) throw new Error("vendor checkout expiry could not be recorded");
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
async function checkoutPayment(session: Stripe.Checkout.Session, stripeAccount: string | null) {
  const stripe = getStripe();
  const paymentIntent = intentId(session.payment_intent);
  if (!stripe || !paymentIntent) throw new Error("vendor checkout payment is missing");
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent,
    { expand: ["latest_charge"] },
    stripeAccount ? { stripeAccount } : {},
  );
  const charge = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  if (!charge || !charge.paid) throw new Error("vendor checkout charge is missing");
  const feeId = applicationFeeId(charge);
  // Fees on direct charges can become visible after the charge itself. Keep
  // the paid order and retry the ledger; don't replace facts with the request.
  let fee: number | null = intent.application_fee_amount === 0 ? 0 : null;
  if (feeId) {
    try {
      fee = (await stripe.applicationFees.retrieve(feeId)).amount;
    } catch (error) {
      console.error("checkout application fee lookup", stripeErrorCode(error) || "failed");
    }
  }
  return { fee, paidAt: new Date(charge.created * 1000).toISOString() };
}

async function applyReturnedAmount(
  order: OrderRow,
  returned: number,
  paymentIntent: string,
  terminal: "none" | "release",
  charge: Stripe.Charge,
  matchVerified = false,
): Promise<OrderRow | null> {
  const db = service();
  if (!db) throw new Error("vendor refund was not recorded");
  if (!["pending", "expired", "paid", "partially_refunded", "refunded", "refund_pending"].includes(order.status)) {
    return null;
  }
  if (order.stripe_payment_intent_id && order.stripe_payment_intent_id !== paymentIntent) return null;
  const { refunded, feeReturned, full, release, status, amountsChanged } = webRefundProgress({
    status: order.status,
    subtotal: order.charge_cents,
    serviceFee: order.service_fee_cents,
    refunded: order.refunded_cents,
    serviceFeeReturned: order.service_fee_refunded,
    verifiedReturn: returned,
    failedCurrentAttempt: terminal === "release",
    matchVerifiedReturn: matchVerified,
  });
  const reopen = (matchVerified || release) && refunded === 0 && !feeReturned;
  if (!amountsChanged && status === order.status && !reopen) return null;
  let write = db.from("orders").update({
    refunded_cents: refunded,
    service_fee_refunded: feeReturned,
    status,
    ...(reopen ? { refund_cause: null, refund_pending_at: null, refund_attempt_id: null } : {}),
    stripe_payment_intent_id: paymentIntent,
    // A refund notification may arrive ahead of Checkout completion. The
    // verified charge still proves when the order was paid.
    ...(!order.paid_at && charge.paid && returned > 0
      ? { paid_at: new Date(charge.created * 1000).toISOString() } : {}),
    ...(release ? { refund_pending_at: null, refund_attempt_id: null } : {}),
    ...(release && full && order.refund_cause === "vendor" && !order.confirmed_at
      ? { declined_at: order.declined_at ?? new Date().toISOString() } : {}),
    ...(amountsChanged ? { refund_fee_work_id: randomUUID() } : {}),
  }).eq("id", order.id).eq("status", order.status)
    .eq("refunded_cents", order.refunded_cents)
    .eq("service_fee_refunded", order.service_fee_refunded);
  write = order.refund_attempt_id
    ? write.eq("refund_attempt_id", order.refund_attempt_id)
    : write.is("refund_attempt_id", null);
  if (order.refund_pending_at) write = write.eq("refund_pending_at", order.refund_pending_at);
  const { data, error } = await write.select("*").maybeSingle();
  if (error) throw new Error("vendor refund was not recorded");
  if (!data) throw new Error("vendor refund changed during reconciliation");
  return data as OrderRow;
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

async function settleRecordedRefundFee(
  charge: Stripe.Charge,
  stripeAccount: string,
  order: OrderRow,
) {
  const workId = order.refund_fee_work_id;
  if (!workId || order.status === "pending" || order.status === "expired") return;
  const db = service();
  const stripe = getStripe();
  if (!stripe || !db) throw new Error("application fee was not refunded");
  const latest = await loadOrder(order.id);
  if (latest?.refund_fee_work_id !== workId) return;
  order = latest;
  const current = applicationFeeId(charge)
    ? charge : await stripe.charges.retrieve(charge.id, {}, { stripeAccount });
  const feeId = applicationFeeId(current);
  if (!feeId) {
    if (!order.stripe_payment_intent_id) throw new Error("application fee payment is missing");
    const intent = await stripe.paymentIntents.retrieve(
      order.stripe_payment_intent_id, {}, { stripeAccount },
    );
    if (intent.application_fee_amount || order.refund_fee_attempt) {
      throw new Error("application fee was not found on the charge");
    }
    await syncFee(order, 0);
    return;
  }
  if (order.stripe_payment_intent_id) {
    const refunds = await readWebRefunds(stripe, order.stripe_payment_intent_id, stripeAccount);
    // Stripe can report a card refund as succeeded and reverse it minutes later.
    // Returning the application fee first cannot be undone.
    if (!chargeRefundFeeReady(refunds)) return;
  }
  const done = await settleWebRefundFee({
    attempt: order.refund_fee_attempt,
    async read() {
      const fee = await stripe.applicationFees.retrieve(feeId);
      return {
        returned: fee.amount_refunded,
        due: applicationFeeRefundCents({
          applicationFeeCents: fee.amount,
          alreadyRefundedCents: fee.amount_refunded,
          subtotalCents: order.charge_cents,
          refundedSubtotalCents: order.refunded_cents,
          schedule: { commissionBps: order.commission_bps, flatCents: order.flat_fee_cents },
          serviceFeeCents: order.service_fee_cents,
          serviceFeeReturned: order.service_fee_refunded,
          retainPlatformFee: order.refund_cause !== "vendor",
        }),
      };
    },
    async start(before, amount) {
      const attempt = { id: randomUUID(), before, amount, at: new Date().toISOString() };
      const { data, error } = await db.from("orders").update({ refund_fee_attempt: attempt })
        .eq("id", order.id).eq("refund_fee_work_id", workId).is("refund_fee_attempt", null).select("id");
      if (error) throw new Error("application fee refund could not be claimed");
      return data?.length ? attempt : null;
    },
    async send(attempt) {
      await stripe.applicationFees.createRefund(feeId, { amount: attempt.amount }, {
        idempotencyKey: `web-refund-fee-${attempt.id}`,
      });
    },
    async complete(attempt) {
      const { error } = await db.from("orders").update({ refund_fee_attempt: null })
        .eq("id", order.id).eq("refund_fee_attempt->>id", attempt.id);
      if (error) throw new Error("application fee refund could not be completed");
    },
  });
  if (!done) return;
  const fee = await stripe.applicationFees.retrieve(feeId);
  await syncFee(order, fee.amount - fee.amount_refunded);
}

async function reconcileWebRefund(input: {
  order: OrderRow;
  charge: Stripe.Charge;
  accountId: string;
  create?: boolean;
  failedEventId?: string;
  lostDispute?: Stripe.Dispute;
}) {
  const { order, charge, accountId } = input;
  const stripe = getStripe();
  const paymentIntent = paymentIntentId(charge.payment_intent);
  if (!stripe || !paymentIntent || charge.currency?.toLowerCase() !== "cad" ||
      (order.stripe_payment_intent_id && order.stripe_payment_intent_id !== paymentIntent) ||
      (order.stripe_account_id && order.stripe_account_id !== accountId)) {
    throw new Error("vendor refund was not recorded");
  }
  const expected = Number(order.charge_cents) + Number(order.service_fee_cents);
  if (charge.amount !== expected) throw new Error("vendor refund amount did not match the order");
  const disputes = new Map<string, Stripe.Dispute>();
  if (input.lostDispute) disputes.set(input.lostDispute.id, input.lostDispute);
  if (input.create || charge.disputed || order.disputed_at || input.lostDispute) {
    for await (const dispute of stripe.disputes.list({ charge: charge.id, limit: 100 }, { stripeAccount: accountId })) {
      if (!disputes.has(dispute.id)) disputes.set(dispute.id, dispute);
    }
  }
  const openDispute = [...disputes.values()].find((item) => disputeStillOpen(item.status));
  const returnedByDispute = [...disputes.values()].some((item) => item.status === "lost" || item.status === "prevented");
  const blockingDispute = Boolean(openDispute || returnedByDispute);
  if (openDispute && !order.disputed_at) {
    const db = service();
    if (!db) throw new Error("dispute was not recorded");
    const { error } = await db.from("orders").update({
      disputed_at: new Date(openDispute.created * 1000).toISOString(),
    }).eq("id", order.id).is("disputed_at", null);
    if (error) throw new Error("dispute was not recorded");
  }
  const lostDisputeCents = [...disputes.values()].reduce(
    (total, dispute) => total + (dispute.status === "lost" ? dispute.amount : 0), 0,
  );
  const decide = async (chargeRefunded: number) => webRefundDecision({
    refunds: await readWebRefunds(stripe, paymentIntent, accountId),
    expected,
    chargeRefunded,
    attemptId: order.refund_attempt_id,
    orderId: order.id,
    requestedAt: order.refund_pending_at,
  });
  let decision = await decide(charge.amount_refunded);
  let ambiguous: { error: unknown } | undefined;
  if (input.create && order.status === "refund_pending" && !order.disputed_at && !blockingDispute &&
      decision.action === "create" && order.refund_attempt_id) {
    const current = await loadOrder(order.id);
    if (current?.status !== "refund_pending" || current.disputed_at ||
        current.refund_attempt_id !== order.refund_attempt_id) return;
    let priorRefundFailed = false;
    try {
      await requestWebRefund(stripe, { accountId, paymentIntent, orderId: order.id, attemptId: order.refund_attempt_id });
    } catch (error) {
      // Stripe refuses another refund after one attempt to that card failed.
      // Reopen the order so later sweeps can finish.
      const message = error instanceof Error ? error.message : "";
      if (/previous attempt to refund/i.test(message)) {
        priorRefundFailed = true;
        decision = { settled: decision.settled, action: "release", refundId: "prior-failure" };
      } else if (stripeErrorCode(error) !== "charge_already_refunded") {
        ambiguous = { error };
      }
    }
    if (!ambiguous && !priorRefundFailed) {
      try {
        const freshCharge = await stripe.charges.retrieve(charge.id, {}, { stripeAccount: accountId });
        decision = await decide(freshCharge.amount_refunded);
      } catch (error) {
        ambiguous = { error };
      }
    }
  }
  // Refunds and lost disputes are distinct Stripe objects. Use succeeded
  // refunds, not charge.amount_refunded, as the refund side of this sum.
  const returned = Math.min(expected, decision.settled + lostDisputeCents);
  const terminal = decision.action === "release";
  const recordedReturn = Number(order.refunded_cents) +
    (order.service_fee_refunded ? Number(order.service_fee_cents) : 0);
  const matchVerified = Boolean(input.failedEventId) && returned < recordedReturn;
  const updated = await applyReturnedAmount(
    order, returned, paymentIntent, terminal ? "release" : "none", charge, matchVerified,
  );
  if (updated && order.status === "refund_pending" && updated.status !== "refund_pending") {
    if (returned >= expected && !lostDisputeCents) {
      await sendCancelledOrderMail(updated, updated.confirmed_at ? "refunded" : updated.refund_cause === "vendor" ? "declined" : "cancelled");
    } else if (terminal && decision.action === "release") {
      await sendRefundFailedAlert(updated, decision.refundId);
    }
  } else if (input.failedEventId && order.status === "refunded" && returned < expected) {
    await sendRefundFailedAlert(order, input.failedEventId);
  }
  await settleRecordedRefundFee(charge, accountId, updated ?? order);
  if (ambiguous) throw ambiguous.error;
  const needsReview = decision.action === "review" ||
    (decision.action === "wait" && !refundReplayWindow(order.refund_pending_at));
  if (input.create && needsReview && !blockingDispute && order.status === "refund_pending") {
    console.error("vendor refund needs review", order.id);
    await sendRefundFailedAlert(order, order.refund_attempt_id ?? "legacy", true);
  }
  if (!openDispute && order.disputed_at) {
    const db = service();
    if (!db) throw new Error("dispute was not recorded");
    const { error } = await db.from("orders").update(
      disputeClearPatch(order, [...disputes.values()].map((item) => item.status)),
    ).eq("id", order.id);
    if (error) throw new Error("dispute was not recorded");
  }
  return returned >= expected ? "refunded" : terminal ? "failed" : "pending";
}

async function applyChargeReturn(
  charge: Stripe.Charge,
  stripeAccount: string | null,
  options: { failedEventId?: string; lostDispute?: Stripe.Dispute } = {},
) {
  if (charge.currency?.toLowerCase() !== "cad") {
    if (stripeAccount) throw new Error("vendor refund was not recorded");
    return;
  }
  if (stripeAccount) {
    const order = await findOrderForCharge(charge, stripeAccount);
    if (order && !order.vendor_charge_id) {
      await reconcileWebRefund({ order, charge, accountId: stripeAccount, ...options });
      return;
    }
  }
  const returned = Math.min(charge.amount, charge.amount_refunded + (options.lostDispute?.amount ?? 0));
  if (returned <= 0) return;
  if (await applyCartChargeReturn(charge, returned, stripeAccount)) return;
  if (!stripeAccount) {
    await applyPlatformFeeReturn(charge, returned);
    return;
  }
  console.error("vendor refund for a missing order", charge.id);
}

export async function applyStallRefund(charge: Stripe.Charge, stripeAccount: string | null) {
  await applyChargeReturn(charge, stripeAccount);
}

async function releaseFailedRefund(order: OrderRow) {
  if (order.status !== "refund_pending") return;
  await releaseShopperRefund(order);
  await sendRefundFailedAlert(order);
}

export async function applyFailedRefund(refund: Stripe.Refund, stripeAccount: string | null) {
  if (refund.status !== "failed" && refund.status !== "canceled") return;
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db) throw new Error("vendor refund was not recorded");
  const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
  if (!chargeId) throw new Error("vendor refund was not recorded");
  const charge = stripeAccount
    ? await stripe.charges.retrieve(chargeId, {}, { stripeAccount })
    : await stripe.charges.retrieve(chargeId);
  const paymentIntent = paymentIntentId(charge.payment_intent);
  if (!paymentIntent) return;
  const { data: cart, error: cartError } = await db
    .from("vendor_charges")
    .select("id, vendor_id, service_fee_cents, stripe_account_id")
    .eq("stripe_payment_intent_id", paymentIntent)
    .maybeSingle();
  if (cartError) throw new Error("vendor refund was not recorded");
  if (cart && typeof cart.id === "string") {
    if (
      stripeAccount &&
      typeof cart.stripe_account_id === "string" &&
      stripeAccount !== cart.stripe_account_id
    ) {
      throw new Error("vendor refund was not recorded");
    }
    if (charge.amount_refunded > 0) await applyCartChargeReturn(charge, charge.amount_refunded, stripeAccount);
    const { data: rows, error } = await db
      .from("orders")
      .select("id, status, charge_cents, refunded_cents")
      .eq("vendor_charge_id", cart.id);
    if (error) throw new Error("vendor refund was not recorded");
    const target = refundFailureTarget({
      refundAmount: refund.amount,
      serviceFeeCents: Number(cart.service_fee_cents ?? 0),
      lines: (rows ?? []).flatMap((row) => {
        if (typeof row.id !== "string" || typeof row.status !== "string") return [];
        return [
          {
            id: row.id,
            status: row.status,
            chargeCents: Number(row.charge_cents ?? 0),
            refundedCents: Number(row.refunded_cents ?? 0),
          },
        ];
      }),
    });
    if (!target) {
      console.error("failed refund did not match an order", refund.id);
      if (typeof cart.vendor_id === "string") {
        await sendRefundFailedAlert({ id: cart.id, vendor_id: cart.vendor_id });
      }
      return;
    }
    const order = await loadOrder(target);
    if (!order) return;
    if (order.status !== "refund_pending") {
      await sendRefundFailedAlert(order);
      return;
    }
    await releaseFailedRefund(order);
    return;
  }
  if (stripeAccount) await applyChargeReturn(charge, stripeAccount, { failedEventId: refund.id });
}

export async function applyRefundUpdate(refund: Stripe.Refund, stripeAccount: string | null) {
  if (refund.status === "failed" || refund.status === "canceled") {
    await applyFailedRefund(refund, stripeAccount);
    return;
  }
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
  await applyChargeReturn(charge, stripeAccount, { lostDispute: dispute });
}

const AWAITING_CONFIRM_STATUSES = ["paid", "partially_refunded", "reserved"];

function reviewKeptByVendor(statuses: string[]) {
  return statuses.length > 0 && statuses.every((status) => status === "won" || status === "warning_closed");
}

function disputeClearPatch(
  order: { confirmed_at: string | null; status: string },
  statuses: string[],
) {
  const restart = reviewKeptByVendor(statuses)
    && !order.confirmed_at
    && AWAITING_CONFIRM_STATUSES.includes(order.status);
  return restart
    ? { disputed_at: null, confirm_after: new Date().toISOString(), confirm_reminded_at: null }
    : { disputed_at: null };
}

function orderConfirmAnchor(order: OrderRow) {
  return confirmationAnchor(order.paid_at, order.created_at, order.confirm_after);
}

async function releaseSettledDispute(dispute: Stripe.Dispute, stripeAccount: string | null) {
  const db = service();
  if (!db) throw new Error("dispute was not recorded");
  const charge = await disputeCharge(dispute, stripeAccount);
  const stripe = getStripe();
  if (!stripe) throw new Error("dispute was not recorded");
  const statuses = [dispute.status];
  for await (const item of stripe.disputes.list({ charge: charge.id, limit: 100 }, stripeAccount ? { stripeAccount } : {})) {
    if (item.id === dispute.id) continue;
    if (disputeStillOpen(item.status)) return;
    statuses.push(item.status);
  }
  const order = await findOrderForCharge(charge, stripeAccount);
  if (!order) {
    if (await clearCartDispute(charge, stripeAccount, reviewKeptByVendor(statuses))) return;
    return;
  }
  const { error } = await db.from("orders").update(disputeClearPatch(order, statuses)).eq("id", order.id);
  if (error) throw new Error("dispute was not recorded");
}

export async function applyClosedDispute(dispute: Stripe.Dispute, stripeAccount: string | null) {
  if (dispute.status === "lost") {
    await applyLostDispute(dispute, stripeAccount);
    await releaseSettledDispute(dispute, stripeAccount);
    return;
  }
  if (dispute.status === "prevented") {
    const charge = await disputeCharge(dispute, stripeAccount);
    await applyChargeReturn(charge, stripeAccount);
    await releaseSettledDispute(dispute, stripeAccount);
    return;
  }
  if (dispute.status !== "won" && dispute.status !== "warning_closed") return;
  await releaseSettledDispute(dispute, stripeAccount);
}

export async function syncAccountEvent(accountId: string) {
  const db = service();
  if (!db) return;
  const { data, error } = await db
    .from("vendor_stripe_accounts")
    .select("vendor_id")
    .eq("stripe_account_id", accountId)
    .maybeSingle();
  if (error) throw new Error("vendor payment account could not be read");
  if (typeof data?.vendor_id === "string") await refreshStallCapabilities(data.vendor_id, accountId);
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
  vendor_phone: string | null;
  vendor_email: string | null;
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
  const { data: markets } = await db.from("published_markets").select("id, name, address, city").in("id", ids);
  return (markets ?? [])
    .flatMap((row) => {
      if (typeof row.id !== "string" || typeof row.name !== "string" || !row.name.trim()) return [];
      const place = [row.address, row.city]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .join(", ");
      return [{ id: row.id, name: row.name.trim(), place: place || null }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

async function marketSessions(vendorId: string, marketId: string | null, rosterOnly = false): Promise<MarketPickupSession[]> {
  if (!marketId) return [];
  const db = service();
  if (!db) return [];
  const { data: linked, error: rosterError } = await db
    .from("market_vendors")
    .select("market_id, days")
    .eq("vendor_id", vendorId)
    .eq("market_id", marketId)
    .maybeSingle();
  if (rosterError) throw new Error("vendor pickup roster could not be read");
  if (!linked) return [];
  const { data: sessions, error } = await db
    .from("market_schedules")
    .select("weekday, opens_at, closes_at, season_start, season_end")
    .eq("market_id", marketId);
  if (error) throw new Error("market hours could not be read");
  const days = new Set<number>(Array.isArray(linked.days) ? linked.days : []);
  return (sessions ?? []).flatMap((row) => {
    if (typeof row.weekday !== "number" || typeof row.opens_at !== "string" || typeof row.closes_at !== "string") {
      return [];
    }
    if (rosterOnly && !days.has(row.weekday)) return [];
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

export async function loadStallPickupOptions(vendorId: string, reserve = false) {
  const now = new Date();
  return Promise.all((await loadStallMarkets(vendorId)).map(async (market) => {
    const window = marketPickupWindow(now, await marketSessions(vendorId, market.id, true));
    const open = Boolean(window) && (reserve || Boolean(checkoutExpiresAt(now, window)));
    return { ...market, pickup: open ? window : null };
  }));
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

async function orderMailContext(order: OrderRow, purchaseCopy = false) {
  const db = service();
  if (!db) return null;
  // One column list. A conditional list is a string union, and the query
  // parser types that union as an error, which fails the production build.
  const { data: vendor } = await db
    .from("vendors")
    .select("name, slug, email, phone, claimed_by")
    .eq("id", order.vendor_id)
    .maybeSingle();
  if (!vendor || typeof vendor.name !== "string" || typeof vendor.slug !== "string") return null;
  const listed = typeof vendor.email === "string" ? vendor.email : null;
  const phone = purchaseCopy && typeof vendor.phone === "string" && vendor.phone.trim() ? vendor.phone.trim() : null;
  let place: string | null = null;
  if (purchaseCopy) {
    place = order.market_name?.trim() || null;
    if (order.market_id) {
      const { data: market } = await db
        .from("markets")
        .select("name, address, city")
        .eq("id", order.market_id)
        .maybeSingle();
      const address = [market?.name, market?.address, market?.city]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .join(", ");
      if (address) place = address;
    }
  }
  const confirmBy = order.confirmed_at ? null : confirmationDeadline(orderConfirmAnchor(order));
  return {
    vendorId: order.vendor_id,
    vendorName: vendor.name,
    vendorSlug: vendor.slug,
    ...(purchaseCopy ? {
      record: {
        phone,
        email: listed,
        place,
        enteredOn: order.paid_at ?? order.created_at ?? null,
      },
    } : {}),
    stallEmails: stallMailTo(await ownerEmail(vendor.claimed_by), listed),
    confirmBy: confirmBy && order.web_checkout_request_hash &&
      order.pickup_ends_at && Date.parse(order.pickup_ends_at) < Date.parse(confirmBy)
      ? order.pickup_ends_at : confirmBy,
  };
}

async function sendPaidOrderMail(order: OrderRow) {
  const context = await orderMailContext(order, true);
  if (!context) return;
  await sendOrderMail({
    kind: "paid",
    order,
    ...context,
  });
}

async function sendReservedOrderMail(order: OrderRow) {
  const context = await orderMailContext(order, true);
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
  const { data: contact } = vendor
    ? await db.from("vendors").select("phone, email").eq("id", vendor.id).maybeSingle()
    : { data: null };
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
    vendor_phone: typeof contact?.phone === "string" && contact.phone.trim() ? contact.phone.trim() : null,
    vendor_email: typeof contact?.email === "string" && contact.email.trim() ? contact.email.trim() : null,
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
  attemptId: string;
  shownPickupStartsAt?: string | null;
  shownPickupEndsAt?: string | null;
}) {
  const stripe = getStripe();
  const db = service();
  if (!db) return { error: "Payments are not available yet." as const };
  const { details, sellable, buyerId } = input;
  if (details.fulfillment === "delivery") return { error: "Delivery is not available." as const };
  if (!details.marketId) return { error: "Choose a market for pickup." as const };
  const owed = sellable.price_cents * details.quantity +
    (sellable.reserve ? 0 : serviceFeeCents(sellable.price_cents * details.quantity));
  if (owed > INTERNET_AGREEMENT_CENTS && !sellable.vendor_phone) {
    return { error: "This vendor needs a phone number on the public page before an order over $50." as const };
  }
  const { data: existing, error: existingError } = await db.from("orders").select("*")
    .eq("buyer_id", buyerId).eq("vendor_id", sellable.vendor_id)
    .eq("menu_item_id", sellable.id).eq("web_checkout_attempt_id", input.attemptId).maybeSingle();
  if (existingError) throw new Error("checkout attempt could not be read");
  const hash = checkoutRequestHash({
    price: sellable.price_cents, reserve: sellable.reserve, details,
    pickupStartsAt: input.shownPickupStartsAt ?? null,
    pickupEndsAt: input.shownPickupEndsAt ?? null,
  });
  const now = new Date();
  let pickup: PickupWindow | null = null;
  if (!existing) {
    const sessions = await marketSessions(sellable.vendor_id, details.marketId, true);
    if (details.fulfillment === "pickup") {
      pickup = marketPickupWindow(now, sessions);
      const cardClosing = !sellable.reserve && !checkoutExpiresAt(now, pickup);
      if (!pickup || pickup.endsAt !== input.shownPickupEndsAt ||
          (input.shownPickupStartsAt && pickup.startsAt !== input.shownPickupStartsAt) ||
          cardClosing) {
        return { error: "That pickup window changed or is closing. Refresh to see available times." as const };
      }
    } else if (!sessions.length) {
      return { error: "This vendor has no scheduled pickup hours at that market." as const };
    }
  }
  if (existing && existing.web_checkout_request_hash !== hash) {
    return { error: "This checkout already started with different details. Refresh to start a new order." as const };
  }
  if (sellable.reserve) return startReservation({ ...input, pickup, hash, existing: existing as OrderRow | null });
  if (!stripe) return { error: "Payments are not available yet." as const };
  const flags = await refreshStallCapabilities(sellable.vendor_id, sellable.stripe_account_id);
  if (!flags?.cardPaymentsActive) return { error: "This vendor cannot take a card yet." as const };

  const chargeCents = sellable.price_cents * details.quantity;
  const schedule = await feeScheduleFor(sellable.vendor_id);
  const serviceCents = serviceFeeCents(chargeCents);
  const feeCents = applicationFeeCents(chargeCents, schedule);
  const percentCents = Math.round((chargeCents * schedule.commissionBps) / 10_000);
  if (feeCents >= checkoutTotalCents(chargeCents)) {
    return { error: "That price is too small for a card payment." as const };
  }
  const sellerId = await stallCheckoutOwner(db, sellable.vendor_id, sellable.stripe_account_id).catch(() => null);
  if (!sellerId) {
    return { error: "This vendor cannot take a card yet." as const };
  }

  const expiresAt = existing?.web_checkout_expires_at ?? checkoutExpiresAt(now, pickup);
  if (!expiresAt) return { error: "That pickup window is closing." as const };
  let order = existing as OrderRow | null;
  if (!order) {
    const { data: inserted, error } = await db
      .from("orders")
      .insert({
        buyer_id: buyerId,
        vendor_id: sellable.vendor_id,
        seller_user_id: sellerId,
        menu_item_id: sellable.id,
        item_name: sellable.name,
        unit_price_cents: sellable.price_cents,
        quantity: details.quantity,
        charge_cents: chargeCents,
        fulfillment: details.fulfillment,
        fulfillment_note: details.note,
        pickup_name: details.pickupName,
        market_id: details.marketId,
        market_name: details.marketName,
        terms_snapshot: sellable.offer_terms,
        buyer_email: input.email,
        status: "pending",
        service_fee_cents: serviceCents,
        commission_cents: percentCents + schedule.flatCents,
        commission_bps: schedule.commissionBps,
        flat_fee_cents: schedule.flatCents,
        pickup_starts_at: pickup?.startsAt,
        pickup_ends_at: pickup?.endsAt,
        stripe_account_id: sellable.stripe_account_id,
        web_checkout_attempt_id: input.attemptId,
        web_checkout_request_hash: hash,
        web_checkout_expires_at: expiresAt,
      })
      .select("*")
      .single();
    if (error?.code === "23505") {
      const { data, error: raceError } = await db.from("orders").select("*")
        .eq("buyer_id", buyerId).eq("vendor_id", sellable.vendor_id)
        .eq("menu_item_id", sellable.id).eq("web_checkout_attempt_id", input.attemptId).maybeSingle();
      if (raceError) throw new Error("checkout retry could not be read");
      order = data as OrderRow | null;
    } else if (!error) {
      order = inserted as OrderRow;
    }
  }

  if (!order) return { error: "Could not start that order." as const };
  if (order.web_checkout_request_hash !== hash || order.stripe_account_id !== sellable.stripe_account_id ||
      order.seller_user_id !== sellerId || !order.web_checkout_expires_at) {
    return { error: "This checkout changed. Refresh to start a new order." as const };
  }
  const orderId = order.id;
  const origin = await checkoutOrigin();
  const receipt = `${origin}/vendors/${sellable.vendor_slug}/orders/${orderId}`;
  if (order.paid_at) return { error: null, url: receipt, local: true as const };
  if (order.status !== "pending") return { error: "This checkout closed. Refresh to start a new order." as const };
  const stripeAccount = sellable.stripe_account_id;
  try {
    if (await stallCheckoutOwner(db, sellable.vendor_id, stripeAccount) !== sellerId) {
      return { error: "This vendor cannot take a card yet." as const };
    }
    if (order.stripe_checkout_session_id) {
      const session = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id, {}, { stripeAccount });
      if (session.payment_status === "paid") {
        await recordStallCheckout(session, stripeAccount);
        return { error: null, url: receipt, local: true as const };
      }
      if (session.status === "open" && session.url &&
          await stallCheckoutOwner(db, sellable.vendor_id, stripeAccount) === sellerId) {
        return { error: null, url: session.url };
      }
      return { error: "This checkout is no longer open. Check your orders before starting again." as const };
    }
    if (!checkoutCanStillOpen(order.web_checkout_expires_at)) {
      return { error: "This checkout window is closing. Refresh to see available times." as const };
    }
    let session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        // Request parameters must be stable for repeated delivery of this form.
        integration_identifier: `marketregular_stall_checkout_${orderId.slice(0, 8).replace(/\d/g, (digit) => String.fromCharCode(103 + Number(digit)))}`,
        expires_at: Math.floor(Date.parse(order.web_checkout_expires_at) / 1000),
        customer_email: order.buyer_email ?? undefined,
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
          submit: { message: "This pays the vendor." },
        },
        metadata: {
          kind: "stall_order",
          order_id: orderId,
          vendor_id: sellable.vendor_id,
        },
        line_items: [
          {
            quantity: order.quantity,
            price_data: {
              currency: "cad",
              unit_amount: order.unit_price_cents,
              product_data: {
                name: order.item_name.slice(0, 120),
              },
            },
          },
          {
            quantity: 1,
            price_data: {
              currency: "cad",
              unit_amount: order.service_fee_cents,
              product_data: {
                name: "Service fee",
                description: SITE_NAME,
              },
            },
          },
        ],
        payment_intent_data: {
          application_fee_amount: order.commission_cents + order.service_fee_cents,
        },
        success_url: `${receipt}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/vendors/${sellable.vendor_slug}/buy/${sellable.id}?cancelled=1`,
      },
      {
        stripeAccount,
        idempotencyKey: `stall-order-${orderId}`,
      },
    );
    const saved = await db
      .from("orders")
      .update({ stripe_checkout_session_id: session.id })
      .eq("id", orderId)
      .eq("status", "pending")
      .is("stripe_checkout_session_id", null)
      .select("id");
    if (saved.error) throw new Error("checkout session could not be linked");
    if (!saved.data?.length) {
      const current = await loadOrder(orderId);
      if (current?.stripe_checkout_session_id !== session.id) throw new Error("checkout session changed");
      session = await stripe.checkout.sessions.retrieve(session.id, {}, { stripeAccount });
    }
    if (await stallCheckoutOwner(db, sellable.vendor_id, stripeAccount) !== sellerId) {
      await settleOpenWebCheckout(session.id, stripeAccount, true);
      return { error: "This vendor cannot take a card yet." as const };
    }
    if (session.payment_status === "paid") {
      await recordStallCheckout(session, stripeAccount);
      return { error: null, url: receipt, local: true as const };
    }
    if (session.status !== "open" || !session.url) {
      return { error: "This checkout is no longer open. Check your orders before starting again." as const };
    }
    return { error: null, url: session.url };
  } catch (err) {
    console.error("vendor checkout", stripeErrorCode(err) || "checkout could not be opened");
    return { error: "Could not open that payment. Try again on this page to reuse the checkout." as const };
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
  attemptId: string;
  pickup: PickupWindow | null;
  hash: string;
  existing: OrderRow | null;
}) {
  const db = service();
  if (!db) return { error: "Payments are not available yet." as const };
  const { details, sellable, buyerId } = input;
  if (details.fulfillment === "delivery") return { error: "Delivery is not available." as const };
  const { data: owner } = await db
    .from("vendors")
    .select("claimed_by")
    .eq("id", sellable.vendor_id)
    .eq("status", "published")
    .eq("selling_approved", true)
    .maybeSingle();
  if (typeof owner?.claimed_by !== "string") {
    return { error: "This vendor cannot take a reservation yet." as const };
  }
  const origin = checkoutOrigin();
  const result = (id: string) => ({
    error: null,
    url: `${origin}/vendors/${sellable.vendor_slug}/orders/${id}`,
    reserved: true as const,
  });
  if (input.existing?.seller_user_id === owner.claimed_by) return result(input.existing.id);
  if (input.existing) return { error: "This reservation changed. Refresh to try again." as const };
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
      market_id: details.marketId,
      market_name: details.marketName,
      terms_snapshot: sellable.offer_terms,
      buyer_email: input.email,
      status: "reserved",
      paid_at: new Date().toISOString(),
      service_fee_cents: 0,
      commission_cents: 0,
      commission_bps: 0,
      flat_fee_cents: 0,
      pickup_starts_at: input.pickup?.startsAt,
      pickup_ends_at: input.pickup?.endsAt,
      stripe_account_id: sellable.stripe_account_id || null,
      web_checkout_attempt_id: input.attemptId,
      web_checkout_request_hash: input.hash,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const { data } = await db.from("orders").select("id, web_checkout_request_hash, seller_user_id")
      .eq("buyer_id", buyerId).eq("vendor_id", sellable.vendor_id).eq("menu_item_id", sellable.id)
      .eq("web_checkout_attempt_id", input.attemptId).maybeSingle();
    if (data?.web_checkout_request_hash === input.hash && data.seller_user_id === owner.claimed_by) {
      return result(data.id);
    }
  }
  if (error || !inserted) return { error: "Could not save that reservation." as const };
  const order = await loadOrder(inserted.id as string);
  if (order) await sendReservedOrderMail(order);
  return result(inserted.id);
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
  if (!order.confirmed_at) return { error: "Confirm this order first." as const };
  if (!orderCanBeMarkedReady({
    status: order.status,
    confirmedAt: order.confirmed_at,
    pickedUpAt: order.picked_up_at,
    disputedAt: order.disputed_at,
    pickupEndsAt: order.pickup_ends_at,
  })) {
    if (order.pickup_ends_at && Date.parse(order.pickup_ends_at) <= Date.now()) {
      return { error: "The pickup window closed." as const };
    }
    return { error: "That order is not ready to hand over." as const };
  }
  if (!order.ready_at) {
    const readyAt = new Date().toISOString();
    const { data: ready, error } = await db
      .from("orders")
      .update({ ready_at: readyAt })
      .eq("id", order.id)
      .in("status", ["paid", "partially_refunded", "reserved"])
      .not("confirmed_at", "is", null)
      .is("picked_up_at", null)
      .is("ready_at", null)
      .is("disputed_at", null)
      .or(`pickup_ends_at.is.null,pickup_ends_at.gt.${readyAt}`)
      .select("id");
    if (error) return { error: "Could not mark that order ready." as const };
    if (!ready?.length) {
      const current = await loadOrder(order.id);
      if (current?.disputed_at) {
        return { error: "This payment is being reviewed. Respond in the payments panel above." as const };
      }
      if (current?.ready_at && orderCanBeMarkedReady({
        status: current.status,
        confirmedAt: current.confirmed_at,
        pickedUpAt: current.picked_up_at,
        disputedAt: current.disputed_at,
        pickupEndsAt: current.pickup_ends_at,
      })) {
        return { error: null };
      }
      return { error: "That order is not ready to hand over." as const };
    }
    const fresh = await loadOrder(order.id);
    if (fresh?.buyer_email && fresh.ready_at && orderCanBeMarkedReady({
      status: fresh.status,
      confirmedAt: fresh.confirmed_at,
      pickedUpAt: fresh.picked_up_at,
      disputedAt: fresh.disputed_at,
      pickupEndsAt: fresh.pickup_ends_at,
    })) {
      const context = await orderMailContext(fresh);
      if (context) await sendOrderMail({ kind: "ready", order: fresh, ...context });
    }
  }
  return { error: null };
}

export async function markOrderPickedUp(vendorId: string, orderId: string, userId: string) {
  const db = service();
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!db || !order) return { error: "That order is not yours." as const };
  if (order.disputed_at) return { error: "This payment is being reviewed." as const };
  if (order.picked_up_at) return { error: null };
  if (!order.confirmed_at || !order.ready_at) return { error: "Mark the order ready before pickup." as const };
  if (order.status !== "paid" && order.status !== "partially_refunded" && order.status !== "reserved") {
    return { error: "That order cannot be marked picked up." as const };
  }
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("orders")
    .update({ picked_up_at: now })
    .eq("id", order.id)
    .not("confirmed_at", "is", null)
    .not("ready_at", "is", null)
    .is("picked_up_at", null)
    .is("disputed_at", null)
    .select("id");
  if (error || !data?.length) return { error: "Could not mark that order picked up." as const };
  return { error: null, message: "Marked as picked up." as const };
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
  if (order.pickup_starts_at && order.pickup_ends_at &&
      Date.parse(order.pickup_starts_at) === Date.parse(starts) &&
      pickupWindowOpen(storedPickup(order), new Date())) {
    return { error: null };
  }
  const markets = await loadStallMarkets(vendorId);
  const marketId = order.market_id ?? markets.find((market) => market.name === order.market_name)?.id ?? null;
  const window = order.vendor_charge_id ? null : marketPickupWindow(
    new Date(starts), await marketSessions(vendorId, marketId, true), raw.trim().slice(11, 16),
  );
  if (!order.vendor_charge_id && (!window || window.startsAt !== starts)) {
    return { error: "Choose a pickup time during this stall’s market hours." as const };
  }
  const ends = window?.endsAt ?? await pickupEndFor(vendorId, marketId, torontoDate(new Date(starts)));
  if (!ends || Date.parse(ends) <= Date.parse(starts)) return { error: "That pickup ends before it starts." as const };
  const { error, data } = await db
    .from("orders")
    .update({
      pickup_starts_at: starts,
      pickup_ends_at: ends,
      ...(order.ready_at ? { ready_at: null } : {}),
    })
    .eq("id", order.id).in("status", ["paid", "partially_refunded", "reserved"])
    .is("picked_up_at", null).is("disputed_at", null).select("id");
  if (error || !data?.length) return { error: "Could not save the pickup time." as const };
  const fresh = await loadOrder(order.id);
  if (order.confirmed_at && fresh?.buyer_email) {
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
  const { error } = await db.from("orders").update({ stripe_payment_intent_id: paymentIntent })
    .eq("id", order.id).is("stripe_payment_intent_id", null);
  if (error) throw new Error("refund payment intent could not be saved");
  return (await loadOrder(order.id)) ?? order;
}

async function sendCancelledOrderMail(order: OrderRow, mail: "cancelled" | "declined" | "refunded" = "cancelled") {
  const context = await orderMailContext(order);
  if (!context) return;
  await sendOrderMail({ kind: mail, order, ...context });
}

export async function reconcileStallPayment(order: OrderRow) {
  const stripe = getStripe();
  const accountId = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
  const paymentIntentId = order.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntentId) return (await loadOrder(order.id)) ?? order;
  if (!["paid", "partially_refunded", "refund_pending"].includes(order.status) &&
      !(order.status === "refunded" && order.disputed_at)) {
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
    if (!order.vendor_charge_id &&
        (charge.amount_refunded > 0 || order.status === "refund_pending" || order.refund_fee_work_id)) {
      await reconcileWebRefund({ order, charge, accountId });
    }
    const disputes = await stripe.disputes.list({ charge: charge.id, limit: 10 }, { stripeAccount: accountId });
    for (const dispute of disputes.data) {
      if (dispute.status === "lost") await applyLostDispute(dispute, accountId);
      else if (dispute.status === "prevented") await applyChargeReturn(charge, accountId);
    }
    const open = disputes.data.find((dispute) => disputeStillOpen(dispute.status));
    const db = service();
    if (db && open) {
      await db
        .from("orders")
        .update({
          disputed_at: new Date(open.created * 1000).toISOString(),
        })
        .eq("id", order.id)
        .is("disputed_at", null);
    } else if (db && order.disputed_at) {
      await db.from("orders").update(
        disputeClearPatch(order, disputes.data.map((item) => item.status)),
      ).eq("id", order.id);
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

/** The stored claim time, or null when this order was not claimed. */
async function claimShopperRefund(
  orderId: string,
  cause: "shopper" | "vendor",
  webOrder?: Pick<OrderRow, "confirmed_at" | "picked_up_at">,
) {
  const db = service();
  if (!db) return null;
  const stamp = new Date().toISOString();
  const attempt = webOrder ? randomUUID() : null;
  let claim = db
    .from("orders")
    .update({
      status: "refund_pending",
      refund_cause: cause,
      refund_pending_at: stamp,
      refund_attempt_id: attempt,
    })
    .eq("id", orderId)
    .in("status", ["paid", "partially_refunded"])
    .is("disputed_at", null);
  if (webOrder) {
    claim = webOrder.confirmed_at
      ? claim.eq("confirmed_at", webOrder.confirmed_at)
      : claim.is("confirmed_at", null);
    claim = webOrder.picked_up_at
      ? claim.eq("picked_up_at", webOrder.picked_up_at)
      : claim.is("picked_up_at", null);
  }
  const { data, error } = await claim.select("refund_pending_at");
  if (error) throw new Error("vendor refund was not recorded");
  const stored = data?.[0]?.refund_pending_at;
  return data?.length ? { stamp: typeof stored === "string" ? stored : stamp, attempt } : null;
}

async function releaseShopperRefund(order: OrderRow) {
  const db = service();
  if (!db) return;
  const status = order.refunded_cents > 0 ? "partially_refunded" : "paid";
  await db
    .from("orders")
    .update({ status, refund_pending_at: null })
    .eq("id", order.id)
    .eq("status", "refund_pending");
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
      { stripeAccount: target.accountId, idempotencyKey: cartRefundIdempotencyKey(order.id, claimed.stamp) },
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
  if (order.picked_up_at) return { error: "This order was already picked up." as const };
  if (order.status === "refunded" || order.status === "cancelled") return { error: null };
  if (order.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
  if (order.status === "reserved") {
    let cancel = db
      .from("orders")
      .update({
        status: "cancelled",
        refund_cause: cause,
        ...(cause === "vendor" ? { declined_at: new Date().toISOString() } : {}),
      })
      .eq("id", order.id)
      .eq("status", "reserved")
      .is("disputed_at", null)
      .is("picked_up_at", null);
    cancel = order.confirmed_at ? cancel.eq("confirmed_at", order.confirmed_at) : cancel.is("confirmed_at", null);
    const { data, error } = await cancel.select("id");
    if (error || !data?.length) {
      const current = await loadOrder(order.id);
      if (current?.picked_up_at) return { error: "This order was already picked up." as const };
      return { error: "That order can no longer be cancelled." as const };
    }
    await sendCancelledOrderMail(order, mail);
    return { error: null, message: "The reservation is cancelled. Nothing was charged." as const };
  }
  if (order.vendor_charge_id) return refundCartPaidOrder(order, cause, mail);
  if (order.status !== "paid" && order.status !== "partially_refunded") {
    return { error: "That order cannot be refunded." as const };
  }
  const claimed = await claimShopperRefund(order.id, cause, order);
  if (!claimed) {
    const again = await loadOrder(order.id);
    if (again?.status === "refund_pending") return { error: null, message: "The refund is on its way." as const };
    return { error: "That order can no longer be refunded." as const };
  }
  try {
    const outcome = await reconcilePendingRefund(order.id);
    if (outcome === "failed") return { error: "Could not refund that order." as const };
    if (outcome === "refunded") return { error: null };
  } catch (err) {
    // Stripe may have accepted the request. The sweep must inspect and replay
    // the same attempt, never reopen the order on an ambiguous error.
    console.error("vendor refund pending", order.id, stripeErrorCode(err) || "reconciliation");
  }
  return { error: null, message: "The refund is on its way." as const };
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
  const anchor = orderConfirmAnchor(order);
  const clock = new Date();
  const requiresWindow = !order.vendor_charge_id &&
    (order.fulfillment === "preorder" || !!order.web_checkout_request_hash);
  if (requiresWindow) {
    const problem = webConfirmationCause(order.fulfillment, storedPickup(order), clock);
    if (problem === "schedule") return { error: "Save a pickup time before confirming this preorder." as const };
    if (problem === "closed") {
      const refund = await refundHeldOrder(order, "vendor");
      if (refund.error) return refund;
      return { error: "The pickup window closed. This order has been cancelled." as const };
    }
  }
  if (confirmationExpired(anchor, null)) {
    const refund = await refundHeldOrder(order, "vendor");
    if (refund.error) return refund;
    return { error: "That order was open for 24 hours, so it was cancelled." as const };
  }
  const now = clock.toISOString();
  let write = db
    .from("orders")
    .update({ confirmed_at: now })
    .eq("id", order.id)
    .in("status", ["paid", "partially_refunded", "reserved"])
    .is("confirmed_at", null)
    .is("declined_at", null)
    .is("disputed_at", null);
  if (requiresWindow && order.pickup_ends_at && order.pickup_starts_at) {
    write = write.eq("pickup_starts_at", order.pickup_starts_at)
      .eq("pickup_ends_at", order.pickup_ends_at).gt("pickup_ends_at", now);
  }
  const { data, error } = await write.select("id");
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

export async function refundConfirmedStallOrder(
  vendorId: string, orderId: string, userId: string, cause: "shopper" | "vendor",
) {
  const order = await ownedOrder(vendorId, orderId, userId);
  if (!order) return { error: "That order is not yours." as const };
  if (!order.confirmed_at) return { error: "Confirm or decline this order first." as const };
  return refundHeldOrder(order, cause, "refunded");
}

export async function reportVendorNoShow(orderId: string, buyerId: string) {
  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== buyerId) return { error: "That order is missing." as const };
  if (
    !shopperNoShowAllowed({
      status: order.status,
      confirmedAt: order.confirmed_at,
      pickedUpAt: order.picked_up_at,
      pickupStartsAt: order.pickup_starts_at,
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
  visit: (id: string) => Promise<unknown>,
) {
  const seen = new Set<string>();
  let after: string | null = null;
  let failures = 0;
  for (;;) {
    const rows = await load(after);
    if (!rows?.length) return failures;
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      try {
        await visit(row.id);
      } catch (err) {
        failures += 1;
        console.error("order sweep item", row.id, err instanceof Error ? err.message : "failed");
      }
    }
    const next = rows[rows.length - 1]?.cursor ?? null;
    if (!next || next === after || rows.length < SWEEP_PAGE) return failures;
    after = next;
  }
}

function sweepRows(result: { data: Array<{ id?: string }> | null; error: { code?: string } | null }) {
  if (result.error) throw new Error(`order sweep query failed (${result.error.code || "database"})`);
  return (result.data ?? []).flatMap((row) =>
    typeof row.id === "string" ? [{ id: row.id, cursor: row.id }] : [],
  );
}

async function settleOpenWebCheckout(sessionId: string, account: string, pause: boolean) {
  const stripe = getStripe();
  if (!stripe) throw new Error("vendor checkout reconciliation needs Stripe");
  const options = { stripeAccount: account };
  let session = await stripe.checkout.sessions.retrieve(sessionId, {}, options);
  if (pause && session.status === "open") {
    try {
      session = await stripe.checkout.sessions.expire(sessionId, {}, options);
    } catch (error) {
      // Payment or expiry can win while the operator is pausing the vendor.
      session = await stripe.checkout.sessions.retrieve(sessionId, {}, options);
      if (session.status === "open") throw error;
    }
  }
  if (session.payment_status === "paid") await recordStallCheckout(session, account);
  else if (session.status === "expired") await expireStallCheckout(session);
}

export async function pauseStallCheckouts(vendorId: string) {
  const failures = await reconcileOpenCheckouts(vendorId, true);
  if (failures) throw new Error("some vendor checkouts still need reconciliation");
}

async function reconcileOpenCheckouts(vendorId?: string, forcePause = false) {
  const stripe = getStripe();
  const db = service();
  if (!db) throw new Error("checkout reconciliation database is unavailable");
  const drafts = db.from("orders").update({ status: "expired" })
    .eq("status", "pending").is("stripe_checkout_session_id", null)
    .lte("web_checkout_expires_at", new Date().toISOString());
  const { error: draftError } = await (vendorId ? drafts.eq("vendor_id", vendorId) : drafts);
  if (draftError) throw new Error("expired checkout drafts could not be closed");
  return drainOrders(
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
      return sweepRows(await query);
    },
    async (id) => {
      const order = await loadOrder(id);
      const sessionId = order?.stripe_checkout_session_id;
      if (!order || order.status !== "pending" || !sessionId) return;
      const account = order.stripe_account_id ?? (await stallAccountId(order.vendor_id));
      if (!stripe || !account) throw new Error("checkout account is unavailable");
      const currentSeller = forcePause ? null : await stallCheckoutOwner(db, order.vendor_id, account);
      await settleOpenWebCheckout(sessionId, account, forcePause || !currentSeller ||
        (!!order.seller_user_id && currentSeller !== order.seller_user_id));
    },
  );
}

const AWAITING_CONFIRM = ["paid", "partially_refunded", "reserved"];

async function remindUnconfirmedOrder(id: string, now: Date) {
  const db = service();
  if (!db) return;
  const order = await loadOrder(id);
  if (!order || order.disputed_at || order.declined_at || !AWAITING_CONFIRM.includes(order.status)) return;
  if (!confirmReminderDue(orderConfirmAnchor(order), order.confirmed_at, now)) return;
  const { data, error } = await db
    .from("orders")
    .update({ confirm_reminded_at: now.toISOString() })
    .eq("id", order.id)
    .in("status", AWAITING_CONFIRM)
    .is("confirm_reminded_at", null)
    .is("confirmed_at", null)
    .is("declined_at", null)
    .select("id");
  if (error) throw new Error("order reminder could not be recorded");
  if (!data?.length) return;
  const context = await orderMailContext(order);
  if (context) await sendOrderMail({ kind: "reminder", order, ...context });
}

async function refundList(
  stripe: NonNullable<ReturnType<typeof getStripe>>,
  paymentIntentId: string,
  accountId: string,
) {
  const listed = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 }, { stripeAccount: accountId });
  return listed.data.map((refund) => ({
    status: refund.status ?? "",
    amount: refund.amount,
  }));
}

async function reconcileCartPendingRefund(order: OrderRow) {
  const stripe = getStripe();
  const db = service();
  if (!stripe || !db || !order.vendor_charge_id) return;
  const { data: row } = await db
    .from("vendor_charges")
    .select("service_fee_cents, stripe_account_id, stripe_payment_intent_id")
    .eq("id", order.vendor_charge_id)
    .maybeSingle();
  const accountId = typeof row?.stripe_account_id === "string" ? row.stripe_account_id : null;
  const paymentIntent = typeof row?.stripe_payment_intent_id === "string" ? row.stripe_payment_intent_id : null;
  if (!accountId || !paymentIntent) return;
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent,
    { expand: ["latest_charge"] },
    { stripeAccount: accountId },
  );
  const latest = intent.latest_charge;
  if (!latest || typeof latest === "string") return;
  const refunds = await refundList(stripe, paymentIntent, accountId);
  if (latest.amount_refunded > 0) await applyCartChargeReturn(latest, latest.amount_refunded, accountId);
  const fresh = (await loadOrder(order.id)) ?? order;
  if (fresh.status !== "refund_pending") return;
  const action = pendingLineRefundAction({
    line: { chargeCents: fresh.charge_cents, refundedCents: fresh.refunded_cents },
    serviceFeeCents: Number(row?.service_fee_cents ?? 0),
    refunds,
  });
  if (action === "wait" || action === "record") return;
  if (action === "release") {
    await releaseFailedRefund(fresh);
    return;
  }
  const target = await cartLineRefundCents(order.vendor_charge_id, order.id);
  if (!target || target.amount <= 0) {
    await releaseFailedRefund(fresh);
    return;
  }
  const refund = await stripe.refunds.create(
    { payment_intent: target.paymentIntentId, amount: target.amount },
    { stripeAccount: target.accountId, idempotencyKey: cartRefundIdempotencyKey(order.id, fresh.refund_pending_at) },
  );
  if (refund.status === "succeeded") {
    const again = await stripe.paymentIntents.retrieve(
      target.paymentIntentId,
      { expand: ["latest_charge"] },
      { stripeAccount: target.accountId },
    );
    const charged = again.latest_charge;
    if (charged && typeof charged === "object") {
      await applyCartChargeReturn(charged, charged.amount_refunded, target.accountId);
    }
    return;
  }
  if (refund.status === "failed" || refund.status === "canceled") await releaseFailedRefund(fresh);
}

async function reconcilePendingRefund(id: string) {
  const order = await loadOrder(id);
  if (!order || order.status !== "refund_pending") return;
  if (order.vendor_charge_id) {
    await reconcileCartPendingRefund(order);
    return;
  }
  const stripe = getStripe();
  const prepared = await ensurePaymentIntent(order);
  const accountId = await chargeAccountId(prepared);
  const paymentIntent = prepared.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntent) throw new Error("refund payment is missing");
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent,
    { expand: ["latest_charge"] },
    { stripeAccount: accountId },
  );
  const latest = intent.latest_charge;
  if (!latest || typeof latest === "string") throw new Error("refund charge is missing");
  return reconcileWebRefund({ order: prepared, charge: latest, accountId, create: true });
}

async function reconcilePendingRefundFee(id: string) {
  const order = await loadOrder(id);
  if (!order?.refund_fee_work_id || order.vendor_charge_id) return;
  const stripe = getStripe();
  const accountId = await chargeAccountId(order);
  const paymentIntent = order.stripe_payment_intent_id;
  if (!stripe || !accountId || !paymentIntent) throw new Error("application fee payment is missing");
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntent, { expand: ["latest_charge"] }, { stripeAccount: accountId },
  );
  const charge = intent.latest_charge;
  if (!charge || typeof charge === "string") throw new Error("application fee charge is missing");
  await settleRecordedRefundFee(charge, accountId, order);
}

async function refreshInactiveStallAccounts() {
  const db = service();
  if (!db || !getStripe()) return 0;
  return sweepInactiveStallAccounts(db, (row) => refreshStallCapabilities(row.vendor_id, row.stripe_account_id));
}

export async function sweepOrderDeadlines(now = new Date(), vendorId?: string) {
  const db = service();
  if (!db) throw new Error("order sweep database is unavailable");
  let failures = await reconcileOpenCheckouts(vendorId);
  const refundCutoff = new Date(now.getTime() - REFUND_PENDING_GRACE_MS).toISOString();
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .eq("status", "refund_pending")
        .or(`refund_pending_at.lt.${refundCutoff},and(refund_pending_at.is.null,created_at.lt.${refundCutoff})`)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    (id) => reconcilePendingRefund(id),
  );
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db.from("orders").select("id")
        .not("refund_fee_work_id", "is", null)
        .in("status", ["paid", "partially_refunded", "refund_pending", "refunded"])
        .order("id").limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    reconcilePendingRefundFee,
  );
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db.from("orders").select("id").eq("web_fee_pending", true)
        .is("refund_fee_work_id", null).order("id").limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order?.web_fee_pending || order.refund_fee_work_id) return;
      const account = await chargeAccountId(order);
      if (!account || !order.stripe_checkout_session_id) throw new Error("fee reconciliation payment is missing");
      await settleOpenWebCheckout(order.stripe_checkout_session_id, account, false);
    },
  );
  failures += await drainOrders(
    async (after) => {
      let query = db.from("orders").select("id")
        .is("vendor_charge_id", null).not("web_checkout_request_hash", "is", null)
        .in("fulfillment", ["pickup", "preorder"]).in("status", AWAITING_CONFIRM)
        .is("confirmed_at", null).is("declined_at", null).is("disputed_at", null)
        .lte("pickup_ends_at", now.toISOString()).order("id").limit(SWEEP_PAGE);
      if (vendorId) query = query.eq("vendor_id", vendorId);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order || order.confirmed_at || pickupWindowOpen(storedPickup(order), now)) return;
      const refund = await refundHeldOrder(order, "vendor");
      if (refund.error) throw new Error("closed pickup could not be refunded");
    },
  );
  const remindCutoff = new Date(now.getTime() - CONFIRM_REMINDER_MS).toISOString();
  failures += await drainOrders(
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
      return sweepRows(await query);
    },
    (id) => remindUnconfirmedOrder(id, now),
  );
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .in("status", ["paid", "partially_refunded"])
        .is("confirmed_at", null)
        .is("declined_at", null)
        .is("disputed_at", null)
        .lt("paid_at", cutoff)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order || !confirmationExpired(orderConfirmAnchor(order), order.confirmed_at, now)) return;
      const refund = await refundHeldOrder(order, "vendor");
      if (refund.error) throw new Error("unconfirmed order could not be cancelled");
    },
  );
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .eq("status", "reserved")
        .is("confirmed_at", null)
        .is("declined_at", null)
        .is("disputed_at", null)
        .lt("created_at", cutoff)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
    },
    async (id) => {
      const order = await loadOrder(id);
      if (!order || !confirmationExpired(orderConfirmAnchor(order), order.confirmed_at, now)) return;
      const refund = await refundHeldOrder(order, "vendor");
      if (refund.error) throw new Error("unconfirmed order could not be cancelled");
    },
  );
  failures += await drainOrders(
    async (after) => {
      const vendor = sweepVendorFilter(vendorId);
      let query = db
        .from("orders")
        .select("id")
        .in("status", ["paid", "partially_refunded", "reserved"])
        .not("confirmed_at", "is", null)
        .is("picked_up_at", null)
        .is("disputed_at", null)
        .lte("pickup_ends_at", now.toISOString())
        .or(`pickup_starts_at.is.null,pickup_starts_at.lte.${now.toISOString()}`)
        .order("id")
        .limit(SWEEP_PAGE);
      if (vendor) query = query.eq(vendor.column, vendor.value);
      if (after) query = query.gt("id", after);
      return sweepRows(await query);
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
      const { error } = await db.from("orders").update({ picked_up_at: now.toISOString() })
        .eq("id", order.id)
        .in("status", ["paid", "partially_refunded", "reserved"])
        .not("confirmed_at", "is", null)
        .is("picked_up_at", null)
        .is("disputed_at", null);
      if (error) throw new Error("order pickup could not be recorded");
    },
  );
  if (!vendorId) failures += await refreshInactiveStallAccounts();
  if (failures) throw new Error(`order sweep had ${failures} failed items`);
}
