import assert from "node:assert/strict";
import { test } from "node:test";
import { orderGroups } from "../src/lib/order-view.ts";

function charge(partial: Record<string, unknown>) {
  return {
    id: "c1",
    vendor_id: "v",
    market_id: "m",
    pickup_group_id: "g",
    pickup_on: "2026-12-30",
    pickup_starts_at: "2026-12-30T14:00:00.000Z",
    pickup_ends_at: "2026-12-30T22:00:00.000Z",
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
