import { LEGAL_EFFECTIVE, SITE_NAME } from "@/lib/constants";
import { LAUNCH_CITY } from "@/lib/launch";
import { validSaveSlug } from "@/lib/listing-saves";
import { menuCategoryLabel } from "@/lib/product-categories";
import { menuItemPhotoPairKey } from "@/lib/menu-item-photo-match";
import { reservesAtStall, visiblePriceCents } from "@/lib/product-hits";
import { inSeason } from "@/lib/schedule";

/**
 * Every stall: 4% of the item subtotal plus $0.25, taken from the vendor on the
 * charge. Shoppers also pay a service fee of $0.50 under $15, or $0.99 at $15
 * and up. That service fee is not part of the 4%. The $0.70 fallback is reserved
 * and is not charged.
 *
 * The 4% and $0.25 come back only when the vendor causes the cancellation.
 * A shopper cancel, or a refund with no recorded cause, leaves them in place.
 *
 * Public Buy also needs published_menus.can_buy, selling turned on, a published
 * roster market, and an active card account. A new owner turns selling on.
 * Assigning that same owner again leaves an admin's off switch in place.
 * Alcohol reservations do not charge a card.
 */
export const VENDOR_SALES_OPEN = true;
/**
 * The phone app's multi-stall checkout is not ready. Website Buy stays open.
 * Flip this only after the cart bugs listed in docs/site-structure.md are fixed.
 */
export const APP_CHECKOUT_OPEN = false;

export const DEFAULT_COMMISSION_BPS = 400;
/** $0.25 on every paid order, from the vendor, on top of the 4%. */
export const DEFAULT_FLAT_CENTS = 25;
/** A vendor has this long to confirm a paid order or a reservation. */
export const CONFIRM_WINDOW_MS = 24 * 60 * 60 * 1000;
/** One reminder to the vendor, six hours before an unconfirmed order is cancelled. */
export const CONFIRM_REMINDER_MS = 18 * 60 * 60 * 1000;
/**
 * Leave a refund alone this long, so the sweep does not race the request that started it.
 * A card refund can report succeeded and then fail. The platform fee stays put until a
 * succeeded refund is at least this old.
 */
export const REFUND_PENDING_GRACE_MS = 15 * 60 * 1000;
export const SERVICE_FEE_THRESHOLD_CENTS = 1500;
export const SERVICE_FEE_UNDER_CENTS = 50;
export const SERVICE_FEE_AT_LEAST_CENTS = 99;
/** Reserved if small orders dominate. Not charged. */
export const SERVICE_FEE_FALLBACK_CENTS = 70;
export const MIN_CHARGE_CENTS = 100;

/** True when this account agreed on or after the date at the top of the terms. */
export function termsAreCurrent(acceptedAt: string | null | undefined, effective = LEGAL_EFFECTIVE) {
  if (!acceptedAt) return false;
  const accepted = Date.parse(acceptedAt);
  const start = Date.parse(effective);
  return Number.isFinite(accepted) && Number.isFinite(start) && accepted >= start;
}
/** O. Reg. 17/05, s. 31. The internet-agreement rules apply above this total. */
export const INTERNET_AGREEMENT_CENTS = 5000;
export const MAX_QUANTITY = 20;
export const MAX_TERMS = 4000;
export const MAX_NOTE = 500;
export const MAX_PICKUP_NAME = 80;
export const MAX_MARKET_NAME = 160;

export type Fulfillment = "delivery" | "pickup" | "preorder";

export type FeeParts = {
  commissionCents: number;
  flatCents: number;
  serviceFeeCents: number;
  voided: boolean;
};

export type OpenFee = {
  earnedOn: string;
  commissionCents: number;
  flatCents: number;
  serviceFeeCents: number;
  voided: boolean;
};

export type CheckoutOffers = {
  delivery: boolean;
  pickup: boolean;
  preorder: boolean;
};

export type DeliveryAddress = {
  name: string;
  line1: string;
  city: string;
  region: string;
  postal: string;
};

export type CheckoutDetails = {
  fulfillment: Fulfillment;
  quantity: number;
  note: string | null;
  pickupName: string;
  marketId: string | null;
  marketName: string | null;
  delivery: DeliveryAddress | null;
};

export type SaleMenu = {
  forSale: boolean;
  priceCents: number | null;
  pickup: boolean;
  preorder: boolean;
  alcohol: boolean;
};

