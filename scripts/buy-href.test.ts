import assert from "node:assert/strict";
import { test } from "node:test";
import { itemFromBuyHref } from "../src/lib/buy-href.ts";

test("a buy link yields the vendor slug and item id", () => {
  assert.deepEqual(
    itemFromBuyHref("/vendors/kind-bakery/buy/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
    { vendorSlug: "kind-bakery", itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  );
  assert.equal(itemFromBuyHref("/vendors/kind-bakery"), null);
});
