import assert from "node:assert/strict";
import { test } from "node:test";
import { publicOffer, type LiveOffer } from "../src/lib/offer-types.ts";

test("the public offer strips vendor, seller, account and market ids", () => {
  const offer = {
    itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Sourdough",
    vendorSlug: "kind-bakery",
    vendorName: "Kind Bakery",
    imageUrl: null,
    priceCents: 800,
    reserve: false,
    cart: true,
    phoneListed: true,
    options: [],
    vendorId: "vendor",
    sellerUserId: "seller",
    accountId: "acct_secret",
    marketIds: { evergreen: "market" },
  } as LiveOffer & Record<string, unknown>;
  const published = publicOffer(offer);
  assert.equal("vendorId" in published, false);
  assert.equal("sellerUserId" in published, false);
  assert.equal("accountId" in published, false);
  assert.equal("marketIds" in published, false);
  assert.equal(published.priceCents, 800);
});
