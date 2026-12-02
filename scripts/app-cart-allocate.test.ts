import assert from "node:assert/strict";
import test from "node:test";
import { allocateReturned, type CartLine } from "../src/lib/app-cart-allocate.ts";

function line(id: string, chargeCents: number, refundedCents = 0): CartLine {
  return { id, chargeCents, refundedCents, status: "paid" };
}

test("a line refund does not take the service fee", () => {
  const result = allocateReturned([line("a", 500), line("b", 800)], 99, false, 500);
  assert.equal(result.lines[0]?.refundedCents, 500);
  assert.equal(result.lines[1]?.refundedCents, 0);
  assert.equal(result.serviceRefunded, false);
});

test("the last line can return the service fee with the item", () => {
  const result = allocateReturned([line("a", 500, 500), line("b", 800)], 99, false, 500 + 800 + 99);
  assert.equal(result.lines[1]?.refundedCents, 800);
  assert.equal(result.serviceRefunded, true);
});

test("a second notice of the same refund is a no-op", () => {
  const once = allocateReturned([line("a", 500)], 50, false, 500);
  const twice = allocateReturned(once.lines, 50, once.serviceRefunded, 500);
  assert.equal(twice.lines[0]?.refundedCents, 500);
  assert.equal(twice.serviceRefunded, false);
});