function wholeCents(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} is not a whole number of cents.`);
  }
}

export type FeeSchedule = {
  commissionBps: number;
  flatCents: number;
};

export const DEFAULT_FEE_SCHEDULE: FeeSchedule = {
  commissionBps: DEFAULT_COMMISSION_BPS,
  flatCents: DEFAULT_FLAT_CENTS,
};

export type FeeOverride = {
  introBps: number;
  standardBps: number;
  flatCents: number;
  introUntil: string | null;
};

function commissionBps(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new Error("Commission rate is not allowed.");
  }
}

/** 4% of the item subtotal plus the stall's flat fee. The service fee is not in the base. */
export function commissionCents(subtotalCents: number, schedule: FeeSchedule = DEFAULT_FEE_SCHEDULE) {
  wholeCents(subtotalCents, "Subtotal");
  wholeCents(schedule.flatCents, "Flat fee");
  commissionBps(schedule.commissionBps);
  return Math.round((subtotalCents * schedule.commissionBps) / 10_000) + schedule.flatCents;
}

/** $0.50 under $15, $0.99 at $15 and up. Compared to the item subtotal. */
export function serviceFeeCents(subtotalCents: number) {
  wholeCents(subtotalCents, "Subtotal");
  if (subtotalCents < SERVICE_FEE_THRESHOLD_CENTS) return SERVICE_FEE_UNDER_CENTS;
  return SERVICE_FEE_AT_LEAST_CENTS;
}

export function checkoutTotalCents(subtotalCents: number) {
  return subtotalCents + serviceFeeCents(subtotalCents);
}

/** Commission plus the shopper service fee. Stripe's processing fee is not included. */
export function applicationFeeCents(subtotalCents: number, schedule: FeeSchedule = DEFAULT_FEE_SCHEDULE) {
  return commissionCents(subtotalCents, schedule) + serviceFeeCents(subtotalCents);
}

export function scheduleForOverride(override: FeeOverride | null, now = new Date()): FeeSchedule {
  if (!override) return DEFAULT_FEE_SCHEDULE;
  const until = override.introUntil ? Date.parse(override.introUntil) : Number.NaN;
  const inIntro = !override.introUntil || (Number.isFinite(until) && now.getTime() < until);
  return {
    commissionBps: inIntro ? override.introBps : override.standardBps,
    flatCents: override.flatCents,
  };
}

/**
 * Text Stripe can print on a card statement. A name that is too short, or has
 * no letter left after the special characters are removed, is left for the
 * stall to enter during setup.
 */
/** A Canadian number Stripe can store. Anything else is left for the stall to type. */
export function canadianPhone(raw: string | null | undefined) {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(local)) return null;
  return `+1${local}`;
}

/** Stripe rejects these hosts and cancels the rest of the profile update with them. */
export function stripeProfileUrl(raw: string | null | undefined) {
  if (!raw || !raw.startsWith("https://")) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
    if (
      host === "example.com" ||
      host === "example.org" ||
      host === "example.net" ||
      host === "localhost" ||
      host === "127.0.0.1"
    ) {
      return null;
    }
  } catch {
    return null;
  }
  return raw;
}

export function cardStatementDescriptor(name: string) {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[A-Za-z]/.test(cleaned)) return null;
  const clipped = cleaned.slice(0, 22).trim();
  if (clipped.length < 5) return null;
  return clipped;
}

export type CardStatement = {
  descriptor: string;
  prefix: string;
  suffix: string | null;
};

/**
 * Cards show a short prefix, an asterisk, a space, and a suffix. The whole
 * line is 22 characters. The account descriptor matches the prefix so a long
 * name is not cut at 10 characters and then repeated.
 */
export function cardStatementParts(name: string): CardStatement | null {
  const full = cardStatementDescriptor(name);
  if (!full) return null;
  if (full.length <= 10) return { descriptor: full, prefix: full, suffix: null };
  const space = full.lastIndexOf(" ", 10);
  let prefix = (space >= 5 ? full.slice(0, space) : full.slice(0, 10)).trim();
  if (prefix.length < 5 || prefix.length > 10 || !/[A-Za-z]/.test(prefix)) {
    prefix = full.slice(0, 10).trim();
  }
  if (prefix.length < 5 || prefix.length > 10 || !/[A-Za-z]/.test(prefix)) return null;
  const rest = full.slice(prefix.length).trim();
  const room = 22 - prefix.length - 2;
  if (!rest || room < 1 || !/[A-Za-z]/.test(rest)) return { descriptor: prefix, prefix, suffix: null };
  let suffix = rest.slice(0, room).trim();
  if (rest.length > room) {
    const word = suffix.lastIndexOf(" ");
    if (word >= 1 && /[A-Za-z]/.test(suffix.slice(0, word))) suffix = suffix.slice(0, word).trim();
  }
  if (!suffix || !/[A-Za-z]/.test(suffix)) return { descriptor: prefix, prefix, suffix: null };
  return { descriptor: prefix, prefix, suffix };
}

/** Year one ends 12 calendar months after the first paid order. */
export function introUntilFromFirstPaid(paidAt: Date) {
  const next = new Date(paidAt.getTime());
  next.setUTCMonth(next.getUTCMonth() + 12);
  return next.toISOString();
}

/** The menu price in CAD, ignoring tax Stripe may add on top. */
export function checkoutAmountMatches(
  currency: string | null | undefined,
  amountSubtotal: number | null | undefined,
  amountTotal: number | null | undefined,
  chargeCents: number,
) {
  if (currency?.toLowerCase() !== "cad") return false;
  const amount = amountSubtotal ?? amountTotal;
  return typeof amount === "number" && amount === chargeCents;
}

/**
 * A connected account can create its own Checkout Session and put any order id
 * in the metadata. Only the session this app stored, on that vendor's account,
 * can pay or expire the order. A missing event account still has to match the
 * stored session id.
 */
export function stallCheckoutBinds(input: {
  storedSessionId: string | null;
  sessionId: string;
  eventAccount: string | null;
  vendorAccount: string | null;
}) {
  if (!input.storedSessionId || input.storedSessionId !== input.sessionId) return false;
  if (!input.vendorAccount) return false;
  if (input.eventAccount && input.eventAccount !== input.vendorAccount) return false;
  return true;
}

export function stallExpireBinds(storedSessionId: string | null, sessionId: string) {
  return storedSessionId !== null && storedSessionId === sessionId;
}

/** Stall fees are charged on the platform account, and only for a session we opened. */
export function platformFeeBinds(input: {
  eventAccount: string | null;
  currency: string | null | undefined;
  expectedVendorId: string | null;
  expectedAmountCents: number | null;
  sessionVendorId: string | null;
  paidAmountCents: number | null;
}) {
  if (input.eventAccount) return false;
  if (input.currency?.toLowerCase() !== "cad") return false;
  if (!input.expectedVendorId || input.expectedAmountCents == null) return false;
  if (!input.sessionVendorId || input.paidAmountCents == null) return false;
  return (
    input.sessionVendorId === input.expectedVendorId &&
    input.paidAmountCents === input.expectedAmountCents
  );
}

/** Money already back with the buyer. A later reversal does not shrink an earlier one. */
export function returnedCents(chargeCents: number, alreadyCents: number, incomingCents: number) {
  wholeCents(chargeCents, "Charge");
  wholeCents(alreadyCents, "Refund");
  wholeCents(incomingCents, "Reversal");
  return Math.min(chargeCents, Math.max(alreadyCents, incomingCents));
}

/** A later refund event must not restore credit a larger refund already removed. */
export function feeCreditAfterReturn(storedCents: number, chargeCents: number, returned: number) {
  const remaining = chargeCents - Math.min(chargeCents, Math.max(0, returned));
  if (remaining >= storedCents) return { action: "keep" as const };
  if (remaining >= 1) return { action: "lower" as const, amountCents: remaining };
  return { action: "drop" as const };
}

export function itemRefundedCents(subtotalCents: number, serviceCents: number, stripeRefundedCents: number) {
  wholeCents(subtotalCents, "Subtotal");
  wholeCents(serviceCents, "Service fee");
  wholeCents(stripeRefundedCents, "Refund");
  const checkout = subtotalCents + serviceCents;
  if (checkout > 0 && stripeRefundedCents >= checkout) return subtotalCents;
  return Math.min(subtotalCents, stripeRefundedCents);
}

/** The service fee comes back only when the refund covers the item and the fee. */
export function serviceFeeRefunded(subtotalCents: number, serviceCents: number, stripeRefundedCents: number) {
  wholeCents(subtotalCents, "Subtotal");
  wholeCents(serviceCents, "Service fee");
  wholeCents(stripeRefundedCents, "Refund");
  const checkout = subtotalCents + serviceCents;
  return checkout > 0 && stripeRefundedCents >= checkout;
}

export function webRefundProgress(input: {
  status: string;
  subtotal: number;
  serviceFee: number;
  refunded: number;
  serviceFeeReturned: boolean;
  verifiedReturn: number;
  failedCurrentAttempt: boolean;
  /** A failed refund can be smaller than the amount already recorded. */
  matchVerifiedReturn?: boolean;
}) {
  const { status, subtotal, serviceFee, verifiedReturn } = input;
  const incomingItem = itemRefundedCents(subtotal, serviceFee, verifiedReturn);
  const incomingFee = serviceFeeRefunded(subtotal, serviceFee, verifiedReturn);
  const refunded = input.matchVerifiedReturn
    ? incomingItem
    : returnedCents(subtotal, input.refunded, incomingItem);
  const feeReturned = input.matchVerifiedReturn
    ? incomingFee
    : input.serviceFeeReturned || incomingFee;
  const full = refunded >= subtotal && (serviceFee === 0 || feeReturned);
  const release = status === "refund_pending" &&
    (verifiedReturn >= subtotal + serviceFee || input.failedCurrentAttempt);
  const open = status === "pending" || status === "expired" || (status === "refund_pending" && !release);
  return {
    refunded,
    feeReturned,
    full,
    release,
    status: open ? status : full ? "refunded" : refunded > 0 ? "partially_refunded" : "paid",
    amountsChanged: refunded !== input.refunded || feeReturned !== input.serviceFeeReturned,
  };
}

export type LedgerFee = {
  percentCents: number;
  flatCents: number;
  serviceFeeCents: number;
  voided: boolean;
};

/**
 * Amounts written to platform_fees. The flat amount is whatever the stall's
 * schedule charged. When Stripe's application fee does not match, the charged
 * total is kept in percent_cents so the ledger still balances.
 */
export function ledgerFee(parts: FeeParts, actualApplicationFeeCents?: number | null): LedgerFee {
  const expected = parts.voided
    ? 0
    : parts.commissionCents + parts.flatCents + parts.serviceFeeCents;
  const mismatch =
    !parts.voided &&
    typeof actualApplicationFeeCents === "number" &&
    actualApplicationFeeCents !== expected;
  if (mismatch) {
    return {
      percentCents: actualApplicationFeeCents,
      flatCents: 0,
      serviceFeeCents: 0,
      voided: false,
    };
  }
  if (parts.voided) {
    return { percentCents: 0, flatCents: 0, serviceFeeCents: 0, voided: true };
  }
  return {
    percentCents: parts.commissionCents,
    flatCents: parts.flatCents,
    serviceFeeCents: parts.serviceFeeCents,
    voided: false,
  };
}

/** Cents of the application fee to return so Stripe still holds the fee on what remains. */
export function applicationFeeRefundCents(input: {
  applicationFeeCents: number;
  alreadyRefundedCents: number;
  subtotalCents: number;
  refundedSubtotalCents: number;
  schedule: FeeSchedule;
  serviceFeeCents: number;
  serviceFeeReturned: boolean;
  retainPlatformFee?: boolean;
}) {
  wholeCents(input.applicationFeeCents, "Application fee");
  wholeCents(input.alreadyRefundedCents, "Refunded fee");
  if (input.alreadyRefundedCents > input.applicationFeeCents) {
    throw new Error("Refund is outside the charge.");
  }
  const parts = feeAfterRefund({
    subtotalCents: input.subtotalCents,
    refundedSubtotalCents: input.refundedSubtotalCents,
    schedule: input.schedule,
    serviceFeeCents: input.serviceFeeCents,
    serviceFeeReturned: input.serviceFeeReturned,
    retainPlatformFee: input.retainPlatformFee,
  });
  const stillDue = parts.voided ? 0 : parts.commissionCents + parts.flatCents + parts.serviceFeeCents;
  return Math.max(0, input.applicationFeeCents - input.alreadyRefundedCents - stillDue);
}

/**
 * A vendor-caused full refund voids the 4%, the flat fee, and the service fee.
 * Any other full refund keeps the 4% and the flat fee, and returns the service
 * fee only when that fee itself was refunded to the shopper.
 */
export function feeAfterRefund(input: {
  subtotalCents: number;
  refundedSubtotalCents: number;
  schedule: FeeSchedule;
  serviceFeeCents: number;
  serviceFeeReturned?: boolean;
  retainPlatformFee?: boolean;
}): FeeParts {
  wholeCents(input.subtotalCents, "Subtotal");
  wholeCents(input.refundedSubtotalCents, "Refund");
  wholeCents(input.serviceFeeCents, "Service fee");
  if (input.refundedSubtotalCents > input.subtotalCents) {
    throw new Error("Refund is outside the charge.");
  }
  const itemRefunded =
    input.refundedSubtotalCents === input.subtotalCents && input.subtotalCents > 0;
  commissionBps(input.schedule.commissionBps);
  wholeCents(input.schedule.flatCents, "Flat fee");
  const platform = Math.round((input.subtotalCents * input.schedule.commissionBps) / 10_000);
  if (itemRefunded && input.retainPlatformFee) {
    return {
      commissionCents: platform,
      flatCents: input.schedule.flatCents,
      serviceFeeCents: input.serviceFeeReturned ? 0 : input.serviceFeeCents,
      voided: false,
    };
  }
  if (itemRefunded && input.serviceFeeReturned) {
    return { commissionCents: 0, flatCents: 0, serviceFeeCents: 0, voided: true };
  }
  if (itemRefunded) {
    return {
      commissionCents: 0,
      flatCents: 0,
      serviceFeeCents: input.serviceFeeCents,
      voided: false,
    };
  }
  const remaining = input.subtotalCents - input.refundedSubtotalCents;
  commissionBps(input.schedule.commissionBps);
  return {
    commissionCents: Math.round((remaining * input.schedule.commissionBps) / 10_000),
    flatCents: input.schedule.flatCents,
    serviceFeeCents: input.serviceFeeCents,
    voided: false,
  };
}

function openFeeAmount(fee: Pick<FeeParts, "commissionCents" | "flatCents" | "serviceFeeCents" | "voided">) {
  if (fee.voided) return 0;
  return fee.commissionCents + fee.flatCents + fee.serviceFeeCents;
}

export function feeBalanceCents(
  fees: Array<Pick<FeeParts, "commissionCents" | "flatCents" | "serviceFeeCents" | "voided">>,
  paymentsCents: number[],
) {
  const owed = fees.reduce((sum, fee) => sum + openFeeAmount(fee), 0);
  const paid = paymentsCents.reduce((sum, amount) => sum + amount, 0);
  return owed - paid;
}

/** Oldest fee the payments have not fully covered. Payments apply oldest first. */
export function earliestUncoveredEarnedOn(fees: OpenFee[], paidCents: number) {
  const open = fees
    .filter((fee) => !fee.voided)
    .slice()
    .sort((a, b) => a.earnedOn.localeCompare(b.earnedOn));
  let covered = paidCents;
  for (const fee of open) {
    const amount = openFeeAmount(fee);
    if (covered < amount) return fee.earnedOn;
    covered -= amount;
  }
  return null;
}

export function feeDueOn(earnedOn: string) {
  const year = earnedOn.slice(0, 4);
  if (!/^\d{4}$/.test(year)) return null;
  return `${year}-12-31`;
}

export function feeDueLabel(isoDate: string | null) {
  if (!isoDate || !/^\d{4}-12-31$/.test(isoDate)) return null;
  return `31 December ${isoDate.slice(0, 4)}`;
}

export function torontoDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatTorontoStamp(iso: string) {
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(instant));
}

/** Value for a datetime-local control, in Toronto time. */
export function torontoDateTimeLocal(iso: string) {
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const date = `${read("year")}-${read("month")}-${read("day")}`;
  const time = `${read("hour")}:${read("minute")}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "";
  return `${date}T${time}`;
}

