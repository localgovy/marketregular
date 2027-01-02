import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const middleware = readFileSync(new URL("../src/lib/supabase/middleware.ts", import.meta.url), "utf8");
const proxy = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");

test("no-store is set only when auth cookies are written or refreshed", () => {
  assert.match(middleware, /private, no-store/);
  assert.match(middleware, /wroteAuthCookie|authCookieWritten|refreshedAuthCookie/);
  assert.equal(middleware.includes("if (hasAuthCookie) {"), false);
  assert.match(middleware, /if \(wroteAuthCookie\)/);
  assert.match(middleware, /const finish/);
  assert.match(middleware, /return finish\(copyCookies/);
  const storeAt = middleware.indexOf("private, no-store");
  const wroteAt = Math.max(
    middleware.indexOf("wroteAuthCookie"),
    middleware.indexOf("authCookieWritten"),
    middleware.indexOf("refreshedAuthCookie"),
  );
  assert.ok(wroteAt > 0 && storeAt > wroteAt);
  assert.equal(proxy.includes("hasAuthCookie"), false);
});
