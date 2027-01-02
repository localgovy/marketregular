import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("account posts do not embed markets", () => {
  const source = readFileSync(new URL("../src/lib/data/account.ts", import.meta.url), "utf8");
  assert.equal(source.includes("markets("), false);
  assert.match(source, /select\("id, body, created_at, market_id"\)/);
});
