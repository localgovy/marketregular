import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  canChangePassword,
  mustSetPassword,
  passwordChangeAllowed,
  recentlySignedIn,
  recoveryMatchesUser,
} from "../src/lib/password-gate.ts";
import { signPasswordRecovery } from "../src/lib/password-recovery.ts";
import {
  authEmailCallbackUrl,
  authEmailNextPath,
  passwordChangeHref,
  passwordResetHref,
  safePath,
} from "../src/lib/auth-redirect.ts";
import { signedInDestination } from "../src/lib/signed-in-destination.ts";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  alignIssuedPassword,
  CHOSEN_PASSWORD_MARKER,
  claimPasswordAction,
  decryptVendorPassword,
  encryptVendorPassword,
  generateVendorPassword,
  readVendorPassword,
  secretAfterFailedAuth,
  vendorPasswordKey,
} from "../src/lib/vendor-password.ts";

const ALPHABET = /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789]{12}$/;

test("a one-time password is 12 unambiguous characters", () => {
  const first = generateVendorPassword();
  const second = generateVendorPassword();
  assert.match(first, ALPHABET);
  assert.match(second, ALPHABET);
  assert.notEqual(first, second);
});

test("the stall password round-trips and rejects a changed copy", () => {
  const key = randomBytes(32);
  const sealed = encryptVendorPassword("stall-pass-1", key);
  assert.equal(decryptVendorPassword(sealed, key), "stall-pass-1");
  const long = encryptVendorPassword("x".repeat(72), key);
  assert.ok(sealed.length >= 20 && sealed.length <= 500);
  assert.ok(long.length <= 500);
  const flipped = sealed.slice(0, -1) + (sealed.endsWith("a") ? "b" : "a");
  assert.throws(() => decryptVendorPassword(flipped, key));
});

test("the stall password key is 32 bytes of base64", () => {
  const key = randomBytes(32).toString("base64");
  process.env.VENDOR_PASSWORD_KEY = `  ${key}  `;
  assert.equal(vendorPasswordKey()?.toString("base64"), key);
  process.env.VENDOR_PASSWORD_KEY = "short";
  assert.equal(vendorPasswordKey(), null);
  delete process.env.VENDOR_PASSWORD_KEY;
  assert.equal(vendorPasswordKey(), null);
});

test("a failed sign-in update restores the previous password copy", () => {
  assert.deepEqual(secretAfterFailedAuth(null), { action: "delete" });
  assert.deepEqual(secretAfterFailedAuth({ ciphertext: "v1.old", chosen: true }), {
    action: "restore",
    row: { ciphertext: "v1.old", chosen: true },
  });
});

test("the email uses the password that is actually stored", () => {
  assert.deepEqual(alignIssuedPassword("attempted", "attempted"), {
    password: "attempted",
    realign: false,
  });
  assert.deepEqual(alignIssuedPassword("attempted", "stored"), {
    password: "stored",
    realign: true,
  });
});

test("a later approval does not rotate a chosen password or one they already set", () => {
  assert.equal(claimPasswordAction(null, false), "issue");
  assert.equal(claimPasswordAction(null, false, true), "skip");
  assert.equal(claimPasswordAction(null, true, true), "issue");
  assert.equal(claimPasswordAction({ chosen: false }, false), "issue");
  assert.equal(claimPasswordAction({ chosen: false }, false, true), "skip");
  assert.equal(claimPasswordAction({ chosen: false }, true), "resend");
  assert.equal(claimPasswordAction({ chosen: true }, false), "skip");
  assert.equal(claimPasswordAction({ chosen: true }, true, true), "skip");
});

test("a recovery link can replace the password and a chosen secret is not readable", () => {
  assert.equal(
    canChangePassword({ recovery: true, hasPassword: true, currentOk: false, recentSignIn: false }),
    true,
  );
  assert.equal(
    canChangePassword({ recovery: false, hasPassword: true, currentOk: false, recentSignIn: true }),
    false,
  );
  assert.equal(
    canChangePassword({ recovery: false, hasPassword: true, currentOk: true, recentSignIn: false }),
    true,
  );
  assert.equal(
    canChangePassword({ recovery: false, hasPassword: false, currentOk: false, recentSignIn: true }),
    true,
  );
  assert.equal(
    recoveryMatchesUser("11111111-1111-4111-8111-111111111111", "11111111-1111-4111-8111-111111111111"),
    false,
  );
  assert.equal(
    recoveryMatchesUser("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"),
    false,
  );
  assert.equal(recoveryMatchesUser("1", "11111111-1111-4111-8111-111111111111"), false);
  assert.equal(readVendorPassword(CHOSEN_PASSWORD_MARKER, true), null);
  assert.equal(readVendorPassword("v1.still-sealed", true), null);
  assert.equal(CHOSEN_PASSWORD_MARKER.length >= 20, true);
});

