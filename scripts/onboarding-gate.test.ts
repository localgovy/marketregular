import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onboardingExemptPath } from "../src/lib/onboarding.ts";
import { needsOnboarding } from "../src/lib/onboarding.ts";

const middleware = readFileSync(new URL("../src/lib/supabase/middleware.ts", import.meta.url), "utf8");
const catalog = readFileSync(new URL("../src/lib/data/catalog.ts", import.meta.url), "utf8");
const destination = readFileSync(new URL("../src/lib/signed-in-destination.ts", import.meta.url), "utf8");
const account = readFileSync(new URL("../src/app/account/page.tsx", import.meta.url), "utf8");
const login = readFileSync(new URL("../src/app/login/page.tsx", import.meta.url), "utf8");
const retry = readFileSync(new URL("../src/app/account/retry/page.tsx", import.meta.url), "utf8");
const saves = readFileSync(new URL("../src/app/actions/saves.ts", import.meta.url), "utf8");
const presence = readFileSync(new URL("../src/app/actions/presence.ts", import.meta.url), "utf8");
const visit = readFileSync(new URL("../src/app/actions/visit-plan.ts", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/app/actions/auth.ts", import.meta.url), "utf8");
const onboardingAction = readFileSync(new URL("../src/app/actions/onboarding.ts", import.meta.url), "utf8");
const cart = readFileSync(new URL("../src/app/actions/cart.ts", import.meta.url), "utf8");
const writable = readFileSync(new URL("../src/lib/writable-user.ts", import.meta.url), "utf8");

test("a profile read error goes to retry, not the onboarding form", () => {
  assert.equal(onboardingExemptPath("/account/retry"), true);
  assert.match(middleware, /\/account\/retry/);
  assert.match(destination, /\/account\/retry/);
  assert.match(account, /\/account\/retry/);
  assert.match(login, /\/account\/retry/);
  assert.equal(middleware.includes("if (!error && needsOnboarding"), false);
  assert.equal(catalog.includes("do not pretend this account still needs onboarding"), false);
  assert.equal(retry.includes("username"), false);
  assert.equal(retry.includes("favorite"), false);
  assert.match(retry, /tryAgain/);
  assert.match(readFileSync(new URL("../src/content/site-copy.ts", import.meta.url), "utf8"), /tryAgain: "Try again"/);
});

test("a missing onboarded_at still needs shopper onboarding", () => {
  assert.equal(needsOnboarding({ role: "user", onboarded_at: null }), true);
});

test("shopper writes require a finished profile", () => {
  assert.match(writable, /export async function requireOnboardedUser/);
  assert.match(saves, /requireOnboardedUser/);
  assert.match(presence, /requireOnboardedUser/);
  assert.match(visit, /requireOnboardedUser/);
  assert.match(auth, /requireOnboardedUser/);
  assert.match(onboardingAction, /requireOnboardedUser/);
  assert.equal(cart.includes("requireOnboardedUser"), false);
  assert.match(onboardingAction.slice(onboardingAction.indexOf("export async function completeOnboarding")), /requireWritableUser/);
});

test("a getUser error keeps the session and sends gated pages to retry", () => {
  assert.match(middleware, /getUser\(\)/);
  assert.match(middleware, /authError|userError|sessionError/);
  const errorAt = Math.max(
    middleware.indexOf("authError"),
    middleware.indexOf("userError"),
    middleware.indexOf("sessionError"),
  );
  assert.ok(errorAt > 0);
  const errorBlock = middleware.slice(errorAt, middleware.indexOf("if (user && request.cookies.get(SIGNED_IN_HINT)"));
  assert.equal(errorBlock.includes("SIGNED_IN_HINT"), false);
  assert.match(errorBlock, /\/account\/retry/);
  assert.match(middleware, /path === \"\/onboarding\"/);
  assert.match(middleware, /path !== \"\/account\/retry\"/);
  assert.match(middleware, /AuthSessionMissingError/);
});
