import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { foldLabel } from "../src/lib/imports/normalize.ts";
import { menuRevision } from "../src/lib/imports/server/hashes.ts";
import { importDbPrelude } from "./fixtures/import-db-fixture.ts";

function ownerKey(actorId: string) {
  return createHash("sha256").update(`owner:${actorId}`).digest("hex");
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ACTOR = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const VENDOR = "33333333-3333-4333-8333-333333333333";
const ITEM = "44444444-4444-4444-8444-444444444444";
const SIBLING = "55555555-5555-4555-8555-555555555555";

function migration(name: string) {
  return readFileSync(join(root, "supabase/migrations", name), "utf8");
}

async function database(includeFollowups = true) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create extension if not exists pgcrypto;
    create schema if not exists extensions;
    create or replace function extensions.digest(data bytea, algorithm text)
    returns bytea language sql immutable as $$ select public.digest(data, algorithm); $$;
  `);
  await db.exec(importDbPrelude);
  await db.exec(migration("20261217160000_guard_owned_menu_edits.sql"));
  await db.exec(migration("20261217161000_owner_import_prices.sql"));
  await db.exec(migration("20261217180000_owner_import_guards.sql"));
  await db.exec(migration("20261217190000_owner_import_receipt_privacy.sql"));
  if (includeFollowups) {
    await db.exec(migration("20261221234424_restore_legacy_owned_menu_saves.sql"));
    await db.exec(migration("20261221234456_enforce_owner_import_price_budgets.sql"));
    await db.exec(migration("20270102120000_owner_import_receipt_guards.sql"));
  }
  await db.query(
    "insert into auth.users (id, email_confirmed_at, raw_app_meta_data) values ($1, now(), '{}'::jsonb), ($2, now(), '{}'::jsonb)",
    [ACTOR, OTHER],
  );
  await db.query("insert into public.vendors (id, slug, name, claimed_by) values ($1, 'cedar', 'Cedar', $2)", [
    VENDOR,
    ACTOR,
  ]);
  await db.query(
    "insert into public.vendor_menus (id, vendor_id, name, price_cents) values ($1, $3, 'Honey 250 g', 700), ($2, $3, 'Honey 500 g', 1100)",
    [ITEM, SIBLING, VENDOR],
  );
  return db;
}

async function setRole(db: PGlite, role: string, uid: string | null) {
  await db.query("update auth.session set role = $1, uid = $2", [role, uid]);
}

function itemPayload(id: string, name: string, priceCents: number | null, next: number) {
  const revision = menuRevision({
    id,
    name,
    priceCents,
    forSale: false,
    containsAlcohol: false,
    productCategory: null,
  });
  return { id, revision, priceCents: next };
}

async function commit(db: PGlite, items: unknown[], key = "request-key-00000001") {
  const digest = createHash("sha256").update(JSON.stringify(items)).digest("hex");
  return db.query(
    "select public.commit_vendor_import_prices($1, $2, $3, $4, $5, $6::jsonb) as result",
    [ACTOR, VENDOR, key, digest, ownerKey(ACTOR), JSON.stringify(items)],
  );
}

async function expectRaise(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const raised = error as { code?: string; message?: string };
    return { code: raised.code ?? "", message: raised.message ?? String(error) };
  }
  assert.fail("expected the database to reject that call");
}

test("the compatibility migration restores old menu edits without accepting stale revisions or other owners", async () => {
  const db = await database(false);
  const legacySave = `select public.save_owned_menu_item(
    p_vendor_id => $1, p_item_id => $2, p_name => 'Honey 250 g',
    p_description => null, p_price_cents => 750, p_season => null, p_dietary => '{}'::text[]
  ) as id`;
  const guardedSave = `select public.save_owned_menu_item(
    p_vendor_id => $1, p_item_id => $2, p_name => 'Honey 250 g',
    p_description => null, p_price_cents => 780, p_season => null, p_dietary => '{}'::text[],
    p_expected_revision => $3
  ) as id`;
  await setRole(db, "authenticated", ACTOR);
  assert.match((await expectRaise(() => db.query(legacySave, [VENDOR, ITEM]))).message, /This item changed/);

  const compat = migration("20261221234424_restore_legacy_owned_menu_saves.sql");
  await db.exec(compat);
  await db.exec(compat);
  const stale = itemPayload(ITEM, "Honey 250 g", 700, 750).revision;
  assert.equal((await db.query<{ id: string }>(legacySave, [VENDOR, ITEM])).rows[0]?.id, ITEM);
  assert.match((await expectRaise(() => db.query(guardedSave, [VENDOR, ITEM, stale]))).message, /This item changed/);
  const current = itemPayload(ITEM, "Honey 250 g", 750, 780).revision;
  assert.equal((await db.query<{ id: string }>(guardedSave, [VENDOR, ITEM, current])).rows[0]?.id, ITEM);
  assert.ok((await db.query<{ id: string }>(legacySave, [VENDOR, null])).rows[0]?.id);

  await setRole(db, "authenticated", OTHER);
  assert.equal((await expectRaise(() => db.query(legacySave, [VENDOR, ITEM]))).code, "42501");
  const sig = "public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean,text)";
  const acl = await db.query("select has_function_privilege('authenticated', $1, 'execute') as owner_role, has_function_privilege('anon', $1, 'execute') as anon", [sig]);
  assert.deepEqual(acl.rows[0], { owner_role: true, anon: false });

  await setRole(db, "authenticated", ACTOR);
  const cutover = readFileSync(join(root, "scripts/require-owner-menu-revision.sql"), "utf8");
  await db.exec(cutover);
  await db.exec(cutover);
  assert.match((await expectRaise(() => db.query(legacySave, [VENDOR, ITEM]))).message, /This item changed/);
  const loaded = itemPayload(ITEM, "Honey 250 g", 780, 780).revision;
  assert.equal((await db.query<{ id: string }>(guardedSave, [VENDOR, ITEM, loaded])).rows[0]?.id, ITEM);
  await db.close();
});

test("a service-role price change is one charge and a stale manual save conflicts", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const before = await db.query<{ n: number }>("select n from public.census_calls");
  const payload = [itemPayload(ITEM, "Honey 250 g", 700, 750)];
  const saved = await commit(db, payload);
  const result = saved.rows[0]?.result as {
    changed: number;
    items: { id: string; priceCents: number; revision: string }[];
  };
  assert.equal(result.changed, 1);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.id, ITEM);
  assert.equal(result.items[0]?.priceCents, 750);
  assert.equal(
    result.items[0]?.revision,
    menuRevision({
      id: ITEM,
      name: "Honey 250 g",
      priceCents: 750,
      forSale: false,
      containsAlcohol: false,
      productCategory: null,
    }),
  );
  const price = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(price.rows[0]?.price_cents, 750);
  const receipt = await db.query<{ item_ids: string[]; changed_count: number }>(
    "select item_ids, changed_count from public.import_receipts",
  );
  assert.deepEqual(receipt.rows[0]?.item_ids, [ITEM]);
  assert.equal(receipt.rows[0]?.changed_count, 1);
  const pricesStored = await db.query<{ n: number }>(
    `select count(*)::int as n from information_schema.columns
     where table_schema = 'public' and table_name = 'import_receipts'
       and column_name in ('old_price_cents', 'new_price_cents')`,
  );
  assert.equal(pricesStored.rows[0]?.n, 0);
  const charges = await db.query<{ n: number }>("select count(*)::int as n from public.mail_sends where kind = 'owner_save'");
  assert.equal(charges.rows[0]?.n, 1);
  const after = await db.query<{ n: number }>("select n from public.census_calls");
  assert.equal(after.rows[0]?.n, (before.rows[0]?.n ?? 0) + 1);

  await setRole(db, "authenticated", ACTOR);
  const stale = await expectRaise(() =>
    db.query("select public.save_owned_menu_item($1, $2, 'Honey 250 g', null, 700, null, '{}', false, false, false, false, null, null, null, false, $3)", [
      VENDOR,
      ITEM,
      itemPayload(ITEM, "Honey 250 g", 700, 750).revision,
    ]),
  );
  assert.match(stale.message, /This item changed/);
  const kept = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(kept.rows[0]?.price_cents, 750);
});

test("an unchanged price does not write, and a second key with the same price still does not", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const before = await db.query<{ n: number }>("select n from public.census_calls");
  const payload = [itemPayload(ITEM, "Honey 250 g", 700, 700)];
  const saved = await commit(db, payload, "request-key-00000002");
  assert.equal((saved.rows[0]?.result as { changed: number }).changed, 0);
  const charges = await db.query<{ n: number }>("select count(*)::int as n from public.mail_sends");
  const receipts = await db.query<{ n: number }>("select count(*)::int as n from public.import_receipts");
  const after = await db.query<{ n: number }>("select n from public.census_calls");
  assert.equal(charges.rows[0]?.n, 0);
  assert.equal(receipts.rows[0]?.n, 1);
  const receipt = await db.query<{ changed_count: number }>(
    "select changed_count from public.import_receipts where idempotency_key = 'request-key-00000002'",
  );
  assert.equal(receipt.rows[0]?.changed_count, 0);
  const lookup = await db.query<{ receipt: { found: boolean; changed: number } }>(
    "select public.owner_import_receipt($1, $2, $3) as receipt",
    [ACTOR, VENDOR, "request-key-00000002"],
  );
  assert.equal(lookup.rows[0]?.receipt.found, true);
  assert.equal(lookup.rows[0]?.receipt.changed, 0);
  assert.equal(after.rows[0]?.n, before.rows[0]?.n);
});

test("a draft vendor cannot commit or open a receipt, and an expired receipt does not replay", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  await db.query("update public.vendors set status = 'draft' where id = $1", [VENDOR]);
  const draft = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-draft00001"));
  assert.equal(draft.code, "42501");
  const draftReceipt = await expectRaise(() =>
    db.query("select public.owner_import_receipt($1, $2, $3)", [ACTOR, VENDOR, "request-key-draft00001"]),
  );
  assert.equal(draftReceipt.code, "42501");
  await db.query("update public.vendors set status = 'published' where id = $1", [VENDOR]);

  const digest = "f".repeat(64);
  await db.query(
    `insert into public.import_receipts (
      actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, expires_at
    ) values ($1, $2, 'request-key-expired02', $3, $4, 1, now() - interval '1 day')`,
    [ACTOR, VENDOR, digest, [ITEM]],
  );
  const replay = await commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-expired02");
  assert.equal((replay.rows[0]?.result as { replay: boolean; changed: number }).replay, false);
  assert.equal((replay.rows[0]?.result as { changed: number }).changed, 1);

  let probes = 0;
  for (let i = 0; i < 30; i += 1) {
    const slot = await db.query<{ take_import_probe: boolean }>("select public.take_import_probe($1)", [OTHER]);
    if (slot.rows[0]?.take_import_probe) probes += 1;
  }
  assert.equal(probes, 30);
  const blocked = await db.query<{ take_import_probe: boolean }>("select public.take_import_probe($1)", [OTHER]);
  assert.equal(blocked.rows[0]?.take_import_probe, false);
});

test("protected, transferred, forced-password, and direct calls are rejected", async () => {
  const db = await database();
  await setRole(db, "authenticated", ACTOR);
  const denied = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)]));
  assert.equal(denied.code, "42501");

  await setRole(db, "service_role", null);
  await db.query("update public.vendor_menus set for_sale = true, offer_pickup = true, price_cents = 700 where id = $1", [ITEM]);
  const sale = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-00000003"));
  assert.match(sale.message, /Reload this menu/);
  const price = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(price.rows[0]?.price_cents, 700);

  await db.query("update public.vendor_menus set for_sale = false where id = $1", [ITEM]);
  await db.query("update public.vendors set claimed_by = $2 where id = $1", [VENDOR, OTHER]);
  const transferred = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-00000004"));
  assert.equal(transferred.code, "42501");
  await db.query("update public.vendors set claimed_by = $2 where id = $1", [VENDOR, ACTOR]);

  await db.query("update auth.users set raw_app_meta_data = '{\"must_set_password\":true}'::jsonb where id = $1", [ACTOR]);
  const password = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-00000005"));
  assert.equal(password.code, "42501");
});

test("a replay does not charge twice and a changed payload conflicts", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const payload = [itemPayload(ITEM, "Honey 250 g", 700, 780)];
  await commit(db, payload, "request-key-00000006");
  const again = await commit(db, payload, "request-key-00000006");
  assert.equal((again.rows[0]?.result as { replay: boolean }).replay, true);
  const charges = await db.query<{ n: number }>("select count(*)::int as n from public.mail_sends");
  assert.equal(charges.rows[0]?.n, 1);
  const conflict = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 780, 790)], "request-key-00000006"));
  assert.match(conflict.message, /already used/);
});

test("extreme, alcohol, cross-account, and expired receipts stay put", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const extreme = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 70_000)], "request-key-00000008"));
  assert.match(extreme.message, /Confirm this price change/);
  const kept = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(kept.rows[0]?.price_cents, 700);
  const confirmed = itemPayload(ITEM, "Honey 250 g", 700, 70_000);
  await db.query(
    "select public.commit_vendor_import_prices($1, $2, $3, $4, $5, $6::jsonb)",
    [ACTOR, VENDOR, "request-key-00000009", "a".repeat(64), ownerKey(ACTOR), JSON.stringify([{ ...confirmed, confirmExtreme: true }])],
  );
  const raised = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(raised.rows[0]?.price_cents, 70_000);

  await db.query("update public.vendor_menus set price_cents = 700, product_category = 'Alcohol' where id = $1", [ITEM]);
  const alcohol = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-00000010"));
  assert.match(alcohol.message, /Reload this menu/);
  await db.query("update public.vendor_menus set product_category = null where id = $1", [ITEM]);

  const otherVendor = "66666666-6666-4666-8666-666666666666";
  const otherItem = "77777777-7777-4777-8777-777777777777";
  await db.query("insert into public.vendors (id, slug, name, claimed_by) values ($1, 'other', 'Other', $2)", [otherVendor, OTHER]);
  await db.query(
    "insert into public.vendor_menus (id, vendor_id, name, price_cents) values ($1, $2, 'Other honey', 500)",
    [otherItem, otherVendor],
  );
  const crossed = await expectRaise(() => commit(db, [itemPayload(otherItem, "Other honey", 500, 600)], "request-key-00000011"));
  assert.match(crossed.message, /Reload this menu/);
  const otherPrice = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [otherItem]);
  assert.equal(otherPrice.rows[0]?.price_cents, 500);

  const wrongKey = await expectRaise(() =>
    db.query("select public.commit_vendor_import_prices($1, $2, $3, $4, $5, $6::jsonb)", [
      ACTOR,
      VENDOR,
      "request-key-00000012",
      "b".repeat(64),
      "c".repeat(64),
      JSON.stringify([itemPayload(ITEM, "Honey 250 g", 700, 760)]),
    ]),
  );
  assert.match(wrongKey.message, /Wait a bit/);

  await db.query(
    `insert into public.import_receipts (
      actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, expires_at
    ) values
      ($1, $2, 'request-key-expired01', $3, $4, 1, now() - interval '1 day'),
      ($1, $2, 'request-key-fresh0001', $3, $4, 1, now() + interval '1 day')`,
    [ACTOR, VENDOR, "d".repeat(64), [ITEM]],
  );
  const purged = await db.query<{ purge_import_receipts: number }>("select public.purge_import_receipts()");
  assert.equal(purged.rows[0]?.purge_import_receipts > 0, true);
  const left = await db.query<{ idempotency_key: string }>(
    "select idempotency_key from public.import_receipts where idempotency_key in ('request-key-expired01', 'request-key-fresh0001')",
  );
  assert.deepEqual(left.rows.map((row) => row.idempotency_key), ["request-key-fresh0001"]);

  let allowed = 0;
  for (let i = 0; i < 30; i += 1) {
    const slot = await db.query<{ take_import_request: boolean }>("select public.take_import_request($1)", [ACTOR]);
    if (slot.rows[0]?.take_import_request) allowed += 1;
  }
  assert.equal(allowed, 30);
  const blocked = await db.query<{ take_import_request: boolean }>("select public.take_import_request($1)", [ACTOR]);
  assert.equal(blocked.rows[0]?.take_import_request, false);

  const commitAcl = await db.query<{ allowed: boolean }>(
    "select has_function_privilege('authenticated', 'public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)', 'execute') as allowed",
  );
  const purgeAcl = await db.query<{ allowed: boolean }>(
    "select has_function_privilege('authenticated', 'public.purge_import_receipts()', 'execute') as allowed",
  );
  const deleteAcl = await db.query<{ allowed: boolean }>(
    "select has_table_privilege('service_role', 'public.import_receipts', 'delete') as allowed",
  );
  assert.equal(commitAcl.rows[0]?.allowed, false);
  assert.equal(purgeAcl.rows[0]?.allowed, false);
  assert.equal(deleteAcl.rows[0]?.allowed, false);
});

test("eighty-one prices are rejected before a write", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const items = Array.from({ length: 81 }, () => itemPayload(ITEM, "Honey 250 g", 700, 750));
  const rejected = await expectRaise(() => commit(db, items, "request-key-00000007"));
  assert.match(rejected.message, /80/);
  const receipts = await db.query<{ n: number }>("select count(*)::int as n from public.import_receipts");
  assert.equal(receipts.rows[0]?.n, 0);
});

test("sale, alcohol, rename, delete, and a mixed batch leave every price unchanged", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  await db.query("update public.vendor_menus set for_sale = true where id = $1", [ITEM]);
  const selling = menuRevision({
    id: ITEM,
    name: "Honey 250 g",
    priceCents: 700,
    forSale: true,
    containsAlcohol: false,
    productCategory: null,
  });
  const liveSale = await db.query<{ revision: string }>(
    "select import_private.menu_revision(id, name, price_cents, for_sale, contains_alcohol, product_category) as revision from public.vendor_menus where id = $1",
    [ITEM],
  );
  assert.equal(liveSale.rows[0]?.revision, selling);
  const sale = await expectRaise(() =>
    commit(db, [{ id: ITEM, revision: selling, priceCents: 760 }], "request-key-sale000001"),
  );
  assert.match(sale.message, /Reload this menu/);
  await db.query("update public.vendor_menus set for_sale = false, contains_alcohol = true where id = $1", [ITEM]);
  const alcoholRevision = menuRevision({
    id: ITEM,
    name: "Honey 250 g",
    priceCents: 700,
    forSale: false,
    containsAlcohol: true,
    productCategory: null,
  });
  const alcohol = await expectRaise(() =>
    commit(db, [{ id: ITEM, revision: alcoholRevision, priceCents: 760 }], "request-key-alcohol0001"),
  );
  assert.match(alcohol.message, /Reload this menu/);
  await db.query("update public.vendor_menus set contains_alcohol = false, name = 'Honey jar' where id = $1", [ITEM]);
  const renamed = await expectRaise(() =>
    commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-rename00001"),
  );
  assert.match(renamed.message, /Reload this menu/);
  await db.query("update public.vendor_menus set name = 'Honey 250 g' where id = $1", [ITEM]);
  const mixed = await expectRaise(() =>
    commit(
      db,
      [itemPayload(ITEM, "Honey 250 g", 700, 750), { id: SIBLING, revision: "a".repeat(32), priceCents: 1200 }],
      "request-key-mixed000001",
    ),
  );
  assert.match(mixed.message, /Reload this menu/);
  const prices = await db.query<{ id: string; price_cents: number }>(
    "select id, price_cents from public.vendor_menus where vendor_id = $1 order by id",
    [VENDOR],
  );
  assert.deepEqual(
    prices.rows.map((row) => row.price_cents),
    [700, 1100],
  );
  await db.query("delete from public.vendor_menus where id = $1", [ITEM]);
  const removed = await expectRaise(() =>
    commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-delete00001"),
  );
  assert.match(removed.message, /Reload this menu/);
  const sibling = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [SIBLING]);
  assert.equal(sibling.rows[0]?.price_cents, 1100);
});

test("missing, banned, and deleted accounts cannot write", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const missing = "99999999-9999-4999-8999-999999999999";
  const absent = await expectRaise(() =>
    db.query("select public.commit_vendor_import_prices($1, $2, $3, $4, $5, $6::jsonb)", [
      missing,
      VENDOR,
      "request-key-missing0001",
      "a".repeat(64),
      ownerKey(missing),
      JSON.stringify([itemPayload(ITEM, "Honey 250 g", 700, 760)]),
    ]),
  );
  assert.equal(absent.code, "42501");
  await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [ACTOR]);
  const banned = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-banned00001"));
  assert.equal(banned.code, "42501");
  await db.query("update auth.users set banned_until = null, deleted_at = now() where id = $1", [ACTOR]);
  const deleted = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-deleted0001"));
  assert.equal(deleted.code, "42501");
  const price = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(price.rows[0]?.price_cents, 700);
});

test("manual saves and receipt caps share the actor, and folds match", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const folded = await db.query<{ label: string }>("select import_private.fold_label($1) as label", ["naïve"]);
  assert.equal(folded.rows[0]?.label, foldLabel("naïve"));
  const key = ownerKey(ACTOR);
  await db.query(
    `insert into public.mail_sends (kind, key_hash)
     select 'owner_save', $1 from generate_series(1, 30)`,
    [key],
  );
  const limited = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-quota000001"));
  assert.match(limited.message, /Wait a bit/);
  await db.query("delete from public.mail_sends where kind = 'owner_save'");
  const otherVendor = "66666666-6666-4666-8666-666666666666";
  const otherItem = "77777777-7777-4777-8777-777777777771";
  await db.query("insert into public.vendors (id, slug, name, claimed_by) values ($1, 'second', 'Second', $2)", [otherVendor, ACTOR]);
  await db.query(
    "insert into public.vendor_menus (id, vendor_id, name, price_cents) values ($1, $2, 'Other honey', 500)",
    [otherItem, otherVendor],
  );
  await db.query(
    `insert into public.import_receipts (actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, expires_at)
     select $1, $2, 'receipt-cap-' || lpad(n::text, 6, '0'), $3, '{}', case when n = 7 then 19 else 80 end,
       now() + interval '14 days'
     from generate_series(1, 7) as n`,
    [ACTOR, VENDOR, "e".repeat(64)],
  );
  const over = await expectRaise(() =>
    commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760), itemPayload(SIBLING, "Honey 500 g", 1100, 1150)], "request-key-overshoot1"),
  );
  assert.match(over.message, /Wait a bit/);
  const atLimit = await commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], "request-key-exactlimit1");
  assert.equal((atLimit.rows[0]?.result as { changed: number }).changed, 1);
  const capped = await expectRaise(() =>
    db.query("select public.commit_vendor_import_prices($1, $2, $3, $4, $5, $6::jsonb)", [
      ACTOR,
      otherVendor,
      "request-key-cap0000001",
      "f".repeat(64),
      key,
      JSON.stringify([itemPayload(otherItem, "Other honey", 500, 600)]),
    ]),
  );
  assert.match(capped.message, /Wait a bit/);
  const otherPrice = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [otherItem]);
  assert.equal(otherPrice.rows[0]?.price_cents, 500);
  await db.query("delete from public.import_receipts");
  await db.query(
    `insert into public.import_receipts (actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, created_at, expires_at)
     select $1, $2, 'receipt-day-' || lpad(n::text, 6, '0'), $3, '{}', 80, now() - interval '2 hours', now() + interval '1 day'
     from generate_series(1, 25) as n`,
    [ACTOR, VENDOR, "e".repeat(64)],
  );
  const day = await expectRaise(() => commit(db, [itemPayload(ITEM, "Honey 250 g", 760, 800)], "request-key-day0000001"));
  assert.match(day.message, /Wait a bit/);
  const price = await db.query<{ price_cents: number }>("select price_cents from public.vendor_menus where id = $1", [ITEM]);
  assert.equal(price.rows[0]?.price_cents, 760);
});

test("a receipt still confirms the original count after the item is removed", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const key = "receipt-deleted-items1";
  await commit(db, [itemPayload(ITEM, "Honey 250 g", 700, 760)], key);
  await db.query("delete from public.vendor_menus where id = $1", [ITEM]);
  const result = await db.query("select public.owner_import_receipt($1, $2, $3) as receipt", [ACTOR, VENDOR, key]);
  assert.deepEqual(result.rows[0]?.receipt, { found: true, changed: 1, items: [] });
  await db.close();
});

test("fifty-seven prices take one owner save", async () => {
  const db = await database();
  await setRole(db, "service_role", null);
  const ids: string[] = [];
  for (let index = 0; index < 57; index += 1) {
    const id = `88888888-8888-4888-8888-${(index + 1).toString(16).padStart(12, "0")}`;
    ids.push(id);
    await db.query(
      "insert into public.vendor_menus (id, vendor_id, name, price_cents) values ($1, $2, $3, 700)",
      [id, VENDOR, `Jar ${index + 1}`],
    );
  }
  const items = ids.map((id, index) => itemPayload(id, `Jar ${index + 1}`, 700, 801));
  const saved = await commit(db, items, "request-key-fiftyseven1");
  assert.equal((saved.rows[0]?.result as { changed: number }).changed, 57);
  const charges = await db.query<{ n: number }>("select count(*)::int as n from public.mail_sends where kind = 'owner_save'");
  assert.equal(charges.rows[0]?.n, 1);
  const prices = await db.query<{ n: number }>(
    "select count(*)::int as n from public.vendor_menus where vendor_id = $1 and price_cents = 801",
    [VENDOR],
  );
  assert.equal(prices.rows[0]?.n, 57);
});
