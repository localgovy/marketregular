import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(new URL("../src/app/auth/confirm/page.tsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/app/actions/auth.ts", import.meta.url), "utf8");
const pkce = readFileSync(new URL("../src/app/auth/pkce/route.ts", import.meta.url), "utf8");

test("confirm GET still does not verify the email token", () => {
  assert.equal(page.includes("verifyOtp"), false);
  assert.equal(pkce.includes("verifyOtp"), false);
  assert.match(page, /verifyEmailOtp/);
});

test("confirm asks the signed-in person to continue after the token is used", () => {
  assert.match(page, /ready/);
  assert.match(page, /user\.email/);
  assert.match(page, /SignOutForm/);
  const start = auth.indexOf("export async function verifyEmailOtp");
  assert.ok(start > 0);
  const next = auth.indexOf("export async function", start + 1);
  const body = auth.slice(start, next === -1 ? auth.length : next);
  assert.match(body, /\/auth\/confirm\?ready=1/);
  assert.equal(body.includes("signedInDestination"), false);
});
