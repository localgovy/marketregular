import assert from "node:assert/strict";
import { test } from "node:test";
import Stripe from "stripe";
import { safePath } from "../src/lib/auth-redirect.ts";
import { orderLetter } from "../src/lib/order-mail.ts";
import { isStallCheckoutPath, onboardingExemptPath } from "../src/lib/onboarding.ts";
import { reservesAtStall } from "../src/lib/product-hits.ts";
import { checkoutSiteOrigin, originFromHost } from "../src/lib/site-host.ts";
import { readStripeWebhook, stripeWebhookModeStatus, thinEventSyncsAccount } from "../src/lib/stripe.ts";
import {
  formatTorontoStamp,
  applicationFeeCents,
  checkoutAmountMatches,
  checkoutTotalCents,
  commissionCents,
  platformFeeBinds,
  stallCheckoutBinds,
  stallExpireBinds,
  earliestUncoveredEarnedOn,
  feeAfterRefund,
  ledgerFee,
  feeCreditAfterReturn,
  feeBalanceCents,
  feeDueLabel,
  feeDueOn,
  itemRefundedCents,
  parseCheckoutDetails,
  returnedCents,
  pickNamedSale,
  saleOffer,
  saleReady,
  scheduleForOverride,
  serviceFeeCents,
  serviceFeeRefunded,
  applicationFeeRefundCents,
  canadianPhone,
  stripeProfileUrl,
  cardStatementDescriptor,
  cardStatementParts,
  chosenMarket,
  orderStatusLabel,
  disputeStillOpen,
  shopperRefundWindowCopy,
  confirmationExpired,
  confirmationAnchor,
  orderCanBeMarkedReady,
  confirmReminderDue,
  stallMailTo,
  stallOrderOwnedBy,
  stallProductDescription,
  sweepVendorFilter,
  pickupCloseInstant,
  pickupCounted,
  shopperNoShowAllowed,
  stallCardStatusCopy,
  termsAreCurrent,
  torontoDateTimeLocal,
  futurePickupStart,
  pendingLineRefundAction,
  pendingRefundAction,
  refundFailureTarget,
  refundIdempotencyKey,
  shopperCancelAllowed,
  succeededRefundCents,
  sameDayPickupStart,
  torontoInstant,
  VENDOR_SALES_OPEN,
  SERVICE_FEE_FALLBACK_CENTS,
} from "../src/lib/selling.ts";
import {
  checkoutExpiresAt,
  checkoutRequestHash,
  marketPickupWindow,
  pickupWindowOpen,
  saleCanStart,
  webConfirmationCause,
} from "../src/lib/web-pickup.ts";

const VENDOR_ID = "22222222-2222-4222-8222-222222222222";

test("website pickup uses an actual rostered Toronto session, never a midnight fallback", () => {
  const sessions = [
    { weekday: 6, opensAt: "08:00", closesAt: "10:00", seasonStart: "12-01", seasonEnd: "03-31" },
    { weekday: 6, opensAt: "11:00", closesAt: "14:00", seasonStart: null, seasonEnd: null },
  ];
  assert.deepEqual(marketPickupWindow(new Date("2026-12-05T15:15:00Z"), sessions), {
    startsAt: "2026-12-05T16:00:00.000Z", endsAt: "2026-12-05T19:00:00.000Z",
  });
  assert.equal(marketPickupWindow(new Date("2026-12-05T19:00:00Z"), sessions), null);
  assert.equal(marketPickupWindow(new Date("2026-12-06T14:00:00Z"), sessions), null);
  assert.equal(marketPickupWindow(new Date("2026-07-04T13:00:00Z"), sessions)?.startsAt, "2026-07-04T15:00:00.000Z");
  assert.equal(marketPickupWindow(new Date("2026-12-05T16:00:00Z"), []), null);
  assert.equal(marketPickupWindow(new Date("2026-12-05T20:00:00Z"), sessions, "15:00"), null);
});

test("a stall sale starts on preorder, or during a rostered window that can still be paid", () => {
  const markets = [{
    days: [6],
    schedules: [
      { weekday: 6, opens_at: "11:00", closes_at: "14:00", season_start: null, season_end: null },
    ],
  }];
  const open = new Date("2026-12-05T16:30:00Z");
  const closing = new Date("2026-12-05T18:26:00Z");
  const shut = new Date("2026-12-06T16:30:00Z");
  assert.equal(saleCanStart({ pickup: true, preorder: true, reserve: false, now: shut, markets }), true);
  assert.equal(saleCanStart({ pickup: true, preorder: false, reserve: false, now: open, markets }), true);
  assert.equal(saleCanStart({ pickup: true, preorder: false, reserve: false, now: closing, markets }), false);
  assert.equal(saleCanStart({ pickup: true, preorder: false, reserve: true, now: closing, markets }), true);
  assert.equal(saleCanStart({ pickup: true, preorder: false, reserve: false, now: shut, markets }), false);
  assert.equal(saleCanStart({ pickup: false, preorder: false, reserve: false, now: open, markets }), false);
});

test("website Checkout expiry fits within pickup and leaves room for Stripe's minimum", () => {
  const now = new Date("2026-12-05T18:20:00Z");
  const window = { startsAt: "2026-12-05T16:00:00Z", endsAt: "2026-12-05T19:00:00Z" };
  assert.equal(checkoutExpiresAt(now, window), "2026-12-05T19:00:00.000Z");
  assert.equal(checkoutExpiresAt(new Date("2026-12-05T18:26:00Z"), window), null);
  assert.equal(pickupWindowOpen(window, new Date("2026-12-05T18:26:00Z")), true);
  assert.equal(pickupWindowOpen(window, new Date(window.endsAt)), false);
  assert.equal(webConfirmationCause("preorder", null, now), "schedule");
  assert.equal(webConfirmationCause("pickup", window, new Date(window.endsAt)), "closed");
  assert.equal(webConfirmationCause("preorder", window, now), null);
});

test("web attempt fingerprint is stable for the same purchase and changes with the promised window", () => {
  const purchase = { quantity: 1, marketId: VENDOR_ID, pickupEndsAt: "2026-12-05T19:00:00Z" };
  assert.equal(checkoutRequestHash(purchase), checkoutRequestHash({ ...purchase }));
  assert.notEqual(checkoutRequestHash(purchase), checkoutRequestHash({ ...purchase, quantity: 2 }));
  assert.notEqual(checkoutRequestHash(purchase), checkoutRequestHash({ ...purchase, pickupEndsAt: null }));
});

