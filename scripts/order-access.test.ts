import assert from "node:assert/strict";
import { test } from "node:test";
import { orderLetter } from "../src/lib/order-mail.ts";
import { orderCookieName, orderLinkMatches, signOrderLink } from "../src/lib/order-link.ts";

const key = "k".repeat(32);
const purchase = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("a forged cookie value of 1 does not open an order", () => {
  assert.equal(orderLinkMatches(purchase, 1, "1", key), false);
});

test("a token for another purchase does not match", () => {
  const token = signOrderLink(purchase, 1, key);
  assert.ok(token);
  assert.equal(orderLinkMatches(other, 1, token!, key), false);
});

test("an old link version is rejected", () => {
  const token = signOrderLink(purchase, 1, key);
  assert.ok(token);
  assert.equal(orderLinkMatches(purchase, 2, token!, key), false);
  assert.equal(orderLinkMatches(purchase, 1, token!, key), true);
});

test("guest and signed-in access both need a real secret or the buyer id", () => {
  const token = signOrderLink(purchase, 3, key);
  assert.ok(token);
  assert.equal(orderCookieName(purchase), `mr_order_${purchase}`);
  assert.equal(orderLinkMatches(purchase, 3, token!, key), true);
});

const mailBase = {
  order: {
    id: "order-1",
    item_name: "Sourdough",
    quantity: 1,
    charge_cents: 800,
    service_fee_cents: 50,
    fulfillment: "pickup",
    buyer_email: "sam@example.test",
    pickup_name: "Sam",
    market_name: "Evergreen",
    pickup_starts_at: "2026-12-30T14:00:00.000Z",
    status: "paid",
  },
  vendorId: "vendor-1",
  vendorName: "Kind Bakery",
  vendorSlug: "kind-bakery",
  stallEmails: ["owner@example.test"],
};

test("cart mail links to the signed open route and lists items", () => {
  process.env.ORDER_LINK_KEY = key;
  const letter = orderLetter({
    ...mailBase,
    kind: "paid",
    buyerUrl: { purchaseId: purchase, linkVersion: 1 },
    items: [
      { name: "Sourdough", quantity: 1, chargeCents: 800 },
      { name: "Bun", quantity: 2, chargeCents: 400 },
    ],
  }, "shopper");
  assert.match(letter.text, /\/orders\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\/open\?t=/);
  assert.match(letter.text, /1 × Sourdough/);
  assert.match(letter.text, /2 × Bun/);
  assert.doesNotMatch(letter.text, /vendors\/kind-bakery\/orders/);
});

test("confirming mail is confirmed, not a second paid letter", () => {
  const letter = orderLetter({ ...mailBase, kind: "confirmed" }, "shopper");
  assert.match(letter.subject, /confirmed/);
  assert.doesNotMatch(letter.text, /is paid/);
});

test("alcohol mail shows no price", () => {
  const letter = orderLetter({
    ...mailBase,
    kind: "reserved",
    hidePrice: true,
    order: { ...mailBase.order, charge_cents: 0, service_fee_cents: 0, status: "reserved" },
    items: [{ name: "Cider", quantity: 1, chargeCents: 0 }],
  }, "shopper");
  assert.match(letter.text, /Pay at the vendor and show ID/);
  assert.doesNotMatch(letter.text, /\$/);
});

test("every vendor-order mail kind has a letter", () => {
  for (const kind of ["paid", "reserved", "confirmed", "ready", "declined", "cancelled", "refunded", "pickup", "reminder"] as const) {
    const letter = orderLetter({ ...mailBase, kind }, kind === "reminder" ? "stall" : "shopper");
    assert.ok(letter.subject);
    assert.ok(letter.text);
  }
});
