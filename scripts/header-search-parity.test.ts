import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { clearDirectoryMemory, searchDirectory, shareHeaderSearch } from "../src/lib/data/catalog.ts";
import { loadColdHeaderDirectory, loadHeaderSearchInputs } from "../src/lib/data/header-directory.ts";
import {
  rankHeaderSearch,
  type HeaderDirectory,
  type HeaderMenuRow,
  type HeaderSearchHit,
  type HeaderSearchSuggestions,
} from "../src/lib/header-search-rank.ts";
import { VENDOR_SALES_OPEN } from "../src/lib/selling.ts";
import { stripeChargesConfigured } from "../src/lib/stripe.ts";

function loadEnv(path: string) {
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq);
    let value = trimmed.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnv(join(import.meta.dirname, "..", ".env.local"));

const QUERIES = ["bread", "pies", "egg", "honey", "apple pie", "wychwood", "crème", "bee people"];

function adapt(directory: Awaited<ReturnType<typeof searchDirectory>>): HeaderDirectory {
  return {
    vendors: directory.vendors.map((vendor) => ({
      id: vendor.id,
      slug: vendor.slug,
      name: vendor.name,
      logo_url: vendor.logo_url,
    })),
    markets: directory.markets.map((market) => ({
      id: market.id,
      slug: market.slug,
      name: market.name,
      city: market.city,
      province: market.province,
      logo_url: market.logo_url,
    })),
    halls: directory.halls,
    schedulesByMarket: directory.schedulesByMarket,
  };
}

function stripSale(rows: HeaderMenuRow[]): HeaderMenuRow[] {
  return rows.map((row) => ({ ...row, menuId: null }));
}

function logoFilled(before: HeaderSearchHit[], after: HeaderSearchHit[]) {
  assert.equal(after.length, before.length);
  for (let index = 0; index < before.length; index += 1) {
    const left = before[index];
    const right = after[index];
    assert.ok(left && right);
    assert.equal(right.href, left.href);
    assert.equal(right.name, left.name);
    assert.equal(right.detail, left.detail);
    assert.equal(right.priceCents, left.priceCents);
    assert.deepEqual(right.saleOffer ?? null, left.saleOffer ?? null);
    if (left.logoUrl) assert.equal(right.logoUrl, left.logoUrl);
  }
}

function sameSuggestions(query: string, before: HeaderSearchSuggestions, after: HeaderSearchSuggestions) {
  assert.deepEqual(after.guides, before.guides, query);
  assert.equal(after.productsFirst, before.productsFirst, query);
  logoFilled(before.products, after.products);
  logoFilled(before.vendors, after.vendors);
  logoFilled(before.markets, after.markets);
}

test("header search cache keeps the fifty newest queries", async () => {
  clearDirectoryMemory();
  for (let i = 0; i < 55; i += 1) {
    const value = await shareHeaderSearch(`q${i}`, async () => `v${i}`);
    assert.equal(value, `v${i}`);
  }
  let reloaded = false;
  const oldest = await shareHeaderSearch("q0", async () => {
    reloaded = true;
    return "fresh";
  });
  assert.equal(reloaded, true);
  assert.equal(oldest, "fresh");
  let recentReloaded = false;
  const recent = await shareHeaderSearch("q54", async () => {
    recentReloaded = true;
    return "nope";
  });
  assert.equal(recentReloaded, false);
  assert.equal(recent, "v54");
  clearDirectoryMemory();
});

test("header search matches the directory ranking", async () => {
  const cardSalesOpen = VENDOR_SALES_OPEN && stripeChargesConfigured();
  for (const query of QUERIES) {
    const now = new Date();
    const started = Date.now();
    const inputs = await loadHeaderSearchInputs(query);
    const cold = await loadColdHeaderDirectory(
      query,
      inputs.menuRows.map((row) => row.vendor_id),
    );
    const loaded = Date.now() - started;
    inputs.directory = cold;
    const oldDirectory = adapt(await searchDirectory({ q: query }, now));
    const previous = await rankHeaderSearch({
      query,
      now,
      cardSalesOpen,
      directory: oldDirectory,
      menuRows: stripSale(inputs.menuRows),
    });
    const next = await rankHeaderSearch({
      query,
      now,
      cardSalesOpen,
      directory: inputs.directory,
      menuRows: inputs.menuRows,
    });
    sameSuggestions(query, previous, next);
    assert.ok(loaded < 8000, `${query} took ${loaded}ms`);
  }
});