test("Stripe profile updates skip placeholder and local URLs", () => {
  assert.equal(
    stripeProfileUrl("https://www.marketregular.com/vendors/river-fruit"),
    "https://www.marketregular.com/vendors/river-fruit",
  );
  assert.equal(stripeProfileUrl("https://example.com"), null);
  assert.equal(stripeProfileUrl("http://127.0.0.1:3418/vendors/river-fruit"), null);
});

test("terms acceptance counts from the date on the terms page", () => {
  assert.equal(termsAreCurrent(null), false);
  assert.equal(termsAreCurrent("2026-12-06T23:59:00.000Z"), false);
  assert.equal(termsAreCurrent("2026-12-07T17:00:00.000Z"), true);
});

test("listing an item for sale is open", () => {
  assert.equal(VENDOR_SALES_OPEN, true);
});

test("a later owner cannot act on the earlier seller's order", () => {
  const seller = "11111111-1111-4111-8111-111111111111";
  const later = "33333333-3333-4333-8333-333333333333";
  const order = { vendor_id: VENDOR_ID, seller_user_id: seller };
  assert.equal(stallOrderOwnedBy(order, VENDOR_ID, seller), true);
  assert.equal(stallOrderOwnedBy(order, VENDOR_ID, later), false);
  assert.equal(stallOrderOwnedBy(order, later, seller), false);
  assert.equal(stallOrderOwnedBy({ vendor_id: VENDOR_ID, seller_user_id: null }, VENDOR_ID, seller), false);
});

test("a vendor sweep names that stall, and the cron names none", () => {
  assert.deepEqual(sweepVendorFilter(VENDOR_ID), { column: "vendor_id", value: VENDOR_ID });
  assert.equal(sweepVendorFilter(), null);
});

test("the vendor gets one reminder between 18 and 24 hours", () => {
  const paid = "2026-11-12T15:00:00.000Z";
  assert.equal(confirmReminderDue(paid, null, new Date("2026-11-13T08:59:00.000Z")), false);
  assert.equal(confirmReminderDue(paid, null, new Date("2026-11-13T09:00:00.000Z")), true);
  assert.equal(confirmReminderDue(paid, null, new Date("2026-11-13T14:59:00.000Z")), true);
  assert.equal(confirmReminderDue(paid, null, new Date("2026-11-13T15:00:00.000Z")), false);
  assert.equal(confirmReminderDue(paid, "2026-11-12T16:00:00.000Z", new Date("2026-11-13T10:00:00.000Z")), false);
  assert.equal(confirmReminderDue(null, null, new Date("2026-11-13T10:00:00.000Z")), false);
});

test("order mail reaches the owner sign-in first, then the listing email, once each", () => {
  assert.deepEqual(stallMailTo("owner@example.com", "shop@example.com"), [
    "owner@example.com",
    "shop@example.com",
  ]);
  assert.deepEqual(stallMailTo("Owner@Example.com", " owner@example.com "), ["Owner@Example.com"]);
  assert.deepEqual(stallMailTo(null, "shop@example.com"), ["shop@example.com"]);
  assert.deepEqual(stallMailTo("owner@example.com", "not an email"), ["owner@example.com"]);
  assert.deepEqual(stallMailTo(undefined, ""), []);
});