test("the first sign-in can only open the new-password page", () => {
  assert.equal(mustSetPassword({ must_set_password: true }), true);
  assert.equal(mustSetPassword({ must_set_password: false }), false);
  assert.equal(mustSetPassword(null), false);
  assert.equal(passwordChangeAllowed("/account/password"), true);
  assert.equal(passwordChangeAllowed("/account/password?next=/vendor"), true);
  assert.equal(passwordChangeAllowed("/auth/confirm"), true);
  assert.equal(passwordChangeAllowed("/vendor"), false);
  assert.equal(passwordChangeAllowed("/account"), false);
  assert.equal(passwordChangeAllowed("/privacy"), false);
});

test("email links can carry the return path into a fresh browser without a cookie", () => {
  const origin = "https://www.marketregular.com";
  const next = "/markets?q=peas%20%26%20beans&weekday=6#results";
  const callback = authEmailCallbackUrl(origin, next, true);
  const emailLink = new URL("/auth/confirm", origin);
  emailLink.searchParams.set("redirect_to", callback);
  assert.equal(authEmailNextPath(emailLink.searchParams.get("redirect_to")), next);
  assert.equal(new URL(callback).searchParams.get("flow"), "recovery");
  assert.equal(new URL(passwordChangeHref(next), origin).searchParams.get("next"), next);
  assert.equal(new URL(passwordResetHref(next), origin).searchParams.get("next"), next);
});

test("auth return paths preserve encoded values and avoid auth loops", () => {
  assert.equal(safePath("/market?request=55555555-5555-4555-8555-555555555555"), "/market?request=55555555-5555-4555-8555-555555555555");
  assert.equal(safePath("/products?q=a%26b%25"), "/products?q=a%26b%25");
  assert.equal(safePath("/account#delete"), "/account#delete");
  for (const path of ["/login/", "/saved/../signup", "/auth/callback", "https://example.test", "//example.test"]) {
    assert.equal(safePath(path), "/account");
  }
  assert.equal(authEmailNextPath("https://example.test/auth/callback?next=/saved"), null);
  assert.equal(authEmailNextPath("https://www.marketregular.com/auth/callback?next=//example.test"), "/account");
  assert.equal(passwordChangeHref("/account/password"), "/account/password");
});

test("passwordless account settings recognize the actual recent sign-in window", () => {
  const now = Date.parse("2026-12-04T12:40:00Z");
  assert.equal(recentlySignedIn({ last_sign_in_at: "2026-12-04T12:30:01Z" }, now), true);
  assert.equal(recentlySignedIn({ last_sign_in_at: "2026-12-04T12:30:00Z" }, now), false);
  assert.equal(recentlySignedIn({ last_sign_in_at: "2026-12-04T12:40:01Z" }, now), false);
  assert.equal(recentlySignedIn({}, now), false);
});

test("a recovery cookie is a signed token, not a raw user id", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const key = "k".repeat(32);
  process.env.PASSWORD_RECOVERY_KEY = key;
  const issuedAt = Date.now();
  const token = signPasswordRecovery(userId, issuedAt, key);
  assert.ok(token);
  assert.equal(recoveryMatchesUser(userId, userId), false);
  assert.equal(recoveryMatchesUser(token ?? "", userId), true);
  assert.equal(recoveryMatchesUser(token ?? "", other), false);
  assert.equal(recoveryMatchesUser(`${token}x`, userId), false);
  const expired = signPasswordRecovery(userId, issuedAt - 11 * 60 * 1000, key);
  assert.equal(recoveryMatchesUser(expired ?? "", userId), false);
  delete process.env.PASSWORD_RECOVERY_KEY;
  assert.equal(recoveryMatchesUser(token ?? "", userId), false);
});

test("post-auth redirects choose the gate directly and keep the query and fragment", async () => {
  const shopper = { app_metadata: {} } as User;
  const forced = { app_metadata: { must_set_password: true } } as User;
  const next = "/saved?ref=signup#saved-content";
  const client = {
    rpc: async (name: string) => ({
      data: name === "my_profile" ? { id: "fixture-shopper", role: "user", onboarded_at: null } : false,
      error: null,
    }),
  } as unknown as SupabaseClient;
  assert.equal(await signedInDestination(client, shopper, next), `/onboarding?next=${encodeURIComponent(next)}`);
  assert.equal(await signedInDestination(client, forced, next), `/account/password?next=${encodeURIComponent(next)}`);
  assert.equal(await signedInDestination(client, shopper, "/vendor?error=request#request"), "/vendor?error=request#request");
});
