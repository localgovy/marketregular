import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mustSetPassword } from "../src/lib/password-gate.ts";
import { passwordChangeHref } from "../src/lib/auth-redirect.ts";

const auth = readFileSync(new URL("../src/app/actions/auth.ts", import.meta.url), "utf8");
const portal = readFileSync(new URL("../src/lib/file-portal-application.ts", import.meta.url), "utf8");
const issue = readFileSync(new URL("../src/lib/issue-vendor-password.ts", import.meta.url), "utf8");
const onboarding = readFileSync(new URL("../src/app/actions/onboarding.ts", import.meta.url), "utf8");
const admin = readFileSync(new URL("../src/lib/admin.ts", import.meta.url), "utf8");
const writable = readFileSync(new URL("../src/lib/writable-user.ts", import.meta.url), "utf8");
const selling = readFileSync(new URL("../src/app/actions/selling.ts", import.meta.url), "utf8");

test("an owed one-time password is not marked chosen", () => {
  assert.equal(mustSetPassword({ must_set_password: true }), true);
  assert.match(issue, /export async function markChosenPasswordUnlessOwed/);
  assert.match(issue, /mustSetPassword\(fresh\.user\.app_metadata\)/);
  assert.equal(auth.includes("await markChosenVendorPassword(admin, user)"), false);
  assert.match(auth, /markChosenPasswordUnlessOwed/);
  assert.match(portal, /mustSetPassword\(user\.app_metadata\)/);
});

test("portal signup with an owed password returns to the password page", () => {
  assert.match(auth, /passwordChangeHref/);
  assert.equal(passwordChangeHref("/vendor"), "/account/password?next=%2Fvendor");
});

test("requireWritableUser refuses an owed password", () => {
  assert.match(writable, /export async function requireWritableUser/);
  assert.match(writable, /mustSetPassword/);
  assert.match(writable, /Set a password first/);
  assert.match(admin, /requireWritableUser/);
});

test("account deletion takes the sign-in slot before probing the password", () => {
  const deleteAt = auth.indexOf("export async function deleteAccount");
  assert.ok(deleteAt > 0);
  const body = auth.slice(deleteAt);
  const slotAt = body.indexOf("takeSignInSlot");
  const probeAt = body.indexOf("confirmCurrentPassword");
  assert.ok(slotAt > 0 && probeAt > slotAt);
});

test("portal filing refuses an owed password", () => {
  const start = portal.indexOf("async function fileForUser");
  assert.ok(start > 0);
  const body = portal.slice(start, portal.indexOf("async function", start + 1));
  assert.match(body, /mustSetPassword/);
});

test("chosen-password marks re-read the live owed flag first", () => {
  const start = issue.indexOf("export async function markChosenPasswordUnlessOwed");
  assert.ok(start > 0);
  const body = issue.slice(start, issue.indexOf("export async function markChosenVendorPassword"));
  const liveAt = body.indexOf("getUserById");
  const owedAt = body.indexOf("mustSetPassword");
  assert.ok(liveAt > 0 && owedAt > liveAt);
  assert.match(body, /error \|\| !fresh\.user/);
});

test("buyer order reads refuse an owed password", () => {
  const start = selling.indexOf("export async function loadBuyerOrders");
  assert.ok(start > 0);
  const body = selling.slice(start);
  assert.match(body, /requireWritableUser/);
});

test("handle checks take a handle slot", () => {
  const start = onboarding.indexOf("export async function usernameAvailable");
  const end = onboarding.indexOf("export async function completeOnboarding");
  const body = onboarding.slice(start, end);
  assert.match(body, /takeHandleSlot/);
  assert.equal(body.includes("takeCatalogSlot"), false);
});