test("vendor order mail links to the portal and gives the confirm deadline", () => {
  const order = {
    id: "11111111-1111-4111-8111-111111111111",
    item_name: "Rye",
    quantity: 1,
    charge_cents: 800,
    service_fee_cents: 50,
    fulfillment: "pickup",
    buyer_email: "buyer@example.com",
    status: "paid",
  };
  const input = {
    order,
    vendorId: VENDOR_ID,
    vendorName: "River Fruit",
    vendorSlug: "river-fruit",
    stallEmails: ["owner@example.com"],
    confirmBy: "2026-11-13T15:00:00.000Z",
  };
  const by = formatTorontoStamp(input.confirmBy);
  assert.ok(by);
  const stall = orderLetter({ ...input, kind: "paid" }, "stall");
  assert.match(stall.text, new RegExp(`/vendor/${VENDOR_ID}\\?view=orders`));
  assert.doesNotMatch(stall.text, /\/orders\//);
  assert.ok(stall.text.includes(`Confirm or decline by ${by}.`));
  assert.match(stall.text, /refunded in full/);
  const shopper = orderLetter({ ...input, kind: "paid" }, "shopper");
  assert.match(shopper.text, /\/vendors\/river-fruit\/orders\/11111111-1111-4111-8111-111111111111/);
  assert.doesNotMatch(shopper.text, /Confirm or decline/);
  const recorded = orderLetter({
    ...input,
    kind: "paid",
    record: {
      phone: "416-555-0100",
      email: "stall@example.com",
      place: "YUM! Market, 123 Market St, Toronto",
      enteredOn: "2026-11-13T15:00:00.000Z",
    },
  }, "shopper");
  assert.match(recorded.text, /Sold by River Fruit/);
  assert.match(recorded.text, /416-555-0100/);
  assert.match(recorded.text, /YUM! Market, 123 Market St, Toronto/);
  assert.match(recorded.text, /Canadian dollars/);
  assert.match(recorded.text, /\/terms/);
  assert.doesNotMatch(stall.text, /Sold by River Fruit/);
  const reminder = orderLetter({ ...input, kind: "reminder" }, "stall");
  assert.equal(reminder.subject, `Confirm Rye by ${by}`);
  assert.match(reminder.text, /An order for Rye is waiting for you to confirm/);
  assert.match(reminder.text, new RegExp(`/vendor/${VENDOR_ID}\\?view=orders`));
  const reserved = orderLetter(
    { ...input, kind: "reminder", order: { ...order, status: "reserved", service_fee_cents: 0 } },
    "stall",
  );
  assert.match(reserved.text, /A reservation for Rye is waiting for you to confirm/);
  assert.match(reserved.text, /the reservation is cancelled/);
  const declinedReservation = orderLetter(
    { ...input, kind: "declined", order: { ...order, status: "reserved", service_fee_cents: 0 } },
    "shopper",
  );
  assert.match(declinedReservation.text, /The reservation is cancelled/);
  assert.match(declinedReservation.text, /Nothing was charged/);
  assert.doesNotMatch(declinedReservation.text, /refunded in full/);
});

test("the Stripe product description lists what the vendor sells", () => {
  const text = stallProductDescription("River Fruit", [
    "bread-and-bakery",
    "eggs",
    null,
    "eggs",
    "alcohol",
    "honey",
    "other",
  ]);
  assert.equal(
    text,
    "River Fruit sells bread and bakery, eggs, and honey at Toronto farmers' markets. Shoppers pay on MarketRegular and pick up in person.",
  );
  assert.match(stallProductDescription("River Fruit", ["eggs", "honey"]), /sells eggs and honey at/);
  assert.match(stallProductDescription("River Fruit", []), /sells local food and goods at/);
  assert.doesNotMatch(text, /\b(tables?|circuits?|aisles?|walk(s|ing)?)\b/i);
});

test("a confirmed preorder can report a vendor no-show only during its pickup window", () => {
  const order = {
    status: "paid",
    confirmedAt: "2026-11-12T15:00:00.000Z",
    pickupStartsAt: "2026-11-14T16:00:00.000Z",
    pickupEndsAt: "2026-11-14T21:00:00.000Z",
  };
  const before = new Date("2026-11-14T15:59:59.999Z");
  assert.equal(shopperNoShowAllowed({ ...order, now: before }), false);
  assert.match(shopperRefundWindowCopy({ ...order, now: before }) ?? "", /during your pickup window/);
  assert.equal(shopperNoShowAllowed({ ...order, now: new Date(order.pickupStartsAt) }), true);
  assert.equal(shopperNoShowAllowed({ ...order, now: new Date(order.pickupEndsAt) }), false);
});

test("a vendor has 24 hours to confirm, and an unclaimed order ends at market close", () => {
  const paid = "2026-11-12T15:00:00.000Z";
  assert.equal(confirmationExpired(paid, null, new Date("2026-11-13T15:00:00.000Z")), true);
  assert.equal(confirmationExpired(paid, null, new Date("2026-11-13T14:59:00.000Z")), false);
  assert.equal(confirmationExpired(paid, "2026-11-12T16:00:00.000Z", new Date("2026-11-13T16:00:00.000Z")), false);
  const restarted = "2026-11-20T15:00:00.000Z";
  assert.equal(confirmationAnchor(paid, null, restarted), restarted);
  assert.equal(confirmationAnchor(paid, null, "2026-11-12T14:00:00.000Z"), paid);
  assert.equal(confirmationExpired(confirmationAnchor(paid, null, restarted), null, new Date("2026-11-13T15:00:00.000Z")), false);
  assert.equal(confirmationExpired(confirmationAnchor(paid, null, restarted), null, new Date("2026-11-21T15:00:00.000Z")), true);
  assert.equal(futurePickupStart("2026-11-12T12:00", new Date("2026-11-12T14:00:00.000Z"), "2026-11-12T18:00:00.000Z").error, "That pickup time is earlier than the one already set.");
  assert.equal(orderCanBeMarkedReady({
    status: "refunded",
    confirmedAt: paid,
    pickedUpAt: null,
    disputedAt: null,
    pickupEndsAt: null,
  }), false);
  assert.equal(orderCanBeMarkedReady({
    status: "paid",
    confirmedAt: paid,
    pickedUpAt: null,
    disputedAt: null,
    pickupEndsAt: "2026-11-12T16:00:00.000Z",
    now: new Date("2026-11-12T16:00:00.000Z"),
  }), false);
  assert.equal(orderCanBeMarkedReady({
    status: "paid",
    confirmedAt: paid,
    pickedUpAt: null,
    disputedAt: null,
    pickupEndsAt: "2026-11-12T21:00:00.000Z",
    now: new Date("2026-11-12T18:00:00.000Z"),
  }), true);
  assert.equal(
    shopperNoShowAllowed({
      status: "paid",
      confirmedAt: paid,
      pickupEndsAt: "2026-11-12T21:00:00.000Z",
      now: new Date("2026-11-12T20:00:00.000Z"),
    }),
    true,
  );
  assert.equal(
    shopperNoShowAllowed({
      status: "paid",
      confirmedAt: paid,
      pickupEndsAt: "2026-11-12T21:00:00.000Z",
      now: new Date("2026-11-12T22:00:00.000Z"),
    }),
    false,
  );
  assert.equal(
    pickupCloseInstant("2026-11-12", [
      { weekday: 4, closesAt: "14:00", seasonStart: null, seasonEnd: null },
    ]),
    "2026-11-12T19:00:00.000Z",
  );
  assert.equal(pickupCloseInstant("2026-11-12", []), "2026-11-13T04:59:00.000Z");
  const now = new Date("2026-11-12T22:00:00.000Z");
  assert.equal(
    pickupCounted({ pickupStartsAt: "2026-11-14T14:00:00.000Z", pickupEndsAt: "2026-11-12T21:00:00.000Z", now }),
    false,
  );
  assert.equal(
    pickupCounted({ pickupStartsAt: "2026-11-12T14:00:00.000Z", pickupEndsAt: "2026-11-12T21:00:00.000Z", now }),
    true,
  );
  assert.equal(pickupCounted({ pickupStartsAt: null, pickupEndsAt: null, now }), false);
});

test("a new stall pays 4 percent plus 25 cents, and the shopper pays the service fee", () => {
  assert.equal(serviceFeeCents(1499), 50);
  assert.equal(serviceFeeCents(1500), 99);
  assert.equal(commissionCents(1000), 40 + 25);
  assert.equal(applicationFeeCents(1000), 65 + 50);
  assert.equal(checkoutTotalCents(1000), 1050);
  assert.equal(commissionCents(50), 2 + 25);
  assert.equal(applicationFeeCents(50), 77);
  assert.equal(checkoutTotalCents(50), 100);
  assert.equal(SERVICE_FEE_FALLBACK_CENTS, 70);
  assert.notEqual(serviceFeeCents(50), SERVICE_FEE_FALLBACK_CENTS);
});

test("I'd Tap That keeps 3.5 percent plus 25 cents during year one", () => {
  const now = new Date("2026-11-12T15:00:00Z");
  const intro = scheduleForOverride(
    { introBps: 350, standardBps: 400, flatCents: 25, introUntil: null },
    now,
  );
  assert.equal(commissionCents(50, intro), 2 + 25);
  assert.equal(applicationFeeCents(50, intro), 77);
  const later = scheduleForOverride(
    { introBps: 350, standardBps: 400, flatCents: 25, introUntil: "2026-11-01T00:00:00Z" },
    now,
  );
  assert.equal(commissionCents(1000, later), 40 + 25);
});

test("a checkout counts when the cad subtotal matches the menu price", () => {
  assert.equal(checkoutAmountMatches("cad", 1000, 1000, 1000), true);
  assert.equal(checkoutAmountMatches("CAD", 1050, 1050, 1050), true);
  assert.equal(checkoutAmountMatches("cad", 1000, 1130, 1000), true);
  assert.equal(checkoutAmountMatches("cad", null, 1000, 1000), true);
  assert.equal(checkoutAmountMatches("usd", 1000, 1000, 1000), false);
  assert.equal(checkoutAmountMatches("cad", 900, 900, 1000), false);
  assert.equal(checkoutAmountMatches("cad", null, null, 1000), false);
});

test("a connected-account checkout cannot stand in for the session we stored", () => {
  const real = {
    storedSessionId: "cs_real",
    sessionId: "cs_real",
    eventAccount: "acct_stall",
    vendorAccount: "acct_stall",
  };
  assert.equal(stallCheckoutBinds(real), true);
  assert.equal(stallCheckoutBinds({ ...real, eventAccount: null }), true);
  assert.equal(stallCheckoutBinds({ ...real, sessionId: "cs_decoy" }), false);
  assert.equal(stallCheckoutBinds({ ...real, storedSessionId: null }), false);
  assert.equal(stallCheckoutBinds({ ...real, eventAccount: "acct_other" }), false);
  assert.equal(stallCheckoutBinds({ ...real, vendorAccount: null }), false);
  assert.equal(stallExpireBinds("cs_real", "cs_real"), true);
  assert.equal(stallExpireBinds("cs_real", "cs_decoy"), false);
  assert.equal(stallExpireBinds(null, "cs_decoy"), false);
});

test("a platform fee counts only for the session and amount we opened", () => {
  const paid = {
    eventAccount: null,
    currency: "cad",
    expectedVendorId: "vendor-1",
    expectedAmountCents: 850,
    sessionVendorId: "vendor-1",
    paidAmountCents: 850,
  };
  assert.equal(platformFeeBinds(paid), true);
  assert.equal(platformFeeBinds({ ...paid, currency: "CAD" }), true);
  assert.equal(platformFeeBinds({ ...paid, eventAccount: "acct_stall" }), false);
  assert.equal(platformFeeBinds({ ...paid, currency: "usd" }), false);
  assert.equal(platformFeeBinds({ ...paid, paidAmountCents: 50 }), false);
  assert.equal(platformFeeBinds({ ...paid, sessionVendorId: "vendor-2" }), false);
  assert.equal(platformFeeBinds({ ...paid, expectedVendorId: null, expectedAmountCents: null }), false);
});

test("a refund under the item price keeps the service fee", () => {
  const schedule = { commissionBps: 400, flatCents: 0 };
  assert.equal(itemRefundedCents(1000, 50, 400), 400);
  assert.equal(serviceFeeRefunded(1000, 50, 400), false);
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: itemRefundedCents(1000, 50, 400),
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: false,
    }),
    { commissionCents: 24, flatCents: 0, serviceFeeCents: 50, voided: false },
  );
});

