import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  INVITE_FIT,
  inviteDays,
  inviteFitScore,
  inviteMessage,
  inviteSearchWords,
  presentVendorSearch,
  rankVendorSearch,
  type VendorSearchCard,
} from "../src/lib/vendor-invite.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function card(overrides: Partial<VendorSearchCard> & Pick<VendorSearchCard, "id" | "name">): VendorSearchCard {
  return {
    slug: overrides.name.toLowerCase(),
    about: null,
    logoUrl: null,
    categories: [],
    products: [],
    halls: [],
    sameCity: false,
    weekdayOverlap: false,
    hasMenu: false,
    distanceKm: null,
    reachable: "none",
    invitesOpen: true,
    onRoster: false,
    inviteId: null,
    inviteStatus: null,
    inviteNote: null,
    ...overrides,
  };
}

test("an invitation needs text, and it stops at 2000 characters", () => {
  assert.equal(inviteMessage("  Come sell with us.  "), "Come sell with us.");
  assert.equal(inviteMessage("   "), null);
  assert.equal(inviteMessage("a".repeat(2000))?.length, 2000);
  assert.equal(inviteMessage("a".repeat(2001)), null);
});

test("days have to be open at that market", () => {
  assert.deepEqual(inviteDays([6, 6], [0, 6]), [6]);
  assert.equal(inviteDays([], [6]), null);
  assert.equal(inviteDays([0], [6]), null);
  assert.equal(inviteDays([6.5], [6]), null);
});

test("search words keep letters and drop wildcards", () => {
  assert.deepEqual(inviteSearchWords("  Jamaican sourdough!! "), ["jamaican", "sourdough"]);
  assert.deepEqual(inviteSearchWords("%"), []);
  assert.deepEqual(inviteSearchWords("a"), []);
});

test("a wanted category outranks a category the roster is missing", () => {
  const baker = card({
    id: A,
    name: "Harbour",
    categories: ["bread-and-bakery"],
    hasMenu: true,
    reachable: "inbox",
  });
  const eggs = card({
    id: B,
    name: "Nest",
    categories: ["eggs"],
    hasMenu: true,
    reachable: "inbox",
  });
  const looking = inviteFitScore(baker, ["bread-and-bakery"], { eggs: 0 });
  const missing = inviteFitScore(eggs, ["bread-and-bakery"], { eggs: 0 });
  assert.equal(looking - missing, INVITE_FIT.lookingFor - INVITE_FIT.missingCategory);
  const ranked = rankVendorSearch([eggs, baker], "fit", ["bread-and-bakery"], { eggs: 0 });
  assert.deepEqual(ranked.map((row) => row.name), ["Harbour", "Nest"]);
});

test("with nothing picked, a missing category outranks one the roster already has", () => {
  const crowded = card({
    id: A,
    name: "Another loaf",
    categories: ["bread-and-bakery"],
    hasMenu: true,
    reachable: "email",
  });
  const scarce = card({
    id: B,
    name: "New eggs",
    categories: ["eggs"],
    hasMenu: true,
    reachable: "email",
  });
  const ranked = rankVendorSearch([crowded, scarce], "fit", [], { "bread-and-bakery": 15 });
  assert.deepEqual(ranked.map((row) => row.name), ["New eggs", "Another loaf"]);
  assert.equal(inviteFitScore(crowded, [], { "bread-and-bakery": 15 }), INVITE_FIT.menu + INVITE_FIT.reachable);
});

test("nearest puts a known distance ahead of a vendor with no place", () => {
  const far = card({ id: A, name: "Far", distanceKm: 12 });
  const close = card({ id: B, name: "Close", distanceKm: 2 });
  const none = card({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Nowhere" });
  const ranked = rankVendorSearch([none, far, close], "nearest", [], {});
  assert.deepEqual(ranked.map((row) => row.name), ["Close", "Far", "Nowhere"]);
});

test("a search card drops the contact fields", () => {
  const parsed = presentVendorSearch({
    looking_for: ["bread-and-bakery", "made-up"],
    roster_counts: { eggs: 2, "not-a-category": 9 },
    vendors: [{
      id: A,
      slug: "harbour",
      name: "Harbour",
      email: "secret-vendor@example.com",
      phone: "416-555-0100",
      claimed_by: B,
      reachable: "email",
      categories: ["bread-and-bakery"],
      same_city: true,
      has_menu: true,
      invites_open: true,
      products: [{ name: "Sourdough", price_cents: 800 }],
    }],
  });
  const encoded = JSON.stringify(parsed);
  assert.equal(encoded.includes("secret-vendor@example.com"), false);
  assert.equal(encoded.includes("416-555-0100"), false);
  assert.equal(encoded.includes(B), false);
  assert.equal(parsed.vendors[0]?.sameCity, true);
  assert.equal(parsed.vendors[0]?.products[0]?.priceCents, 800);
  assert.deepEqual(parsed.lookingFor, ["bread-and-bakery"]);
  assert.deepEqual(parsed.rosterCounts, { eggs: 2 });
});

test("the data api allowlist names the invite calls", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261207200000_vendor_invites.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /'search_vendors_for_market'/);
  assert.match(sql, /'vendor_invite_inbox'/);
  assert.match(sql, /'invite'::text/);
  assert.doesNotMatch(sql, /email, phone, or the owner id'[\s\S]*select[^;]*v\.email/i);
});
