import assert from "node:assert/strict";
import { test } from "node:test";
import { applicationFeeRefundCents, feeAfterRefund } from "../src/lib/selling.ts";

const schedule = { commissionBps: 400, flatCents: 25 };

test("a shopper cancel returns the service fee and keeps the platform fee", () => {
  const parts = feeAfterRefund({
    subtotalCents: 1000,
    refundedSubtotalCents: 1000,
    schedule,
    serviceFeeCents: 50,
    serviceFeeReturned: true,
    retainPlatformFee: true,
  });
  assert.equal(parts.commissionCents, 40);
  assert.equal(parts.flatCents, 25);
  assert.equal(parts.serviceFeeCents, 0);
});

test("a vendor decline returns the platform fee and the service fee", () => {
  const parts = feeAfterRefund({
    subtotalCents: 1000,
    refundedSubtotalCents: 1000,
    schedule,
    serviceFeeCents: 50,
    serviceFeeReturned: true,
    retainPlatformFee: false,
  });
  assert.equal(parts.voided, true);
});

test("a partial refund recalculates the percent and keeps the flat fee", () => {
  const parts = feeAfterRefund({
    subtotalCents: 1000,
    refundedSubtotalCents: 400,
    schedule,
    serviceFeeCents: 50,
    serviceFeeReturned: false,
    retainPlatformFee: true,
  });
  assert.equal(parts.commissionCents, 24);
  assert.equal(parts.flatCents, 25);
  assert.equal(parts.serviceFeeCents, 50);
});

test("the application fee refund matches the fee still due", () => {
  const refund = applicationFeeRefundCents({
    applicationFeeCents: 115,
    alreadyRefundedCents: 0,
    subtotalCents: 1000,
    refundedSubtotalCents: 1000,
    schedule,
    serviceFeeCents: 50,
    serviceFeeReturned: true,
    retainPlatformFee: true,
  });
  assert.equal(refund, 50);
});