test("a refund of the item price does not return the service fee", () => {
  const schedule = { commissionBps: 350, flatCents: 25 };
  assert.equal(itemRefundedCents(1000, 50, 1000), 1000);
  assert.equal(serviceFeeRefunded(1000, 50, 1000), false);
  assert.equal(itemRefundedCents(1000, 50, 1025), 1000);
  assert.equal(serviceFeeRefunded(1000, 50, 1025), false);
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: 1000,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: false,
    }),
    { commissionCents: 0, flatCents: 0, serviceFeeCents: 50, voided: false },
  );
});

test("a refund of the whole checkout keeps the 4 percent unless the vendor caused it", () => {
  const schedule = { commissionBps: 400, flatCents: 25 };
  assert.equal(itemRefundedCents(1000, 50, 1050), 1000);
  assert.equal(serviceFeeRefunded(1000, 50, 1050), true);
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: itemRefundedCents(1000, 50, 1050),
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: true,
      retainPlatformFee: true,
    }),
    { commissionCents: 40, flatCents: 25, serviceFeeCents: 0, voided: false },
  );
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: 1000,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: true,
      retainPlatformFee: false,
    }),
    { commissionCents: 0, flatCents: 0, serviceFeeCents: 0, voided: true },
  );
  assert.equal(returnedCents(1000, 400, 200), 400);
  assert.equal(returnedCents(1000, 200, 1500), 1000);
});

test("a smaller fee refund does not restore credit", () => {
  assert.deepEqual(feeCreditAfterReturn(1000, 1000, 100), { action: "lower", amountCents: 900 });
  assert.deepEqual(feeCreditAfterReturn(500, 1000, 100), { action: "keep" });
  assert.deepEqual(feeCreditAfterReturn(1000, 1000, 1000), { action: "drop" });
  assert.deepEqual(feeCreditAfterReturn(1000, 1000, 960), { action: "lower", amountCents: 40 });
  assert.deepEqual(feeCreditAfterReturn(40, 1000, 960), { action: "keep" });
});

test("the ledger keeps a flat fee that is not 25 cents", () => {
  const parts = feeAfterRefund({
    subtotalCents: 2000,
    refundedSubtotalCents: 0,
    schedule: { commissionBps: 400, flatCents: 40 },
    serviceFeeCents: 99,
  });
  assert.deepEqual(ledgerFee(parts), {
    percentCents: 80,
    flatCents: 40,
    serviceFeeCents: 99,
    voided: false,
  });
  assert.deepEqual(ledgerFee(parts, 219), {
    percentCents: 80,
    flatCents: 40,
    serviceFeeCents: 99,
    voided: false,
  });
  assert.deepEqual(ledgerFee(parts, 100), {
    percentCents: 100,
    flatCents: 0,
    serviceFeeCents: 0,
    voided: false,
  });
});

test("the ledger records the fee Stripe kept when a small charge caps it", () => {
  const parts = feeAfterRefund({
    subtotalCents: 50,
    refundedSubtotalCents: 0,
    schedule: { commissionBps: 400, flatCents: 25 },
    serviceFeeCents: 50,
  });
  assert.equal(parts.commissionCents + parts.flatCents + parts.serviceFeeCents, 77);
  assert.deepEqual(ledgerFee(parts, 67), {
    percentCents: 67,
    flatCents: 0,
    serviceFeeCents: 0,
    voided: false,
  });
});

