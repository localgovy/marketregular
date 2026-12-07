import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CANONICAL_ORIGIN,
  isProductionAliasHost,
  productionAliasRedirect,
  PRODUCTION_ALIAS_HOST_PATTERN,
} from "../src/lib/production-alias-redirect.ts";

test("the production alias redirect is a permanent path-preserving hop to www", () => {
  const rule = productionAliasRedirect();
  assert.equal(rule.permanent, true);
  assert.equal(rule.source, "/:path*");
  assert.equal(rule.destination, `${CANONICAL_ORIGIN}/:path*`);
  assert.equal(rule.has?.[0]?.type, "host");
  assert.equal(rule.has?.[0]?.value, PRODUCTION_ALIAS_HOST_PATTERN);
  assert.equal(new URL(CANONICAL_ORIGIN).hostname, "www.marketregular.com");
  assert.equal(isProductionAliasHost(new URL(CANONICAL_ORIGIN).host), false);
});

test("only the exact production alias matches, including a port", () => {
  for (const host of [
    "marketregular.vercel.app",
    "MarketRegular.Vercel.App",
    "marketregular.vercel.app:443",
    "marketregular.vercel.app:80",
  ]) {
    assert.equal(isProductionAliasHost(host), true, host);
  }
  for (const host of [
    null,
    undefined,
    "",
    "www.marketregular.com",
    "www.marketregular.com:443",
    "marketregular.com",
    "marketregular.com:443",
    "localhost",
    "localhost:3456",
    "127.0.0.1",
    "127.0.0.1:3456",
    "marketregular-git-main-local-govy.vercel.app",
    "marketregular-local-govy.vercel.app",
    "marketregular-abc123-local-govy.vercel.app",
    "www.marketregular.vercel.app",
    "preview.marketregular.vercel.app",
    "marketregular.vercel.app.evil.example",
    "evil-marketregular.vercel.app",
    "marketregularXvercelXapp",
  ]) {
    assert.equal(isProductionAliasHost(host), false, String(host));
  }
});
