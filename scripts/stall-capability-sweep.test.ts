import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { sweepInactiveStallAccounts } from "../src/lib/stall-capability-sweep.ts";
import { stallCheckoutOwner } from "../src/lib/stall-checkout-binding.ts";

test("web checkout requires the published, approved stall's current owner and card-ready account", async () => {
  const vendor = { status: "published", selling_approved: true, claimed_by: "owner-a" };
  const account = { stripe_account_id: "acct_fixture", card_payments_active: true, owner_user_id: "owner-a" };
  const client = createClient("https://fixture.invalid", "fixture-key", {
    auth: { persistSession: false },
    global: {
      async fetch(input) {
        const url = new URL(String(input));
        const query = url.searchParams;
        assert.equal(url.pathname, "/rest/v1/vendors");
        assert.equal(query.get("id"), "eq.vendor-fixture");
        assert.equal(query.get("select"), "claimed_by,vendor_stripe_accounts!inner(owner_user_id)");
        const matches = query.get("status") === `eq.${vendor.status}` &&
          query.get("selling_approved") === `eq.${vendor.selling_approved}` &&
          query.get("vendor_stripe_accounts.stripe_account_id") === `eq.${account.stripe_account_id}` &&
          query.get("vendor_stripe_accounts.card_payments_active") === `eq.${account.card_payments_active}`;
        return Response.json(matches ? [{ ...vendor, vendor_stripe_accounts: account }] : []);
      },
    },
  });
  const read = () => stallCheckoutOwner(client, "vendor-fixture", "acct_fixture");
  assert.equal(await read(), "owner-a");
  vendor.selling_approved = false;
  assert.equal(await read(), null);
  vendor.selling_approved = true;
  vendor.status = "draft";
  assert.equal(await read(), null);
  vendor.status = "published";
  vendor.claimed_by = "owner-b";
  assert.equal(await read(), null);
  account.owner_user_id = "owner-b";
  account.stripe_account_id = "acct_replacement";
  assert.equal(await read(), null);
  account.stripe_account_id = "acct_fixture";
  account.card_payments_active = false;
  assert.equal(await read(), null);
});

test("the capability sweep rotates past the first 200, even after a Stripe failure", async () => {
  const rows = Array.from({ length: 205 }, (_, i) => ({
    vendor_id: String(i).padStart(3, "0"),
    stripe_account_id: `acct_fixture_${i}`,
    capabilities_checked_at: null as string | null,
  }));
  const client = createClient("https://fixture.invalid", "fixture-key", {
    auth: { persistSession: false },
    global: {
      async fetch(input, init) {
        const query = new URL(String(input)).searchParams;
        if (init?.method === "PATCH") {
          assert.equal(query.get("card_payments_active"), "eq.false");
          const row = rows.find((item) => query.get("vendor_id") === `eq.${item.vendor_id}`);
          assert.ok(row);
          assert.equal(query.get("stripe_account_id"), `eq.${row.stripe_account_id}`);
          row.capabilities_checked_at = JSON.parse(String(init.body)).capabilities_checked_at;
          return Response.json([{ vendor_id: row.vendor_id }]);
        }
        assert.equal(query.get("card_payments_active"), "eq.false");
        assert.equal(query.get("limit"), "200");
        assert.equal(query.get("order"), "capabilities_checked_at.asc.nullsfirst,vendor_id.asc");
        return Response.json([...rows].sort((a, b) =>
          (a.capabilities_checked_at ?? "").localeCompare(b.capabilities_checked_at ?? "") ||
          a.vendor_id.localeCompare(b.vendor_id),
        ).slice(0, 200));
      },
    },
  });
  let visited: string[] = [];
  assert.equal(await sweepInactiveStallAccounts(client, async ({ vendor_id }) => {
    visited.push(vendor_id);
    if (vendor_id === "000") throw new Error("Stripe timeout");
  }, () => new Date("2026-12-01T10:00:00Z")), 1);
  assert.equal(new Set(visited).size, 200);
  assert.equal(rows[0]?.capabilities_checked_at, "2026-12-01T10:00:00.000Z");
  assert.equal(rows[200]?.capabilities_checked_at, null);
  visited = [];
  assert.equal(await sweepInactiveStallAccounts(client, async ({ vendor_id }) => {
    visited.push(vendor_id);
  }, () => new Date("2026-12-01T11:00:00Z")), 0);
  assert.deepEqual(visited.slice(0, 5).sort(), ["200", "201", "202", "203", "204"]);
  assert.equal(new Set(visited).size, 200);
});

test("a failed capability query is not reported as an empty successful sweep", async () => {
  const client = createClient("https://fixture.invalid", "fixture-key", {
    auth: { persistSession: false },
    global: {
      fetch: async () => Response.json({ code: "42703", message: "missing column" }, { status: 400 }),
    },
  });
  await assert.rejects(sweepInactiveStallAccounts(client, async () => assert.fail("unexpected Stripe call")), /42703/);
});
