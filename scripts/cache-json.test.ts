import assert from "node:assert/strict";
import { test } from "node:test";
import { DIRECTORY_CACHE_BUDGET, joinCacheJson, splitCacheJson } from "../src/lib/directory-cache.ts";

test("a cache json split rejoins to the same value", () => {
  const value = {
    markets: Array.from({ length: 40 }, (_, index) => ({
      id: `m-${index}`,
      about: "a".repeat(80),
      name: `Market ${index} 🍎`,
    })),
    note: "plain",
  };
  const chunks = splitCacheJson(value, 500);
  assert.ok(chunks);
  assert.ok(chunks.length > 1);
  assert.deepEqual(joinCacheJson(chunks), value);
});

test("a value under the budget stays one piece", () => {
  const chunks = splitCacheJson({ ok: true }, DIRECTORY_CACHE_BUDGET);
  assert.deepEqual(chunks, [JSON.stringify({ ok: true })]);
});
