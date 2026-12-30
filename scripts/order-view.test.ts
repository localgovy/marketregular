import assert from "node:assert/strict";
import { after, test } from "node:test";
import { canReportNoShow, orderGroups } from "../src/lib/order-view.ts";
import { clockDate, clockInstant, restoreTestClock, startTestClock } from "./helpers/test-clock.ts";

startTestClock();
after(() => restoreTestClock());

function charge(partial: Record<string, unknown>) {
  return {
    id: "c1",
    vendor_id: "v",
    market_id: "m",
    pickup_group_id: "g",
    pickup_on: clockDate(0),
    pickup_starts_at: clockInstant(clockDate(0), "09:00"),
    pickup_ends_at: clockInstant(clockDate(0), "19:00"),
    fulfillment: "pickup",
    status: "paid",
    subtotal_cents: 800,
    service_fee_cents: 50,
    ...partial,
  };
}

test("order groups keep each charge and its own lines", () => {
  const mixed = orderGroups({
    charges: [
      charge({ id: "card", status: "paid", subtotal_cents: 800 }),
      charge({ id: "alcohol", status: "reserved", subtotal_cents: 0, service_fee_cents: 0 }),
    ],
    orders: [
      { id: "l1", vendor_charge_id: "card", item_name: "Sourdough", quantity: 1, charge_cents: 800 },
      { id: "l2", vendor_charge_id: "alcohol", item_name: "Cider", quantity: 1, charge_cents: 0 },
    ],
  });
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0]?.charges.length, 2);
  assert.equal(mixed[0]?.charges[0]?.lines[0]?.item_name, "Sourdough");
  assert.equal(mixed[0]?.charges[1]?.status, "reserved");

  assert.equal(orderGroups({ charges: [charge({ status: "reserved", subtotal_cents: 0 })], orders: [] })[0]?.charges[0]?.status, "reserved");
  assert.equal(orderGroups({ charges: [charge({ status: "pending" })], orders: [] })[0]?.charges[0]?.status, "pending");
  assert.equal(orderGroups({ charges: [charge({ status: "refunded" })], orders: [] })[0]?.charges[0]?.status, "refunded");
  assert.equal(orderGroups({ charges: [charge({ status: "expired" })], orders: [] })[0]?.charges[0]?.status, "expired");
});

test("no-show is only offered for an open paid or reserved order inside pickup", () => {
  const window = { startsAt: "2027-01-06T14:00:00.000Z", endsAt: "2027-01-07T00:00:00.000Z", now: Date.parse("2027-01-06T16:00:00.000Z") };
  assert.equal(canReportNoShow({ ...window, status: "paid" }), true);
  assert.equal(canReportNoShow({ ...window, status: "partially_refunded" }), true);
  assert.equal(canReportNoShow({ ...window, status: "reserved" }), true);
  for (const status of ["pending", "expired", "refunded", "cancelled", "refund_pending"]) {
    assert.equal(canReportNoShow({ ...window, status }), false);
  }
  assert.equal(canReportNoShow({ ...window, status: "paid", now: Date.parse("2027-01-06T13:00:00.000Z") }), false);
});