function menuOffered(item: SaleMenu) {
  return (
    item.forSale &&
    item.priceCents != null &&
    item.priceCents >= MIN_CHARGE_CENTS &&
    (item.pickup || item.preorder)
  );
}

/** What the stall editor can honestly say about a public Buy or Reserve button. */
export function stallCardStatusCopy(input: {
  published: boolean;
  hasMarket: boolean;
  /** At least one roster market is published. Omitted means the markets already counted are on the site. */
  marketOnSite?: boolean;
  cardPaymentsActive: boolean;
  menus: SaleMenu[];
}) {
  if (!input.hasMarket) return "Add a market before a Buy or Reserve button can show.";
  if (input.marketOnSite === false) {
    return "This market isn’t on the site yet, so a Buy or Reserve button can’t show.";
  }
  if (!input.published) {
    return "This page has to be on the site before a Buy or Reserve button can show.";
  }
  const cards = input.menus.some((item) => menuOffered(item) && !item.alcohol);
  const alcohol = input.menus.some((item) => menuOffered(item) && item.alcohol);
  if (input.cardPaymentsActive) {
    if (cards) {
      return "Card payments are on. Buyers can pay this vendor. Pickup charges only while that market is open. Preorder is how shoppers pay before then.";
    }
    if (alcohol) {
      return "Card payments are on. Alcohol can be reserved. A Buy button shows once another item is offered for sale.";
    }
    return "Card payments are on. Buyers can pay once an item is offered for sale.";
  }
  if (alcohol) {
    return "Finish the payment setup before a Buy button can show. Alcohol can still be reserved.";
  }
  return "Finish the payment setup before a Buy button can show.";
}

