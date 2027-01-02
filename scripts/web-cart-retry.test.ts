import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { reuseWebCartPurchase } from "../src/lib/cart-retry.ts";

const cart = readFileSync(new URL("../src/app/actions/cart.ts", import.meta.url), "utf8");
const selling = readFileSync(new URL("../src/app/actions/selling.ts", import.meta.url), "utf8");
const start = readFileSync(new URL("../src/lib/web-cart.ts", import.meta.url), "utf8");

const existing = {
  id: "purchase-1",
  buyer_id: null as string | null,
  guest_email: "guest@example.test",
};

test("a guest retry reuses the purchase only when the guest email matches", () => {
  assert.deepEqual(
    reuseWebCartPurchase({
      existing,
      buyerId: null,
      guestEmail: "guest@example.test",
    }),
    { purchaseId: "purchase-1" },
  );
  assert.deepEqual(
    reuseWebCartPurchase({
      existing,
      buyerId: null,
      guestEmail: "other@example.test",
    }),
    { error: "This checkout changed. Refresh and try again." },
  );
  assert.deepEqual(
    reuseWebCartPurchase({
      existing,
      buyerId: "buyer-1",
      guestEmail: "guest@example.test",
    }),
    { error: "This checkout changed. Refresh and try again." },
  );
});

test("startWebCart checks guest email before returning an existing attempt", () => {
  const startAt = start.indexOf("export async function startWebCart");
  const body = start.slice(startAt, start.indexOf("export async function", startAt + 10));
  assert.match(body, /reuseWebCartPurchase/);
  assert.match(body, /guest_email/);
});

test("signed-in cart and stall writes refuse an owed password", () => {
  assert.match(cart, /requireWritableUser/);
  assert.match(selling, /requireWritableUser/);
  const placeAt = selling.indexOf("export async function placeStallOrder");
  assert.match(selling.slice(placeAt, placeAt + 400), /requireWritableUser/);
});