test("a partial refund keeps the flat amount until the item is fully refunded", () => {
  const schedule = { commissionBps: 350, flatCents: 25 };
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: 0,
      schedule,
      serviceFeeCents: 50,
    }),
    { commissionCents: 35, flatCents: 25, serviceFeeCents: 50, voided: false },
  );
  assert.deepEqual(
    feeAfterRefund({
      subtotalCents: 1000,
      refundedSubtotalCents: 1000,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: true,
    }),
    { commissionCents: 0, flatCents: 0, serviceFeeCents: 0, voided: true },
  );
});

test("payments cover the oldest fees first and the rest is due 31 December", () => {
  const fees = [
    { earnedOn: "2026-03-02", commissionCents: 35, flatCents: 25, serviceFeeCents: 0, voided: false },
    { earnedOn: "2026-11-01", commissionCents: 10, flatCents: 25, serviceFeeCents: 0, voided: false },
  ];
  assert.equal(feeBalanceCents(fees, []), 95);
  assert.equal(feeBalanceCents(fees, [95]), 0);
  assert.equal(feeBalanceCents(fees, [120]), -25);
  assert.equal(earliestUncoveredEarnedOn(fees, 0), "2026-03-02");
  assert.equal(earliestUncoveredEarnedOn(fees, 60), "2026-11-01");
  assert.equal(earliestUncoveredEarnedOn(fees, 95), null);
  assert.equal(feeDueOn("2026-03-02"), "2026-12-31");
  assert.equal(feeDueLabel("2026-12-31"), "31 December 2026");
  assert.equal(feeDueLabel("2026-03-02"), null);
});

test("checkout details are pickup or preorder", () => {
  const offers = { delivery: true, pickup: true, preorder: false };
  assert.equal(
    parseCheckoutDetails({
      fulfillment: "delivery",
      quantity: "1",
      note: "Leave it",
      pickupName: "Ada",
      deliveryName: "Ada",
      line1: "1 Market St",
      city: "Toronto",
      region: "ON",
      postal: "M5V 2T6",
      offers,
    }).error,
    "Delivery is not available.",
  );
  const pickup = parseCheckoutDetails({
    fulfillment: "pickup",
    quantity: "2",
    note: "Saturday morning",
    pickupName: "Ada",
    deliveryName: "",
    line1: "",
    city: "",
    region: "",
    postal: "",
    offers,
  });
  assert.equal(pickup.error, null);
  if (pickup.error) return;
  assert.equal(pickup.details.quantity, 2);
  assert.equal(pickup.details.note, "Saturday morning");
  assert.equal(pickup.details.pickupName, "Ada");
  assert.equal(pickup.details.delivery, null);

  const missingName = parseCheckoutDetails({
    fulfillment: "pickup",
    quantity: "1",
    note: "",
    pickupName: " ",
    deliveryName: "",
    line1: "",
    city: "",
    region: "",
    postal: "",
    offers,
  });
  assert.equal(missingName.error, "Add your name.");

  const missingNote = parseCheckoutDetails({
    fulfillment: "preorder",
    quantity: "1",
    note: "",
    pickupName: "Ada",
    deliveryName: "",
    line1: "",
    city: "",
    region: "",
    postal: "",
    offers,
  });
  assert.equal(missingNote.error, "This item is not offered for preorder.");

  const badPostal =     parseCheckoutDetails({
      fulfillment: "delivery",
      quantity: "1",
      note: "",
      pickupName: "",
      deliveryName: "Ada",
    line1: "1 Market St",
    city: "Toronto",
    region: "ON",
    postal: "12345",
    offers,
  });
  assert.equal(badPostal.error, "Delivery is not available.");
  assert.equal(
    saleReady({ forSale: true, priceCents: 40, offers }),
    "A sale needs a price of at least $1.00.",
  );
  assert.equal(
    saleReady({ forSale: true, priceCents: 99, offers }),
    "A sale needs a price of at least $1.00.",
  );
  assert.equal(saleReady({ forSale: true, priceCents: 100, offers }), null);
  assert.equal(saleReady({ forSale: false, priceCents: null, offers }), null);
});

test("a sale offer is add to cart or reserve", () => {
  const item = {
    id: "11111111-1111-4111-8111-111111111111",
    vendorSlug: "river-fruit",
    canBuy: true,
    category: "bread",
    containsAlcohol: false,
    priceCents: 800,
    cardSalesOpen: true,
  };
  const href = "/vendors/river-fruit/buy/11111111-1111-4111-8111-111111111111";
  assert.deepEqual(saleOffer(item), { href, label: "Buy" });
  assert.equal(saleOffer({ ...item, canStart: false }), null);
  assert.equal(saleOffer({ ...item, canBuy: false }), null);
  assert.equal(saleOffer({ ...item, cardSalesOpen: false }), null);
  assert.equal(saleOffer({ ...item, priceCents: null }), null);
  assert.equal(saleOffer({ ...item, id: "not-an-item" }), null);
  assert.equal(saleOffer({ ...item, vendorSlug: "../admin" }), null);
  assert.deepEqual(
    saleOffer({
      ...item,
      category: "alcohol",
      containsAlcohol: true,
      priceCents: 1800,
      cardSalesOpen: false,
    }),
    { href, label: "Reserve" },
  );
  assert.equal(
    saleOffer({ ...item, category: "cheese", containsAlcohol: true, cardSalesOpen: true })?.label,
    "Reserve",
  );
});

test("a shared menu name keeps the price the shopper was shown", () => {
  const cart = { href: "/vendors/river-fruit/buy/11111111-1111-4111-8111-111111111111", label: "Buy" as const };
  const reserve = { href: "/vendors/river-fruit/buy/22222222-2222-4222-8222-222222222222", label: "Reserve" as const };
  const rows = [
    { priceCents: 1500, visibleCents: 1500, offer: cart },
    { priceCents: 800, visibleCents: 800, offer: null },
    { priceCents: 800, visibleCents: null, offer: reserve },
  ];
  assert.deepEqual(pickNamedSale(rows, { priceCents: 800, visibleCents: 800 }), {
    offer: null,
    priceCents: 800,
  });
  assert.deepEqual(pickNamedSale(rows, { priceCents: 1500, visibleCents: 1500 }), {
    offer: cart,
    priceCents: 1500,
  });
  assert.equal(pickNamedSale(rows, { priceCents: 400, visibleCents: 400 }), null);
  assert.deepEqual(pickNamedSale(rows, { priceCents: null, visibleCents: null }), {
    offer: reserve,
    priceCents: null,
  });
});