export function fulfillmentLabel(value: string) {
  if (value === "delivery") return "Delivery";
  if (value === "pickup") return "Pickup";
  if (value === "preorder") return "Preorder";
  return value;
}

export function orderIsReady(status: string, readyAt?: string | null) {
  return Boolean(readyAt) && (status === "paid" || status === "partially_refunded" || status === "reserved");
}

const OPEN_DISPUTE_STATUSES = new Set([
  "needs_response",
  "warning_needs_response",
  "under_review",
  "warning_under_review",
]);

/** Lost, prevented, won, and warning closed are finished. Only these keep the order under review. */
export function disputeStillOpen(status: string) {
  return OPEN_DISPUTE_STATUSES.has(status);
}

export function orderStatusLabel(
  value: string,
  readyAt?: string | null,
  marks?: { confirmedAt?: string | null; pickedUpAt?: string | null; disputedAt?: string | null },
) {
  const open = value === "paid" || value === "partially_refunded" || value === "reserved";
  if (marks?.disputedAt) return "Under review";
  if (open && marks?.pickedUpAt) return "Picked up";
  if (open && readyAt) return "Ready for pickup";
  if (open && marks?.confirmedAt) return "Confirmed";
  if (value === "paid" || value === "partially_refunded") return "Waiting for the vendor";
  if (value === "refunded") return "Refunded";
  if (value === "refund_pending") return "Refund on the way";
  if (value === "reserved") return "Reserved";
  if (value === "cancelled") return "Cancelled";
  if (value === "pending") return "Waiting for payment";
  if (value === "expired") return "Not paid";
  return value;
}

