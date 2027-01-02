import assert from "node:assert/strict";
import { test } from "node:test";
import { allowlistFromMigrations, rpcCallsInSrc } from "./data-api-allowlist.mjs";

test("every user-session rpc in src is on the reconstructed Data API allowlist", () => {
  const { names } = allowlistFromMigrations();
  const calls = rpcCallsInSrc();
  assert.ok(calls.length > 20, "expected to find rpc calls in src");

  const unknown = calls.filter((call) => call.kind === "unknown" || call.names.length === 0);
  assert.deepEqual(
    unknown.map((call) => `${call.file}:${call.line} ${call.receiver}`),
    [],
    "classify every src rpc call as user-session or service-role",
  );

  const missing = [];
  for (const call of calls) {
    if (call.kind !== "user") continue;
    for (const name of call.names) {
      if (!names.has(name)) missing.push(`${name} at ${call.file}:${call.line}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.equal(names.has("username_is_taken"), true);
});
