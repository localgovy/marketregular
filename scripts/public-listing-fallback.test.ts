import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { seedMarkets, seedVendors, toPublicMarket, toPublicVendor } from "../src/data/directory.ts";
import { localMarketContact, localVendorContact } from "../src/lib/data/local.ts";

test("seed public mappers omit phone, email, and claimed_by", () => {
  const market = toPublicMarket(seedMarkets[0]!);
  const vendor = toPublicVendor(seedVendors[0]!);
  assert.equal("phone" in market, false);
  assert.equal("email" in market, false);
  assert.equal("claimed_by" in market, false);
  assert.equal("phone" in vendor, false);
  assert.equal("email" in vendor, false);
  assert.equal("claimed_by" in vendor, false);
});

test("local listing contact still reads the seed phone and email", () => {
  const market = seedMarkets.find((row) => row.phone);
  const vendor = seedVendors[0];
  assert.ok(market);
  assert.ok(vendor);
  assert.deepEqual(localMarketContact(market.slug), {
    phone: market.phone ?? null,
    email: market.email ?? null,
  });
  assert.deepEqual(localVendorContact(vendor.slug), {
    phone: vendor.phone ?? null,
    email: vendor.email ?? null,
  });
  const catalog = readFileSync(new URL("../src/lib/data/catalog.ts", import.meta.url), "utf8");
  assert.match(catalog, /localMarketContact/);
  assert.match(catalog, /localVendorContact/);
});