const TORONTO = "America/Toronto";
const WEEKDAY_SHORT: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function torontoWeekday(now = new Date()) {
  const short = new Intl.DateTimeFormat("en-US", { timeZone: TORONTO, weekday: "short" }).format(now);
  return WEEKDAY_SHORT[short] ?? 0;
}

/** A Toronto wall-clock time as a UTC instant. */
export function torontoInstant(date: string, opensAt: string) {
  const hm = opensAt.slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(hm)) return null;
  const utcGuess = new Date(`${date}T${hm}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TORONTO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(utcGuess);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const shown = Date.UTC(
    Number(read("year")),
    Number(read("month")) - 1,
    Number(read("day")),
    Number(read("hour")),
    Number(read("minute")),
  );
  const wanted = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
    Number(hm.slice(0, 2)),
    Number(hm.slice(3, 5)),
  );
  return new Date(utcGuess.getTime() + (wanted - shown)).toISOString();
}

export function sameDayPickupStart(
  now: Date,
  sessions: Array<{
    weekday: number;
    opensAt: string;
    seasonStart: string | null;
    seasonEnd: string | null;
  }>,
) {
  const weekday = torontoWeekday(now);
  const opens = sessions
    .filter(
      (session) =>
        session.weekday === weekday && inSeason(now, session.seasonStart, session.seasonEnd, TORONTO),
    )
    .map((session) => session.opensAt.slice(0, 5))
    .filter((value) => /^\d{2}:\d{2}$/.test(value))
    .sort();
  const earliest = opens[0];
  if (!earliest) return null;
  const starts = torontoInstant(torontoDate(now), earliest);
  if (!starts) return null;
  const instant = Date.parse(starts);
  // Today's opening is not a pickup time once that opening has passed.
  if (!Number.isFinite(instant) || instant <= now.getTime()) return null;
  return starts;
}

/** The latest close that day, or 11:59 p.m. Toronto when the stall has no hours. */
export function pickupCloseInstant(
  day: string,
  sessions: Array<{
    weekday: number;
    closesAt: string;
    seasonStart: string | null;
    seasonEnd: string | null;
  }>,
) {
  const noon = torontoInstant(day, "12:00");
  const weekday = noon ? torontoWeekday(new Date(noon)) : null;
  const closes =
    weekday === null
      ? []
      : sessions
          .filter(
            (session) =>
              session.weekday === weekday &&
              inSeason(new Date(noon as string), session.seasonStart, session.seasonEnd, TORONTO),
          )
          .map((session) => session.closesAt.slice(0, 5))
          .filter((value) => /^\d{2}:\d{2}$/.test(value))
          .sort();
  return torontoInstant(day, closes[closes.length - 1] ?? "23:59");
}

/** A confirmed order counts as picked up only after its close, and not before its pickup start. */
export function pickupCounted(input: {
  pickupStartsAt: string | null;
  pickupEndsAt: string | null;
  now?: Date;
}) {
  const ends = input.pickupEndsAt ? Date.parse(input.pickupEndsAt) : Number.NaN;
  if (!Number.isFinite(ends)) return false;
  const now = input.now ?? new Date();
  if (now.getTime() < ends) return false;
  const starts = input.pickupStartsAt ? Date.parse(input.pickupStartsAt) : Number.NaN;
  if (Number.isFinite(starts) && now.getTime() < starts) return false;
  return true;
}

/** The later of the payment time and a clock restarted after a won dispute. */
export function confirmationAnchor(
  paidAt: string | null | undefined,
  createdAt: string | null | undefined,
  confirmAfter: string | null | undefined,
) {
  const base = paidAt ?? createdAt ?? null;
  const baseMs = base ? Date.parse(base) : Number.NaN;
  const afterMs = confirmAfter ? Date.parse(confirmAfter) : Number.NaN;
  if (Number.isFinite(afterMs) && (!Number.isFinite(baseMs) || afterMs > baseMs)) return confirmAfter ?? null;
  return Number.isFinite(baseMs) ? base : null;
}

export function confirmationDeadline(anchor: string | null) {
  const paid = anchor ? Date.parse(anchor) : Number.NaN;
  if (!Number.isFinite(paid)) return null;
  return new Date(paid + CONFIRM_WINDOW_MS).toISOString();
}

/** An open confirmed order whose pickup window has not closed. */
export function orderCanBeMarkedReady(input: {
  status: string;
  confirmedAt?: string | null;
  pickedUpAt?: string | null;
  disputedAt?: string | null;
  pickupEndsAt?: string | null;
  now?: Date;
}) {
  if (input.disputedAt || input.pickedUpAt || !input.confirmedAt) return false;
  if (input.status !== "paid" && input.status !== "partially_refunded" && input.status !== "reserved") return false;
  const ends = input.pickupEndsAt ? Date.parse(input.pickupEndsAt) : Number.NaN;
  if (Number.isFinite(ends) && ends <= (input.now ?? new Date()).getTime()) return false;
  return true;
}

export function confirmationExpired(anchor: string | null, confirmedAt: string | null, now = new Date()) {
  if (confirmedAt) return false;
  const deadline = confirmationDeadline(anchor);
  if (!deadline) return false;
  return now.getTime() >= Date.parse(deadline);
}

export function confirmReminderDue(anchor: string | null, confirmedAt: string | null, now = new Date()) {
  if (confirmedAt) return false;
  const paid = anchor ? Date.parse(anchor) : Number.NaN;
  if (!Number.isFinite(paid)) return false;
  const age = now.getTime() - paid;
  return age >= CONFIRM_REMINDER_MS && age < CONFIRM_WINDOW_MS;
}

/** For Stripe's review of a new account. Shoppers never see it. Alcohol is left out because Stripe never takes those payments. */
export function stallProductDescription(name: string, categories: (string | null | undefined)[]) {
  const labels: string[] = [];
  for (const category of categories) {
    if (!category || category === "other" || category === "alcohol") continue;
    const label = menuCategoryLabel(category).toLowerCase();
    if (!labels.includes(label)) labels.push(label);
  }
  const shown = labels.slice(0, 4);
  const last = shown.at(-1);
  const what =
    shown.length > 2
      ? `${shown.slice(0, -1).join(", ")}, and ${last}`
      : shown.length === 2
        ? `${shown[0]} and ${last}`
        : (last ?? "local food and goods");
  const seller = name.trim() || "This vendor";
  return `${seller} sells ${what} at ${LAUNCH_CITY} farmers' markets. Shoppers pay on ${SITE_NAME} and pick up in person.`;
}