test("checkout stays on this host and does not require the shopper profile", () => {
  assert.equal(
    originFromHost("localhost:3000", "https", "https://www.marketregular.com"),
    "http://localhost:3000",
  );
  assert.equal(
    originFromHost("www.marketregular.com", "https", "https://www.marketregular.com"),
    "https://www.marketregular.com",
  );
  assert.equal(
    originFromHost("evil-marketregular.com", "https", "https://www.marketregular.com"),
    "https://www.marketregular.com",
  );
  assert.equal(
    originFromHost("www.marketregular.com:443@evil.example", "https", "https://www.marketregular.com"),
    "https://www.marketregular.com",
  );
  assert.equal(
    originFromHost("www.marketregular.com", "https://evil.example", "https://www.marketregular.com"),
    "https://www.marketregular.com",
  );
  assert.equal(
    originFromHost("www.marketregular.com", "http", "https://www.marketregular.com"),
    "https://www.marketregular.com",
  );
  assert.equal(onboardingExemptPath("/vendors/river-fruit/buy/11111111-1111-4111-8111-111111111111"), true);
  assert.equal(onboardingExemptPath("/vendors/river-fruit/orders/11111111-1111-4111-8111-111111111111"), true);
  assert.equal(isStallCheckoutPath("/account"), false);
  assert.equal(onboardingExemptPath("/account"), false);
});

test("a stuck refund is recorded, retried, or released", () => {
  const owed = { expectedCents: 1000 };
  assert.equal(pendingRefundAction({ refunds: [], amountRefunded: 0, ...owed }), "retry");
  assert.equal(pendingRefundAction({ refunds: [{ status: "pending" }], amountRefunded: 0, ...owed }), "wait");
  assert.equal(
    pendingRefundAction({ refunds: [{ status: "requires_action" }], amountRefunded: 400, ...owed }),
    "wait",
  );
  assert.equal(
    pendingRefundAction({ refunds: [{ status: "succeeded" }], amountRefunded: 1000, ...owed }),
    "record",
  );
  assert.equal(pendingRefundAction({ refunds: [], amountRefunded: 400, ...owed }), "retry");
  assert.equal(
    pendingRefundAction({ refunds: [{ status: "failed" }], amountRefunded: 400, ...owed }),
    "release",
  );
  assert.equal(pendingRefundAction({ refunds: [{ status: "failed" }], amountRefunded: 0, ...owed }), "release");
  assert.equal(pendingRefundAction({ refunds: [{ status: "canceled" }], amountRefunded: 0, ...owed }), "release");
  assert.equal(pendingRefundAction({ refunds: [], amountRefunded: 1000, ...owed }), "record");
  const jsStamp = "2026-12-03T18:23:00.123Z";
  const postgresStamp = "2026-12-03T18:23:00.123+00:00";
  const orderId = "11111111-1111-4111-8111-111111111111";
  assert.equal(refundIdempotencyKey(orderId, 1050, jsStamp), refundIdempotencyKey(orderId, 1050, postgresStamp));
  assert.notEqual(
    refundIdempotencyKey(orderId, 1050, jsStamp),
    refundIdempotencyKey(orderId, 1050, "2026-12-03T19:00:00.000Z"),
  );
  assert.equal(refundIdempotencyKey(orderId, 1050, null), `stall-refund-${orderId}-1050`);
  assert.equal(succeededRefundCents({ amountRefunded: 0, refunds: [{ status: "succeeded", amount: 1050 }] }), 1050);
  assert.equal(
    succeededRefundCents({
      amountRefunded: 400,
      refunds: [
        { status: "succeeded", amount: 400 },
        { status: "failed", amount: 650 },
      ],
    }),
    400,
  );
  const line = { id: "order-1", status: "refund_pending", chargeCents: 1000, refundedCents: 0 };
  const other = { id: "order-2", status: "paid", chargeCents: 500, refundedCents: 0 };
  assert.equal(refundFailureTarget({ refundAmount: 1099, serviceFeeCents: 99, lines: [line, other] }), "order-1");
  const second = { id: "order-2", status: "refund_pending", chargeCents: 500, refundedCents: 0 };
  assert.equal(
    refundFailureTarget({ refundAmount: 500, serviceFeeCents: 99, lines: [line, second] }),
    "order-2",
  );
  assert.equal(refundFailureTarget({ refundAmount: 200, serviceFeeCents: 99, lines: [line, second] }), null);
  assert.equal(
    pendingLineRefundAction({
      line: { chargeCents: 1000, refundedCents: 0 },
      serviceFeeCents: 50,
      refunds: [{ status: "succeeded", amount: 400 }],
    }),
    "retry",
  );
  assert.equal(
    pendingLineRefundAction({
      line: { chargeCents: 1000, refundedCents: 0 },
      serviceFeeCents: 50,
      refunds: [{ status: "failed", amount: 1050 }],
    }),
    "release",
  );
  assert.equal(
    pendingLineRefundAction({
      line: { chargeCents: 1000, refundedCents: 0 },
      serviceFeeCents: 50,
      refunds: [{ status: "pending", amount: 1000 }],
    }),
    "wait",
  );
});

