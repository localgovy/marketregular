import assert from "node:assert/strict";
import { test } from "node:test";
import { menuOverlaysForSnapshot, parseDeskMessage, snapshotWithImportedPrices, importFrameHash } from "../src/lib/imports/desk-channel.ts";
import { claimApply, menuFormOrigin, mergeMenuOverlays, overlayImportedMenu, retainedMenuFields, retainMenuOverlays } from "../src/lib/imports/forms.ts";
import { priceCheckAttempt, saveCheckedPrices } from "../src/lib/imports/save-client.ts";
import { menuRevision } from "../src/lib/imports/server/hashes.ts";
import { vendorSnapshot } from "../src/lib/imports/snapshot.ts";
import { canCommitPrices, selectedPriceItems, emptyDesk, withGrid } from "../src/lib/imports/state.ts";
import { previewCellDisplay } from "../src/lib/imports/privacy.ts";
import { parseSaveReceipt } from "../src/lib/imports/save-client.ts";
import { parseVendorPortal } from "../src/lib/vendor-portal.ts";
import { projectOwnedMenuItem } from "../src/lib/vendor-portal-revisions.ts";
import { cedarMarket, honeyGrid, honeyVendor } from "./fixtures/imports.ts";

const vendor = honeyVendor();
const honey = vendor.menu[0]!;
const revisionAt = (priceCents: number | null) => menuRevision({ ...honey, priceCents });
const priceAt = (priceCents: number, baseRevision = honey.revision) => ({
  id: honey.id, priceCents, revision: revisionAt(priceCents), baseRevision,
});
const requested = [{ id: honey.id, revision: honey.revision, priceCents: 750, confirmExtreme: false }];

test("an applied message and a market preview carry no source text", () => {
  const applied = menuOverlaysForSnapshot(vendor, [
    { ...priceAt(750), name: "secret-cell" },
  ]);
  assert.equal(applied.length, 1);
  assert.equal(JSON.stringify(applied).includes("secret-cell"), false);
  const market = withGrid(emptyDesk(cedarMarket()), honeyGrid);
  assert.equal(selectedPriceItems(market).length, 0);
  assert.equal(canCommitPrices("market", true), false);
});

test("the imported price is retired after the persisted row advances", () => {
  const item = {
    id: honey.id,
    name: "Honey",
    price_cents: 700,
    season: "Summer",
    revision: honey.revision,
  };
  const imported = mergeMenuOverlays([item], {}, [priceAt(750)]);
  const [overlaid] = overlayImportedMenu([item], imported);
  assert.equal(overlaid?.price_cents, 750);
  assert.equal(overlaid?.revision, revisionAt(750));
  assert.equal(overlaid?.season, "Summer");
  assert.deepEqual(retainMenuOverlays([overlaid!], imported), {});
  const manuallySaved = { ...item, price_cents: 1_000, revision: revisionAt(1_000) };
  assert.deepEqual(overlayImportedMenu([manuallySaved], imported), [manuallySaved]);
  const retired = retainMenuOverlays([manuallySaved], imported);
  assert.deepEqual(overlayImportedMenu([item], retired), [item], "the overlay cannot return if the original price is restored");
  assert.deepEqual(mergeMenuOverlays([manuallySaved], retired, [priceAt(750)]), {}, "do not rebase a late receipt onto a manual edit");

  const newer = mergeMenuOverlays([item], imported, [priceAt(800, revisionAt(750))]);
  const stillPending = retainMenuOverlays([overlaid!], newer);
  assert.equal(overlayImportedMenu([overlaid!], stillPending)[0]?.price_cents, 800, "a refresh from the first import cannot undo the second");
  assert.deepEqual(retainMenuOverlays([item], stillPending), {});
});

test("classified alcohol keeps the revision of the raw stored row", () => {
  const [listing] = parseVendorPortal([{
    id: vendor.listingId, name: vendor.listingName, slug: "cedar-orchard",
    menus: [{ id: honey.id, name: honey.name, price_cents: 700, for_sale: false, contains_alcohol: true, product_category: "alcohol" }],
  }]);
  assert.ok(listing);
  const [item] = listing.menus;
  assert.ok(item);
  const resolved = projectOwnedMenuItem(item, false);
  assert.equal(resolved.contains_alcohol, true, "the owner form still treats the item as alcohol");
  const raw = { ...honey, containsAlcohol: false, productCategory: "alcohol" };
  assert.equal(resolved.revision, menuRevision(raw));
  assert.equal(projectOwnedMenuItem(item, true).revision, menuRevision({ ...raw, containsAlcohol: true }));
  assert.equal(projectOwnedMenuItem(item, undefined).revision, null, "never invent a revision for an unavailable raw flag");
  assert.equal(vendorSnapshot({ ...listing, menus: [resolved] }).menu[0]?.revision, resolved.revision);
});

