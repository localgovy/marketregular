import assert from "node:assert/strict";
import { test } from "node:test";
import { cartRequestHash, readCartCheckout } from "../src/lib/cart-request.ts";
import { checkoutAllowsVendor } from "../src/lib/checkout-mode.ts";
import { orderLinkMatches, signOrderLink } from "../src/lib/order-link.ts";
import { serviceFeeCents } from "../src/lib/selling.ts";

test("a retried checkout reuses the same request hash", () => {
  const request = readCartCheckout({
    attemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    pickupName: "Sam",
    email: "sam@example.test",
    groups: [{
      vendorSlug: "kind-bakery",
      marketSlug: "evergreen",
      date: "2026-12-26",
      kind: "pickup",
      lines: [{ menuItemId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", quantity: 1, priceCents: 800 }],
    }],
  });
  assert.equal("error" in request, false);
  if ("error" in request) return;
  assert.equal(cartRequestHash(request), cartRequestHash(request));
});

test("checkout stays closed unless the switch allows the vendor", () => {
  assert.equal(checkoutAllowsVendor({ mode: "off", testVendorIds: [] }, "v1"), false);
  assert.equal(checkoutAllowsVendor({ mode: "test", testVendorIds: ["v1"] }, "v1"), true);
  assert.equal(checkoutAllowsVendor({ mode: "test", testVendorIds: ["v1"] }, "v2"), false);
  assert.equal(checkoutAllowsVendor({ mode: "open", testVendorIds: [] }, "v2"), true);
});

test("a guest order link rejects a changed token", () => {
  const key = "k".repeat(32);
  const token = signOrderLink("purchase", 1, key);
  assert.ok(token);
  assert.equal(orderLinkMatches("purchase", 1, token!, key), true);
  assert.equal(orderLinkMatches("purchase", 1, `${token}x`, key), false);
  assert.equal(orderLinkMatches("other", 1, token!, key), false);
});

test("service fee thresholds used at checkout", () => {
  assert.equal(serviceFeeCents(1499), 50);
  assert.equal(serviceFeeCents(1500), 99);
});