test("checkout returns use the public site, not the request host", () => {
  const site = "https://www.marketregular.com";
  assert.equal(shopperCancelAllowed({ status: "paid", confirmedAt: null }), true);
  assert.equal(shopperCancelAllowed({ status: "partially_refunded", confirmedAt: null }), true);
  assert.equal(shopperCancelAllowed({ status: "refund_pending", confirmedAt: null }), false);
  assert.equal(shopperCancelAllowed({ status: "paid", confirmedAt: "2026-11-12T14:00:00Z" }), false);
  assert.equal(shopperCancelAllowed({ status: "reserved", confirmedAt: null }), true);
  assert.equal(shopperCancelAllowed({ status: "reserved", confirmedAt: "2026-11-12T14:00:00Z" }), false);
  assert.equal(shopperCancelAllowed({ status: "paid", confirmedAt: null, disputedAt: "2026-11-12T14:00:00Z" }), false);
  assert.equal(
    sameDayPickupStart(new Date("2026-11-12T15:00:00Z"), [
      { weekday: 4, opensAt: "08:00", seasonStart: null, seasonEnd: null },
    ]),
    null,
  );
  assert.equal(shopperCancelAllowed({ status: "paid", confirmedAt: "2026-11-12T14:00:00Z" }), false);
  assert.equal(reservesAtStall("bread-and-bakery", true), true);
  assert.equal(canadianPhone("(416) 555-0199"), "+14165550199");
  assert.equal(canadianPhone("1 416 555 0199"), "+14165550199");
  assert.equal(canadianPhone("555"), null);
  assert.equal(cardStatementDescriptor("River Fruit"), "River Fruit");
  assert.equal(cardStatementDescriptor("I'd Tap That"), "Id Tap That");
  assert.equal(cardStatementDescriptor("Pie"), null);
  assert.equal(cardStatementDescriptor("12345"), null);
  assert.deepEqual(cardStatementParts("River Fruit"), {
    descriptor: "River",
    prefix: "River",
    suffix: "Fruit",
  });
  assert.deepEqual(cardStatementParts("Wychwood Barns Pie Co"), {
    descriptor: "Wychwood",
    prefix: "Wychwood",
    suffix: "Barns Pie Co",
  });
  assert.equal(cardStatementParts("Pie"), null);
  assert.equal(cardStatementParts("River")?.suffix, null);
  assert.equal(orderStatusLabel("reserved", "2026-11-12T14:00:00.000Z"), "Ready for pickup");
  assert.equal(orderStatusLabel("paid", null, { confirmedAt: "2026-11-12T14:00:00.000Z" }), "Confirmed");
  assert.equal(orderStatusLabel("paid", "2026-11-12T15:00:00.000Z", { confirmedAt: "2026-11-12T14:00:00.000Z", disputedAt: "2026-11-12T16:00:00.000Z" }), "Under review");
  assert.equal(orderStatusLabel("reserved", null), "Reserved");
  assert.equal(orderStatusLabel("paid", null), "Waiting for the vendor");
  assert.equal(orderStatusLabel("paid", null, { pickedUpAt: "2026-11-12T20:00:00Z" }), "Picked up");
  assert.equal(
    orderStatusLabel("reserved", "2026-11-12T15:00:00.000Z", {
      confirmedAt: "2026-11-12T14:00:00.000Z",
      pickedUpAt: "2026-11-12T20:00:00.000Z",
    }),
    "Picked up",
  );
  assert.equal(torontoDateTimeLocal("2026-11-12T14:00:00.000Z"), "2026-11-12T09:00");
  assert.equal(
    shopperRefundWindowCopy({
      status: "paid",
      confirmedAt: null,
    }),
    "You can cancel for a refund of the item and the service fee until the vendor confirms.",
  );
  assert.equal(
    shopperRefundWindowCopy({
      status: "reserved",
      confirmedAt: null,
    }),
    "You can cancel this reservation until the vendor confirms. Nothing was charged.",
  );
  assert.equal(disputeStillOpen("needs_response"), true);
  assert.equal(disputeStillOpen("under_review"), true);
  assert.equal(disputeStillOpen("lost"), false);
  assert.equal(disputeStillOpen("prevented"), false);
  assert.equal(disputeStillOpen("won"), false);
  assert.equal(disputeStillOpen("warning_closed"), false);
  assert.equal(
    stallCardStatusCopy({
      published: false,
      hasMarket: true,
      cardPaymentsActive: true,
      menus: [{ forSale: true, priceCents: 800, pickup: true, preorder: false, alcohol: true }],
    }),
    "This page has to be on the site before a Buy or Reserve button can show.",
  );
  assert.equal(
    stallCardStatusCopy({
      published: true,
      hasMarket: true,
      marketOnSite: false,
      cardPaymentsActive: true,
      menus: [{ forSale: true, priceCents: 800, pickup: true, preorder: false, alcohol: false }],
    }),
    "This market isn’t on the site yet, so a Buy or Reserve button can’t show.",
  );
  assert.equal(
    stallCardStatusCopy({
      published: true,
      hasMarket: true,
      cardPaymentsActive: true,
      menus: [],
    }),
    "Card payments are on. Buyers can pay once an item is offered for sale.",
  );
  assert.equal(
    stallCardStatusCopy({
      published: true,
      hasMarket: true,
      cardPaymentsActive: false,
      menus: [{ forSale: true, priceCents: 800, pickup: true, preorder: false, alcohol: true }],
    }),
    "Finish the payment setup before a Buy button can show. Alcohol can still be reserved.",
  );
  assert.equal(
    stallCardStatusCopy({
      published: true,
      hasMarket: false,
      cardPaymentsActive: true,
      menus: [{ forSale: true, priceCents: 800, pickup: true, preorder: false, alcohol: false }],
    }),
    "Add a market before a Buy or Reserve button can show.",
  );
  assert.equal(
    stallCardStatusCopy({
      published: true,
      hasMarket: false,
      cardPaymentsActive: false,
      menus: [{ forSale: true, priceCents: 800, pickup: true, preorder: false, alcohol: true }],
    }),
    "Add a market before a Buy or Reserve button can show.",
  );
  assert.equal(chosenMarket([{ id: "m1", name: "Wychwood" }], "").name, "Wychwood");
  assert.equal(chosenMarket([{ id: "m1", name: "Wychwood" }, { id: "m2", name: "Evergreen" }], "").error, "Pick a market.");
  assert.equal(safePath("/vendors/river/orders/abc?session_id=cs_test_123"), "/vendors/river/orders/abc?session_id=cs_test_123");
  assert.equal(reservesAtStall("alcohol"), true);
  assert.equal(reservesAtStall("bread-and-bakery", true), true);
  assert.equal(reservesAtStall("bread-and-bakery"), false);
  const now = new Date("2026-11-12T15:00:00Z");
  assert.equal(futurePickupStart("2026-11-12T09:00", now, null).error, "Pick a pickup time that has not started.");
  assert.equal(futurePickupStart("2026-11-12T12:00", now, "2026-11-12T18:00:00.000Z").error, "That pickup time is earlier than the one already set.");
  assert.equal(futurePickupStart("2026-11-12T16:00", now, "2026-11-12T18:00:00.000Z").starts, "2026-11-12T21:00:00.000Z");
  const schedule = { commissionBps: 400, flatCents: 25 };
  assert.equal(
    applicationFeeRefundCents({
      applicationFeeCents: 115,
      alreadyRefundedCents: 0,
      subtotalCents: 1000,
      refundedSubtotalCents: 1000,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: true,
      retainPlatformFee: true,
    }),
    50,
  );
  assert.equal(
    applicationFeeRefundCents({
      applicationFeeCents: 115,
      alreadyRefundedCents: 0,
      subtotalCents: 1000,
      refundedSubtotalCents: 1000,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: true,
      retainPlatformFee: false,
    }),
    115,
  );
  assert.equal(
    applicationFeeRefundCents({
      applicationFeeCents: 115,
      alreadyRefundedCents: 0,
      subtotalCents: 1000,
      refundedSubtotalCents: 500,
      schedule,
      serviceFeeCents: 50,
      serviceFeeReturned: false,
    }),
    20,
  );
  const ready = orderLetter(
    {
      kind: "ready",
      order: {
        id: "11111111-1111-4111-8111-111111111111",
        item_name: "Rye",
        quantity: 1,
        charge_cents: 800,
        service_fee_cents: 50,
        fulfillment: "pickup",
        buyer_email: "buyer@example.com",
        status: "paid",
      },
      vendorId: VENDOR_ID,
      vendorName: "River Fruit",
      vendorSlug: "river-fruit",
      stallEmails: [],
    },
    "shopper",
  );
  assert.match(ready.text, /plus \$0\.50 service fee/);
  const confirmed = orderLetter(
    {
      kind: "confirmed",
      order: {
        id: "11111111-1111-4111-8111-111111111111",
        item_name: "Rye",
        quantity: 1,
        charge_cents: 800,
        service_fee_cents: 50,
        fulfillment: "pickup",
        buyer_email: "buyer@example.com",
        status: "paid",
        pickup_starts_at: "2026-11-14T16:00:00.000Z",
      },
      vendorId: VENDOR_ID,
      vendorName: "River Fruit",
      vendorSlug: "river-fruit",
      stallEmails: [],
    },
    "shopper",
  );
  const pickupStamp = formatTorontoStamp("2026-11-14T16:00:00.000Z");
  assert.ok(pickupStamp);
  assert.match(confirmed.text, /River Fruit confirmed Rye/);
  assert.equal(confirmed.text.includes(`Pickup is ${pickupStamp}.`), true);
  const confirmedWithoutTime = orderLetter(
    {
      kind: "confirmed",
      order: {
        id: "11111111-1111-4111-8111-111111111111",
        item_name: "Rye",
        quantity: 1,
        charge_cents: 800,
        service_fee_cents: 50,
        fulfillment: "pickup",
        buyer_email: "buyer@example.com",
        status: "paid",
      },
      vendorId: VENDOR_ID,
      vendorName: "River Fruit",
      vendorSlug: "river-fruit",
      stallEmails: [],
    },
    "shopper",
  );
  assert.doesNotMatch(confirmedWithoutTime.text, /Pickup is /);
  const reservedReady = orderLetter(
    {
      kind: "ready",
      order: {
        id: "11111111-1111-4111-8111-111111111111",
        item_name: "Cider",
        quantity: 1,
        charge_cents: 1200,
        service_fee_cents: 0,
        fulfillment: "pickup",
        buyer_email: "buyer@example.com",
        status: "reserved",
      },
      vendorId: VENDOR_ID,
      vendorName: "River Fruit",
      vendorSlug: "river-fruit",
      stallEmails: [],
    },
    "shopper",
  );
  assert.match(reservedReady.text, /Pay at the vendor and show ID/);
  assert.equal(torontoInstant("2026-11-12", "09:00"), "2026-11-12T14:00:00.000Z");
  assert.equal(checkoutSiteOrigin(site), site);
  assert.notEqual(
    checkoutSiteOrigin(site),
    originFromHost("preview.marketregular.com", "https", site),
  );
});

