import assert from "node:assert/strict";
import { test } from "node:test";

test("offer requests wait about 30 ms and split into groups of 48", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ offers: {} }), { status: 200 });
  }) as typeof fetch;
  const store = await import("../src/components/offer-store.ts");
  for (let index = 0; index < 50; index += 1) {
    const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, "0")}`;
    store.requestOffer(id);
  }
  await new Promise((resolve) => setTimeout(resolve, 80));
  globalThis.fetch = original;
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0]!, "http://local.test").searchParams.get("ids")?.split(",").length, 48);
  assert.equal(new URL(calls[1]!, "http://local.test").searchParams.get("ids")?.split(",").length, 2);
});