/** The cron sweeps every stall. A vendor page names one stall. */
export function sweepVendorFilter(vendorId?: string) {
  if (!vendorId) return null;
  return { column: "vendor_id" as const, value: vendorId };
}

/** The seller on the order is the account that owned the stall when it was placed. */
export function stallOrderOwnedBy(
  order: { vendor_id: string; seller_user_id: string | null },
  vendorId: string,
  userId: string,
) {
  return order.vendor_id === vendorId && order.seller_user_id === userId;
}

/** Owner sign-in email first, then the public listing email, each once. */
export function stallMailTo(ownerEmail: string | null | undefined, listingEmail: string | null | undefined) {
  const seen = new Set<string>();
  const to: string[] = [];
  for (const raw of [ownerEmail, listingEmail]) {
    const email = raw?.trim() ?? "";
    if (!email.includes("@") || email.length > 320) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    to.push(email);
  }
  return to;
}

export type PendingRefundAction = "record" | "retry" | "release" | "wait";

const REFUND_IN_FLIGHT = new Set(["pending", "requires_action"]);
const REFUND_FAILED = new Set(["failed", "canceled", "cancelled"]);

/**
 * What to do with an order left in refund_pending. An in-flight refund waits.
 * Money back at or above the amount owed is recorded. A failed refund is released
 * so the order can be tried again. Anything short of the amount owed, including a
 * partial refund with no failure, is created again for the remainder.
 */
export function pendingRefundAction(input: {
  refunds: Array<{ status: string }>;
  amountRefunded: number;
  expectedCents: number;
}): PendingRefundAction {
  wholeCents(input.amountRefunded, "Refund");
  wholeCents(input.expectedCents, "Refund");
  if (input.refunds.some((refund) => REFUND_IN_FLIGHT.has(refund.status))) return "wait";
  if (input.expectedCents > 0 && input.amountRefunded >= input.expectedCents) return "record";
  if (input.refunds.some((refund) => REFUND_FAILED.has(refund.status))) return "release";
  return "retry";
}