test("a conflict keeps other edits dirty and replaces only the price and revision", () => {
  const kept = retainedMenuFields([
    ["name", "Honey"],
    ["season", "Fall"],
    ["price", "7.00"],
    ["expected_revision", "a".repeat(32)],
  ]);
  assert.equal(kept.get("season"), "Fall");
  assert.equal(kept.has("price"), false);
  assert.equal(kept.has("expected_revision"), false);
  assert.notEqual(
    menuFormOrigin([["name", "Honey"], ["season", "Summer"]]),
    menuFormOrigin(kept),
  );
  assert.notEqual(
    menuFormOrigin([["name", "Honey"], ["season", "Fall"]]),
    menuFormOrigin([["name", "Honey&season=Fall"]]),
  );
  assert.equal(
    menuFormOrigin([["offer_terms", "Pickup Friday\r\nBring a bag"]]),
    menuFormOrigin([["offer_terms", "Pickup Friday\nBring a bag"]]),
  );
  const pending = { current: false };
  assert.equal(claimApply(pending), true);
  assert.equal(claimApply(pending), false);
});

test("the open desk receives the saved price and a fresh check uses the new revision", () => {
  const updated = snapshotWithImportedPrices(vendor, [priceAt(750)]);
  const envelope = parseDeskMessage({ type: "mr-import-snapshot", snapshot: updated, writesEnabled: true }, importFrameHash(vendor));
  assert.equal(envelope?.snapshot.kind, "vendor");
  if (envelope?.snapshot.kind !== "vendor") throw new Error("Missing vendor snapshot");
  assert.equal(envelope.snapshot.menu[0]?.priceCents, 750);
  const draft = withGrid(emptyDesk(envelope.snapshot), honeyGrid);
  draft.selections = { 1: honey.id };
  draft.locale = "en-CA";
  assert.deepEqual(selectedPriceItems(draft), [], "the same price is no longer a change");
  draft.grid[1]![3] = "$8.00";
  assert.deepEqual(selectedPriceItems(draft), [{ ...requested[0], priceCents: 800, revision: revisionAt(750) }]);
});

test("a fresh check gets a new key even when the price returns to the same amount", () => {
  const first = priceCheckAttempt(vendor.listingId, requested, null);
  assert.equal(priceCheckAttempt(vendor.listingId, requested, first), first);
  const afterManualRestore = priceCheckAttempt(vendor.listingId, requested, null);
  assert.notEqual(afterManualRestore.body.requestKey, first.body.requestKey);
  assert.deepEqual(afterManualRestore.body.items, first.body.items);
});

test("a lost commit response retries the receipt lookup without leaking source data", async () => {
  const { body } = priceCheckAttempt(vendor.listingId, requested, null);
  const requests: { path: string; body: unknown }[] = [];
  const send: typeof fetch = async (path, init) => {
    requests.push({ path: String(path), body: JSON.parse(String(init?.body)) });
    switch (requests.length) {
      case 1: return new Response("bad response", { status: 200 });
      case 2: return Response.json({ error: "Not found yet." }, { status: 404 });
      case 3: throw new Error("Network unavailable");
      default: return Response.json({
        items: [{ id: honey.id, priceCents: null, revision: revisionAt(null) }],
        changed: 1,
      });
    }
  };
  const receipt = await saveCheckedPrices(body, "proof", false, send, async () => {});
  assert.deepEqual(receipt, { kind: "saved", receipt: { items: [], changed: 1, replay: true } });
  assert.deepEqual(requests[0], { path: "/api/owner-import/commit", body: { ...body, proof: "proof" } });
  assert.equal(requests.length, 4);
  for (const request of requests.slice(1)) {
    assert.deepEqual(request, { path: "/api/owner-import/receipt", body: { vendorId: body.vendorId, requestKey: body.requestKey } });
  }
});

test("sheet preview blanks private cells and keeps a 10-digit SKU", () => {
  assert.equal(previewCellDisplay("import-smoke-private@example.test", "description", "Contact Email"), "");
  assert.equal(previewCellDisplay("4165550101", "description", "Notes"), "");
  assert.equal(previewCellDisplay("4165550101", "sourceKey", "SKU"), "4165550101");
  assert.equal(previewCellDisplay("Honey", "item", "Product name"), "Honey");
});

test("a zero-change receipt is a successful save lookup", () => {
  const receipt = parseSaveReceipt({
    changed: 0,
    items: [{ id: honey.id, priceCents: 700, revision: honey.revision }],
  }, true);
  assert.equal(receipt?.changed, 0);
});

test("a failed receipt lookup stays unconfirmed across a retry of the same save", async () => {
  const { body } = priceCheckAttempt(vendor.listingId, requested, null);
  let commits = 0;
  const send: typeof fetch = async (path, init) => {
    if (String(path).endsWith("/commit")) {
      assert.deepEqual(JSON.parse(String(init?.body)), { ...body, proof: "proof" });
      if (++commits === 1) throw new Error("Network unavailable");
      return Response.json({ error: "The menu changed." }, { status: 409 });
    }
    return Response.json({ error: "Not found yet." }, { status: 404 });
  };
  assert.deepEqual(await saveCheckedPrices(body, "proof", false, send, async () => {}), { kind: "unconfirmed" });
  assert.deepEqual(await saveCheckedPrices(body, "proof", true, send, async () => {}), { kind: "unconfirmed" });
  assert.equal(commits, 2);
});
