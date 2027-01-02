import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { honeyVendor, HONEY_SMALL_ID } from "./fixtures/imports.ts";
import { pricesForSnapshot, sameFrame } from "../src/lib/imports/desk-channel.ts";
import { compareOwnedPrices } from "../src/lib/imports/server/preview.ts";
import { commitProofAccepts, signImportProof, verifyImportProof } from "../src/lib/imports/server/proof.ts";
import { readCommitRequest } from "../src/lib/imports/server/request.ts";
import { menuRevision } from "../src/lib/imports/server/hashes.ts";
import { admitImportActor } from "../src/lib/imports/server/gate.ts";

const key = "proof-key-proof-key-proof-key-32";
const row = honeyVendor().menu[0]!;

test("a signed price selection fails when the price, actor, or time changes", () => {
  const items = [{ id: row.id, revision: row.revision, priceCents: 750 }];
  const proof = signImportProof({
    actorId: "11111111-1111-4111-8111-111111111111",
    vendorId: honeyVendor().listingId,
    requestKey: "request-key-00000001",
    items,
    now: 1_000,
  }, key);
  assert.equal(verifyImportProof(proof, key, 1_000), true);
  assert.equal(verifyImportProof({ ...proof, expiresAt: proof.expiresAt }, key, proof.expiresAt), false);
  assert.equal(verifyImportProof({ ...proof, signature: `${proof.signature}x` }, key, 1_000), false);
  assert.equal(verifyImportProof(proof, "another-proof-key-another-proof-32", 1_000), false);
  const confirmed = signImportProof({
    actorId: "11111111-1111-4111-8111-111111111111",
    vendorId: honeyVendor().listingId,
    requestKey: "request-key-00000001",
    items: [{ ...items[0]!, confirmExtreme: true }],
    now: 1_000,
  }, key);
  assert.equal(verifyImportProof(confirmed, key, 1_000), true);
  assert.notEqual(confirmed.signature, proof.signature);
  assert.equal(menuRevision({ ...row, priceCents: 750 }) === row.revision, false);
});

