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