function refundClaimMillis(stamp: string | null) {
  if (!stamp) return null;
  const parsed = Date.parse(stamp);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * A refund key includes the claim instant, so a later attempt does not replay a
 * failed refund Stripe already stored. A JS `Z` stamp and the Postgres `+00:00`
 * form of that same instant share a key. No stamp keeps the older key shape.
 */
export function refundIdempotencyKey(orderId: string, amount: number, stamp: string | null) {
  wholeCents(amount, "Refund");
  const claim = refundClaimMillis(stamp);
  return claim == null
    ? `stall-refund-${orderId}-${amount}`
    : `stall-refund-${orderId}-${amount}-${claim}`;
}

/** Same claim instant on a cart line refund, which is one key per order. */
export function cartRefundIdempotencyKey(orderId: string, stamp: string | null) {
  const claim = refundClaimMillis(stamp);
  return claim == null ? `stall-cart-refund-${orderId}` : `stall-cart-refund-${orderId}-${claim}`;
}

/** Cents Stripe has actually returned, even when the charge total lags a succeeded refund. */
export function succeededRefundCents(input: {
  amountRefunded: number;
  refunds: Array<{ status: string; amount: number }>;
}) {
  wholeCents(input.amountRefunded, "Refund");
  const succeeded = input.refunds.reduce((sum, refund) => {
    if (refund.status !== "succeeded") return sum;
    wholeCents(refund.amount, "Refund");
    return sum + refund.amount;
  }, 0);
  return Math.max(input.amountRefunded, succeeded);
}

/**
 * Which refund_pending line a failed refund belongs to. One open line is that line.
 * Several lines match only when the failed amount is that line's remainder, with or
 * without the service fee.
 */
export function refundFailureTarget(input: {
  refundAmount: number;
  serviceFeeCents: number;
  lines: Array<{ id: string; status: string; chargeCents: number; refundedCents: number }>;
}) {
  wholeCents(input.refundAmount, "Refund");
  wholeCents(input.serviceFeeCents, "Service fee");
  const pending = input.lines.filter((line) => line.status === "refund_pending");
  if (pending.length === 1) return pending[0].id;
  const matches = pending.filter((line) => {
    wholeCents(line.chargeCents, "Charge");
    wholeCents(line.refundedCents, "Refund");
    const remaining = line.chargeCents - line.refundedCents;
    return (
      input.refundAmount === remaining ||
      input.refundAmount === remaining + input.serviceFeeCents
    );
  });
  return matches.length === 1 ? matches[0].id : null;
}

/**
 * A cart charge can already be partly refunded for another line. Decide from the
 * refunds whose amount is this line's remainder, not from the charge total.
 */
export function pendingLineRefundAction(input: {
  line: { chargeCents: number; refundedCents: number };
  serviceFeeCents: number;
  refunds: Array<{ status: string; amount: number }>;
}): PendingRefundAction {
  wholeCents(input.line.chargeCents, "Charge");
  wholeCents(input.line.refundedCents, "Refund");
  wholeCents(input.serviceFeeCents, "Service fee");
  const remaining = input.line.chargeCents - input.line.refundedCents;
  const mine = input.refunds.filter((refund) => {
    wholeCents(refund.amount, "Refund");
    return refund.amount === remaining || refund.amount === remaining + input.serviceFeeCents;
  });
  return pendingRefundAction({
    refunds: mine,
    amountRefunded: succeededRefundCents({ amountRefunded: 0, refunds: mine }),
    expectedCents: remaining,
  });
}

/** A shopper can cancel for a refund of what they paid until the vendor confirms. */
export function shopperCancelAllowed(input: {
  status: string;
  confirmedAt?: string | null;
  pickedUpAt?: string | null;
  disputedAt?: string | null;
}) {
  if (input.disputedAt) return false;
  if (input.pickedUpAt) return false;
  if (input.confirmedAt) return false;
  if (input.status === "refund_pending") return false;
  return input.status === "paid" || input.status === "partially_refunded" || input.status === "reserved";
}

/** Report a vendor no-show during the pickup window. Legacy orders may only have a closing time. */
export function shopperNoShowAllowed(input: {
  status: string;
  confirmedAt?: string | null;
  pickedUpAt?: string | null;
  pickupStartsAt?: string | null;
  pickupEndsAt?: string | null;
  disputedAt?: string | null;
  now?: Date;
}) {
  if (input.disputedAt || input.pickedUpAt || !input.confirmedAt) return false;
  if (input.status !== "paid" && input.status !== "partially_refunded" && input.status !== "reserved") return false;
  const ends = input.pickupEndsAt ? Date.parse(input.pickupEndsAt) : Number.NaN;
  if (!Number.isFinite(ends)) return false;
  const starts = input.pickupStartsAt == null ? -Infinity : Date.parse(input.pickupStartsAt);
  const now = (input.now ?? new Date()).getTime();
  return starts <= now && now < ends;
}

/** One sentence for the buyer. */
export function shopperRefundWindowCopy(input: {
  status: string;
  confirmedAt?: string | null;
  pickedUpAt?: string | null;
  pickupStartsAt?: string | null;
  pickupEndsAt?: string | null;
  disputedAt?: string | null;
  now?: Date;
}) {
  if (input.disputedAt) return "This payment is being reviewed, so it cannot be cancelled here.";
  if (input.status === "refund_pending") return "The refund is on its way.";
  if (input.status !== "paid" && input.status !== "partially_refunded" && input.status !== "reserved") return null;
  if (input.pickedUpAt) return "This order counts as picked up.";
  if (shopperCancelAllowed(input)) {
    return input.status === "reserved"
      ? "You can cancel this reservation until the vendor confirms. Nothing was charged."
      : "You can cancel for a refund of the item and the service fee until the vendor confirms.";
  }
  const starts = input.pickupStartsAt ? Date.parse(input.pickupStartsAt) : -Infinity;
  const nextReportTime = new Date(Math.max((input.now ?? new Date()).getTime(), starts));
  if (shopperNoShowAllowed({ ...input, now: nextReportTime })) {
    return input.status === "reserved"
      ? "If the vendor is not there during your pickup window, you can report that. The reservation is cancelled and nothing was charged."
      : "If the vendor is not there during your pickup window, you can report that for a full refund.";
  }
  if (input.confirmedAt) {
    return input.status === "reserved"
      ? "After the vendor confirms, cancelling the reservation is up to the vendor. Nothing was charged."
      : "After the vendor confirms, a refund is up to the vendor.";
  }
  return null;
}

/** A later pickup time. A time that has started, or one earlier than the saved time, is refused. */
export function futurePickupStart(raw: string, now: Date, existing: string | null) {
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  const starts = match ? torontoInstant(match[1], match[2]) : null;
  if (!starts) return { error: "That pickup time is not allowed." as const, starts: null };
  const instant = Date.parse(starts);
  if (!Number.isFinite(instant) || instant <= now.getTime()) {
    return { error: "Pick a pickup time that has not started." as const, starts: null };
  }
  if (existing) {
    const current = Date.parse(existing);
    if (Number.isFinite(current) && instant < current) {
      return { error: "That pickup time is earlier than the one already set." as const, starts: null };
    }
  }
  return { error: null, starts };
}

function clip(raw: string, max: number) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) return "long" as const;
  return trimmed;
}

