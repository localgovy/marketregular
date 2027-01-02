import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { menuFormOrigin } from "../src/lib/imports/forms.ts";
import { MAX_IMPORT_REQUEST_BYTES, readPriceRequest } from "../src/lib/imports/server/request.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const prices = readFileSync(join(root, "supabase/migrations/20261217161000_owner_import_prices.sql"), "utf8");
const guards = readFileSync(join(root, "supabase/migrations/20261217180000_owner_import_guards.sql"), "utf8");
const guard = readFileSync(join(root, "supabase/migrations/20261217160000_guard_owned_menu_edits.sql"), "utf8");

test("import functions are service-role only and menu edits require the loaded revision", () => {
  assert.match(prices, /grant execute on function public\.commit_vendor_import_prices\(uuid, uuid, text, text, text, jsonb\) to service_role/);
  assert.match(prices, /revoke all on function public\.commit_vendor_import_prices\(uuid, uuid, text, text, text, jsonb\) from public, anon, authenticated/);
  assert.equal(prices.includes("reject_postgis_data_api"), false);
  assert.equal(prices.includes("to authenticated"), false);
  assert.match(guard, /p_expected_revision is distinct from v_revision/);
  assert.match(guard, /for update/);
  assert.match(prices, /for_sale = false/);
  assert.match(prices, /cardinality\(v_ids\), 0\) = 0/);
  assert.match(guards, /grant execute on function public\.purge_import_receipts\(\) to service_role/);
  assert.match(guards, /revoke all on function public\.purge_import_receipts\(\) from public, anon, authenticated/);
  assert.match(guards, /grant execute on function public\.take_import_request\(uuid\) to service_role/);
  assert.doesNotMatch(guards, /grant delete on table public\.import_receipts/);
  assert.match(guards, /confirmExtreme/);
  assert.match(guards, /priced_menu_items/);
  assert.match(guards, /revoke all on function import_private\.priced_menu_items\(uuid, uuid\[\]\) from public, anon, authenticated/);
  assert.match(guards, /old_price_cents/);
  const privacy = readFileSync(join(root, "supabase/migrations/20261217190000_owner_import_receipt_privacy.sql"), "utf8");
  assert.match(privacy, /drop column if exists old_price_cents/);
  assert.match(privacy, /pg_advisory_xact_lock\(881124/);
  assert.doesNotMatch(privacy, /old_price_cents, new_price_cents/);
  const guardsFollowup = readFileSync(join(root, "supabase/migrations/20270102120000_owner_import_receipt_guards.sql"), "utf8");
  assert.match(guardsFollowup, /take_import_probe/);
  assert.match(guardsFollowup, /status = 'published'/);
  assert.match(guardsFollowup, /expires_at > pg_catalog.now\(\)/);
  assert.match(guardsFollowup, /changed_count/);
  const receiptHandler = readFileSync(join(root, "src/lib/imports/server/commit.ts"), "utf8");
  assert.match(receiptHandler, /changed < 0/);
  assert.doesNotMatch(receiptHandler, /changed < 1/);
});

test("a season edit is dirty and the revision field alone is not", () => {
  const origin = menuFormOrigin([
    ["name", "Honey"],
    ["season", "Summer"],
    ["expected_revision", "abc"],
  ]);
  const season = menuFormOrigin([
    ["name", "Honey"],
    ["season", "Fall"],
    ["expected_revision", "abc"],
  ]);
  const revisionOnly = menuFormOrigin([
    ["name", "Honey"],
    ["season", "Summer"],
    ["expected_revision", "def"],
  ]);
  assert.notEqual(origin, season);
  assert.equal(origin, revisionOnly);
});

test("price preview and commit body intake stops reading at the streaming size limit", async () => {
  const headers = {
    host: "marketregular.test",
    origin: "https://marketregular.test",
    "content-type": "application/json",
  };
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_IMPORT_REQUEST_BYTES));
      controller.enqueue(Uint8Array.of(32));
    },
    cancel() { cancelled = true; },
  });
  const init: RequestInit & { duplex: "half" } = { method: "POST", headers, body, duplex: "half" };
  const result = await readPriceRequest(new Request("https://marketregular.test/api/owner-import/preview", init));
  assert.equal(!result.ok && result.status, 413);
  assert.equal(cancelled, true);

  const vendorId = "11111111-1111-4111-8111-111111111111";
  const request = (value: unknown) => new Request("https://marketregular.test/api/owner-import/preview", {
    method: "POST", headers, body: JSON.stringify(value),
  });
  const price = { vendorId, requestKey: "test-request-key1", items: [{
    id: vendorId, revision: "a".repeat(32), priceCents: 750, confirmExtreme: false,
  }] };
  assert.equal((await readPriceRequest(request(price))).ok, true);
  const extra = await readPriceRequest(request({ ...price, sheet: "test source text" }));
  assert.equal(!extra.ok && extra.status, 400);
});
