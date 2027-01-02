import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const USER = "11111111-1111-4111-8111-111111111111";
const PURCHASE = "22222222-2222-4222-8222-222222222222";
const INVITE = "33333333-3333-4333-8333-333333333333";
const MARKET = "44444444-4444-4444-8444-444444444444";

test("account delete photo purge runs after the auth user is removed", () => {
  const auth = readFileSync(new URL("../src/app/actions/auth.ts", import.meta.url), "utf8");
  const start = auth.indexOf("export async function deleteAccount");
  assert.ok(start > 0);
  const body = auth.slice(start);
  const deleteAt = body.indexOf("admin.auth.admin.deleteUser");
  const purgeAt = body.indexOf("purgePostPhotos");
  assert.ok(deleteAt > 0 && purgeAt > deleteAt);
});

test("deleting a profile clears purchase and invite owner rows", async () => {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles (id uuid primary key);
    create table public.markets (id uuid primary key);
    create table public.purchases (
      id uuid primary key,
      buyer_id uuid references public.profiles (id) on delete restrict,
      guest_email text,
      constraint purchases_buyer_or_guest check (
        buyer_id is not null
        or (guest_email is not null and char_length(btrim(guest_email)) between 3 and 254)
      )
    );
    create table public.market_vendor_invites (
      id uuid primary key,
      market_id uuid not null references public.markets (id),
      sent_by uuid not null references public.profiles (id)
    );
    insert into public.profiles (id) values ('${USER}');
    insert into public.markets (id) values ('${MARKET}');
    insert into public.purchases (id, buyer_id) values ('${PURCHASE}', '${USER}');
    insert into public.market_vendor_invites (id, market_id, sent_by)
      values ('${INVITE}', '${MARKET}', '${USER}');
  `);
  const migration = readFileSync(
    new URL("../supabase/migrations/20270102140000_account_delete_fks.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  await db.query("delete from public.profiles where id = $1", [USER]);
  const purchase = await db.query<{ buyer_id: string | null }>(
    "select buyer_id::text as buyer_id from public.purchases where id = $1",
    [PURCHASE],
  );
  const invite = await db.query<{ sent_by: string | null }>(
    "select sent_by::text as sent_by from public.market_vendor_invites where id = $1",
    [INVITE],
  );
  assert.equal(purchase.rows[0]?.buyer_id, null);
  assert.equal(invite.rows[0]?.sent_by, null);
  await db.close();
});