export function chosenMarket(
  markets: { id: string; name: string }[],
  rawId: string,
): { error: string } | { error: null; id: string | null; name: string | null } {
  const unique = markets.filter((market) => market.id && market.name.trim());
  if (!unique.length) return { error: null, id: null, name: null };
  if (unique.length === 1) {
    return { error: null, id: unique[0].id, name: unique[0].name.trim().slice(0, MAX_MARKET_NAME) };
  }
  const match = unique.find((market) => market.id === rawId.trim());
  if (!match) return { error: "Pick a market." };
  return { error: null, id: match.id, name: match.name.trim().slice(0, MAX_MARKET_NAME) };
}

export function parseCheckoutDetails(input: {
  fulfillment: string;
  quantity: string;
  note: string;
  pickupName: string;
  deliveryName: string;
  line1: string;
  city: string;
  region: string;
  postal: string;
  offers: CheckoutOffers;
}): { error: string } | { error: null; details: CheckoutDetails } {
  const fulfillment = input.fulfillment;
  if (fulfillment === "delivery") return { error: "Delivery is not available." };
  if (fulfillment !== "pickup" && fulfillment !== "preorder") {
    return { error: "Pick pickup or preorder." };
  }
  if (fulfillment === "pickup" && !input.offers.pickup) {
    return { error: "This item is not offered for pickup." };
  }
  if (fulfillment === "preorder" && !input.offers.preorder) {
    return { error: "This item is not offered for preorder." };
  }

  const quantityRaw = input.quantity.trim();
  if (!/^\d+$/.test(quantityRaw)) return { error: "Pick a quantity." };
  const quantity = Number(quantityRaw);
  if (quantity < 1 || quantity > MAX_QUANTITY) {
    return { error: `Pick a quantity from 1 to ${MAX_QUANTITY}.` };
  }

  const pickupName = clip(input.pickupName, MAX_PICKUP_NAME);
  if (pickupName === "long") return { error: "Keep the name shorter." };
  if (!pickupName) return { error: "Add your name." };
  const note = clip(input.note, MAX_NOTE);
  if (note === "long") return { error: "Keep the note shorter." };
  return {
    error: null,
    details: { fulfillment, quantity, note, pickupName, marketId: null, marketName: null, delivery: null },
  };
}

export function saleReady(input: {
  forSale: boolean;
  priceCents: number | null;
  offers: CheckoutOffers;
}) {
  if (!input.forSale) return null;
  if (input.priceCents == null || input.priceCents < MIN_CHARGE_CENTS) {
    return "A sale needs a price of at least $1.00.";
  }
  if (!input.offers.pickup && !input.offers.preorder) {
    return "Pick pickup or preorder.";
  }
  return null;
}

const SALE_ITEM_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaleOffer = {
  href: string;
  label: "Buy" | "Reserve";
};

/**
 * The public buy control. Card items need Stripe. Alcohol is reserved and paid
 * at the stall, so it does not. `canBuy` is published_menus.can_buy.
 * `cardSalesOpen` is stripeChargesConfigured() while VENDOR_SALES_OPEN is on.
 */
export function saleOffer(input: {
  id: string;
  vendorSlug: string;
  canBuy: boolean;
  category: string | null;
  containsAlcohol: boolean;
  priceCents: number | null;
  cardSalesOpen: boolean;
  /** Stall and market pages pass this. Search leaves it unset and the buy page decides. */
  canStart?: boolean;
}): SaleOffer | null {
  if (!VENDOR_SALES_OPEN || input.canBuy !== true || input.canStart === false) return null;
  if (!SALE_ITEM_ID.test(input.id) || !validSaveSlug(input.vendorSlug)) return null;
  const href = `/vendors/${input.vendorSlug}/buy/${input.id}`;
  if (reservesAtStall(input.category, input.containsAlcohol)) {
    return { href, label: "Reserve" };
  }
  if (!input.cardSalesOpen) return null;
  const price = visiblePriceCents(input.category, input.priceCents, input.containsAlcohol);
  if (price == null) return null;
  return { href, label: "Buy" };
}

export type PricedMenuSale = {
  priceCents: number | null;
  visibleCents: number | null;
  offer: SaleOffer | null;
};

/**
 * Several menu lines can share a name. Keep the one with this price, and
 * prefer the line that can actually be bought. Saved items can refresh the price
 * of one non-offered match; name alone does not establish a sale.
 */
export function pickNamedSale(
  rows: readonly PricedMenuSale[],
  wanted: { priceCents: number | null; visibleCents: number | null },
  match: "exact" | "saved" = "exact",
): { offer: SaleOffer | null; priceCents: number | null } | null {
  const cents = (value: number | null) => value ?? null;
  const rawHits = rows.filter((row) => cents(row.priceCents) === cents(wanted.priceCents));
  const both = rawHits.filter((row) => cents(row.visibleCents) === cents(wanted.visibleCents));
  const visibleHits = rows.filter((row) => cents(row.visibleCents) === cents(wanted.visibleCents));
  const pool = both.length ? both : rawHits.length ? rawHits : visibleHits;
  if (!pool.length) {
    if (match !== "saved" || rows.length !== 1) return null;
    const only = rows[0];
    if (only.offer) return null;
    return { offer: null, priceCents: only.visibleCents };
  }
  const chosen = pool.find((row) => row.offer) ?? pool[0];
  if (!chosen) return null;
  return { offer: chosen.offer, priceCents: chosen.visibleCents };
}

export function menuSaleLookupKey(vendorSlug: string, name: string, priceCents: number | null) {
  return `${vendorSlug}\n${name}\n${priceCents ?? ""}`;
}

export function savedSaleLookupKey(vendorSlug: string, name: string, priceCents: number | null) {
  const base = menuItemPhotoPairKey(vendorSlug, name);
  if (!base) return null;
  return `${base}\n${priceCents ?? ""}`;
}