test("sale, alcohol, ambiguous, and stale rows are refused together", () => {
  const base = { ...row, forSale: false, containsAlcohol: false, productCategory: null };
  const stale = compareOwnedPrices({
    rows: [base],
    items: [{ id: base.id, revision: "a".repeat(32), priceCents: 750 }],
  });
  assert.equal(stale.ok, false);
  const selling = compareOwnedPrices({
    rows: [{ ...base, forSale: true }],
    items: [{ id: base.id, revision: menuRevision({ ...base, forSale: true }), priceCents: 750 }],
  });
  assert.equal(selling.ok, false);
  const pair = compareOwnedPrices({
    rows: [base, { ...honeyVendor().menu[1]!, name: base.name }],
    items: [{ id: base.id, revision: base.revision, priceCents: 750 }],
  });
  assert.equal(pair.ok, false);
  const alcohol = compareOwnedPrices({
    rows: [{ ...base, productCategory: "Alcohol" }],
    items: [{ id: base.id, revision: menuRevision({ ...base, productCategory: "Alcohol" }), priceCents: 750 }],
  });
  assert.equal(alcohol.ok, false);
  const swing = compareOwnedPrices({
    rows: [base],
    items: [{ id: base.id, revision: base.revision, priceCents: 7000 }],
  });
  assert.equal(swing.ok, false);
  const confirmedSwing = compareOwnedPrices({
    rows: [base],
    items: [{ id: base.id, revision: base.revision, priceCents: 7000, confirmExtreme: true }],
  });
  assert.equal(confirmedSwing.ok, true);
  const frame = { origin: "https://marketregular.com", source: { name: "frame" } };
  const other = { origin: frame.origin, source: { name: "other" } };
  const applied = [{ id: base.id, priceCents: 750, revision: base.revision }];
  const sellingMenu = honeyVendor();
  sellingMenu.menu[0] = { ...sellingMenu.menu[0]!, forSale: true };
  assert.equal(pricesForSnapshot(honeyVendor(), applied).length, 1);
  assert.equal(pricesForSnapshot(honeyVendor(), [{ ...applied[0]!, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" }]).length, 0);
  assert.equal(pricesForSnapshot(sellingMenu, applied).length, 0);
  assert.equal(sameFrame(frame, frame), true);
  assert.equal(sameFrame(other, frame), false);
  assert.equal(HONEY_SMALL_ID, base.id);
});

test("a commit needs the signed preview for this exact review attempt", async () => {
  const actorId = "11111111-1111-4111-8111-111111111111";
  const vendorId = honeyVendor().listingId;
  const items = [{ id: row.id, revision: row.revision, priceCents: 750, confirmExtreme: false }];
  const requestKey = "request-key-attempt001";
  const proof = signImportProof({ actorId, vendorId, requestKey, items, now: 1_000 }, key);
  assert.equal(commitProofAccepts(proof, { actorId, vendorId, requestKey, items }, key, 1_000), true);
  assert.equal(commitProofAccepts(proof, { actorId, vendorId, requestKey: "request-key-attempt002", items }, key, 1_000), false);
  assert.equal(commitProofAccepts(proof, { actorId, vendorId, requestKey, items: [{ ...items[0]!, priceCents: 800 }] }, key, 1_000), false);
  assert.equal(commitProofAccepts(proof, { actorId, vendorId, requestKey, items }, key, proof.expiresAt), false);
  assert.equal(commitProofAccepts({ ...proof, signature: `${proof.signature}x` }, { actorId, vendorId, requestKey, items }, key, 1_000), false);
  const request = new Request("https://www.marketregular.com/api/owner-import/commit", {
    method: "POST",
    headers: {
      origin: "https://www.marketregular.com",
      host: "www.marketregular.com",
      "content-type": "application/json",
    },
    body: JSON.stringify({ vendorId, requestKey, items }),
  });
  const rejected = await readCommitRequest(request);
  assert.equal(rejected.ok, false);
  const commit = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/lib/imports/server/commit.ts"), "utf8");
  assert.match(commit, /export async function commitImport[\s\S]*readCommitRequest/);
  assert.doesNotMatch(commit, /take_import_request/);
  assert.match(commit, /take_import_probe/);
  assert.doesNotMatch(commit, /if \(intent === "receipt"\) return/);
  const commitHandler = commit.slice(commit.indexOf("export async function commitImport"), commit.indexOf("export async function readImportReceipt"));
  assert.doesNotMatch(commitHandler, /compareOwnedPrices|menuRows/);
  const receiptHandler = commit.slice(commit.indexOf("export async function readImportReceipt"));
  assert.doesNotMatch(receiptHandler, /refreshPublicPrices/);
  const invalidate = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/lib/imports/server/invalidate.ts"), "utf8");
  assert.match(invalidate, /revalidatePath\("\/find\/\[slug\]", "page"\)/);
  assert.match(invalidate, /revalidatePath\("\/products"\)/);
  assert.match(invalidate, /revalidatePath\("\/products\/browse\/\[aisle\]\/\[sort\]", "page"\)/);
});

test("an owner can run 50 checks in 10 minutes without a 429", async () => {
  let probes = 0;
  for (let index = 0; index < 50; index += 1) {
    const gate = await admitImportActor({
      ownsVendor: true,
      published: true,
      takeProbe: async () => {
        probes += 1;
        return probes <= 30;
      },
    });
    assert.equal(gate.ok, true);
    assert.notEqual(gate.ok ? 200 : gate.status, 429);
  }
  assert.equal(probes, 0);

  let failed = 0;
  for (let index = 0; index < 31; index += 1) {
    const gate = await admitImportActor({
      ownsVendor: false,
      published: true,
      takeProbe: async () => {
        failed += 1;
        return failed <= 30;
      },
    });
    assert.equal(gate.ok, false);
    if (index < 30) assert.equal(gate.ok ? 200 : gate.status, 404);
    else assert.equal(gate.ok ? 200 : gate.status, 429);
  }

  const ownerAfterProbes = await admitImportActor({
    ownsVendor: true,
    published: true,
    takeProbe: async () => false,
  });
  assert.equal(ownerAfterProbes.ok, true);
});
