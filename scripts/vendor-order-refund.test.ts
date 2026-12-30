import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cartApplicationFeeRefund,
  cartFeeAfterRefund,
  cartRefundDecision,
  cartRefundState,
} from "../src/lib/vendor-order-refund.ts";
import { applicationFeeCents, serviceFeeCents } from "../src/lib/selling.ts";

const lines = [
  { id: "a", chargeCents: 500 },
  { id: "b", chargeCents: 800 },
  { id: "c", chargeCents: 900 },
];
const schedule = { commissionBps: 400, flatCents: 25 };
const service = 99;
const application = 212;

function refund(partial: Partial<Parameters<typeof cartRefundState>[0]["refunds"][number]> & { id: string; amount: number }) {
  return {
    status: "succeeded",
    created: 1,
    metadata: null,
    ...partial,
  };
}

test("shopper cancel returns 2299 and the platform keeps 113", () => {
  const state = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [refund({ id: "re_1", amount: 2299, metadata: { scope: "order" } })],
  });
  assert.equal(state.lines.reduce((sum, line) => sum + line.refundedCents, 0) + state.serviceFeeRefundedCents, 2299);
  const fee = cartFeeAfterRefund({
    subtotalCents: 2200,
    refundedSubtotalCents: 2200,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 99,
    cause: "shopper",
  });
  assert.equal(fee.commissionCents + fee.flatCents + fee.serviceFeeCents, 113);
  assert.equal(cartApplicationFeeRefund({
    applicationFeeCents: application,
    alreadyRefundedCents: 0,
    subtotalCents: 2200,
    refundedSubtotalCents: 2200,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 99,
    cause: "shopper",
  }), 99);
});

test("vendor decline returns 2299 and the platform keeps 0", () => {
  const fee = cartFeeAfterRefund({
    subtotalCents: 2200,
    refundedSubtotalCents: 2200,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 99,
    cause: "vendor",
  });
  assert.equal(fee.voided, true);
  assert.equal(cartApplicationFeeRefund({
    applicationFeeCents: application,
    alreadyRefundedCents: 0,
    subtotalCents: 2200,
    refundedSubtotalCents: 2200,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 99,
    cause: "vendor",
  }), 212);
});

test("refunding the 800 item keeps 180 and refunds 32 of the application fee", () => {
  const state = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [refund({
      id: "re_item",
      amount: 800,
      metadata: { scope: "item", order_id: "b", item_cents: "800", fee_cents: "0" },
    })],
  });
  assert.equal(state.lines[1]?.refundedCents, 800);
  assert.equal(state.serviceFeeRefundedCents, 0);
  const fee = cartFeeAfterRefund({
    subtotalCents: 2200,
    refundedSubtotalCents: 800,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 0,
    cause: "vendor",
  });
  assert.equal(fee.commissionCents + fee.flatCents + fee.serviceFeeCents, 180);
  assert.equal(cartApplicationFeeRefund({
    applicationFeeCents: application,
    alreadyRefundedCents: 0,
    subtotalCents: 2200,
    refundedSubtotalCents: 800,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 0,
    cause: "vendor",
  }), 32);
});

test("then refunding the 500 item keeps 160 and 52 of the application fee is returned", () => {
  const fee = cartFeeAfterRefund({
    subtotalCents: 2200,
    refundedSubtotalCents: 1300,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 0,
    cause: "vendor",
  });
  assert.equal(fee.commissionCents + fee.flatCents + fee.serviceFeeCents, 160);
  assert.equal(cartApplicationFeeRefund({
    applicationFeeCents: application,
    alreadyRefundedCents: 32,
    subtotalCents: 2200,
    refundedSubtotalCents: 1300,
    schedule,
    serviceFeeCents: service,
    serviceFeeRefundedCents: 0,
    cause: "vendor",
  }), 20);
});

test("item refunds of 500 then 800 stay on those lines and keep the service fee", () => {
  const state = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [
      refund({ id: "re_a", amount: 500, created: 1, metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } }),
      refund({ id: "re_b", amount: 800, created: 2, metadata: { scope: "item", order_id: "b", item_cents: "800", fee_cents: "0" } }),
    ],
  });
  assert.equal(state.lines[0]?.refundedCents, 500);
  assert.equal(state.lines[1]?.refundedCents, 800);
  assert.equal(state.lines[2]?.refundedCents, 0);
  assert.equal(state.serviceFeeRefundedCents, 0);
});

test("the last remaining item also returns the 99 cent service fee", () => {
  const state = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [
      refund({ id: "re_a", amount: 500, created: 1, metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } }),
      refund({ id: "re_b", amount: 800, created: 2, metadata: { scope: "item", order_id: "b", item_cents: "800", fee_cents: "0" } }),
      refund({ id: "re_c", amount: 999, created: 3, metadata: { scope: "order" } }),
    ],
  });
  assert.equal(state.lines[2]?.refundedCents, 900);
  assert.equal(state.serviceFeeRefundedCents, 99);
  assert.equal(state.full, true);
});

test("a refund that later fails puts the cents back down", () => {
  const first = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [refund({ id: "re_a", amount: 500, metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } })],
  });
  assert.equal(first.lines[0]?.refundedCents, 500);
  const failed = cartRefundState({
    lines,
    serviceFeeCents: service,
    refunds: [refund({ id: "re_a", amount: 500, status: "failed", metadata: { scope: "item", order_id: "a", item_cents: "500", fee_cents: "0" } })],
  });
  assert.equal(failed.lines[0]?.refundedCents, 0);
});

test("service fee thresholds set the application fee", () => {
  assert.equal(serviceFeeCents(1499), 50);
  assert.equal(1499 + 50, 1549);
  assert.equal(applicationFeeCents(1499), 135);
  assert.equal(serviceFeeCents(1500), 99);
  assert.equal(1500 + 99, 1599);
  assert.equal(applicationFeeCents(1500), 184);
});

test("a matching succeeded refund is recorded and a pending refund waits", () => {
  assert.equal(cartRefundDecision({
    refunds: [refund({ id: "re_1", amount: 500, metadata: { mr_refund_attempt: "att" } })],
    attemptId: "att",
    requestedAt: new Date().toISOString(),
  }), "record");
  assert.equal(cartRefundDecision({
    refunds: [refund({ id: "re_1", amount: 500, status: "pending", metadata: { mr_refund_attempt: "att" } })],
    attemptId: "att",
    requestedAt: new Date().toISOString(),
  }), "wait");
});