test("a webhook for the other Stripe mode is not acknowledged", () => {
  const previous = process.env.STRIPE_SECRET_KEY;
  try {
    process.env.STRIPE_SECRET_KEY = "sk_live_123";
    assert.equal(stripeWebhookModeStatus(false), 500);
    assert.equal(stripeWebhookModeStatus(true), 200);
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    assert.equal(stripeWebhookModeStatus(true), 500);
    assert.equal(stripeWebhookModeStatus(false), 200);
    process.env.STRIPE_SECRET_KEY = "rk_live_123";
    assert.equal(stripeWebhookModeStatus(false), 500);
  } finally {
    if (previous === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previous;
  }
});

test("a thin capability notice names the stall account after the signature matches", () => {
  assert.equal(
    thinEventSyncsAccount("v2.core.account[configuration.merchant].capability_status_updated"),
    true,
  );
  assert.equal(thinEventSyncsAccount("checkout.session.completed"), false);
  const secret = "whsec_test_secret";
  const previous = process.env.STRIPE_WEBHOOK_SECRET;
  const previousConnect = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "";
  try {
    const stripe = new Stripe("sk_test_123");
    const payload = JSON.stringify({
      id: "evt_thin",
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      livemode: false,
      related_object: { id: "acct_stall", type: "v2.core.account" },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    const delivery = readStripeWebhook(stripe, payload, signature);
    assert.equal(delivery?.kind, "thin");
    if (delivery?.kind !== "thin") return;
    assert.equal(delivery.accountId, "acct_stall");
    assert.equal(delivery.livemode, false);
    assert.throws(() => readStripeWebhook(stripe, payload, "t=1,v1=dead"));
    const stamp = formatTorontoStamp("2026-11-18T16:00:00.000Z");
    assert.ok(stamp);
    const paid = orderLetter(
      {
        kind: "paid",
        order: {
          id: "11111111-1111-4111-8111-111111111111",
          item_name: "Rye",
          quantity: 1,
          charge_cents: 800,
          service_fee_cents: 50,
          fulfillment: "pickup",
          buyer_email: "buyer@example.com",
          pickup_name: "Ada",
          market_name: "YUM! Market",
          pickup_starts_at: "2026-11-18T16:00:00.000Z",
        },
        vendorId: VENDOR_ID,
        vendorName: "River Fruit",
        vendorSlug: "river-fruit",
        stallEmails: [],
      },
      "shopper",
    );
    assert.match(paid.text, new RegExp(stamp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(paid.text, /Ada/);
    const moved = orderLetter(
      {
        kind: "pickup",
        order: {
          id: "11111111-1111-4111-8111-111111111111",
          item_name: "Rye",
          quantity: 1,
          charge_cents: 800,
          service_fee_cents: 50,
          fulfillment: "pickup",
          buyer_email: "buyer@example.com",
          pickup_starts_at: "2026-11-18T16:00:00.000Z",
        },
        vendorId: VENDOR_ID,
        vendorName: "River Fruit",
        vendorSlug: "river-fruit",
        stallEmails: ["stall@example.com"],
      },
      "shopper",
    );
    assert.equal(moved.subject, "Pickup time for Rye");
    assert.match(moved.text, /Pickup for Rye at River Fruit is/);
  } finally {
    if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous;
    if (previousConnect === undefined) delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    else process.env.STRIPE_CONNECT_WEBHOOK_SECRET = previousConnect;
  }
});
