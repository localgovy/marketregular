import assert from "node:assert/strict";
import { test } from "node:test";
import { isTrustedSiteHost } from "../src/lib/site-host.ts";
import { callbackOrigin } from "../src/lib/auth-redirect.ts";

test("only the live site hosts and loopback are trusted", () => {
  assert.equal(isTrustedSiteHost("www.marketregular.com"), true);
  assert.equal(isTrustedSiteHost("marketregular.com"), true);
  assert.equal(isTrustedSiteHost("localhost"), true);
  assert.equal(isTrustedSiteHost("127.0.0.1"), true);
  assert.equal(isTrustedSiteHost("auth.marketregular.com"), false);
  assert.equal(isTrustedSiteHost("evil.marketregular.com"), false);
  assert.equal(isTrustedSiteHost("evil-marketregular.com"), false);
});

test("auth callbacks do not keep an untrusted subdomain", () => {
  assert.equal(
    callbackOrigin({ nextUrl: new URL("https://evil.marketregular.com/auth/pkce") }),
    "https://www.marketregular.com",
  );
});
