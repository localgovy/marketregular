import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const USER = "11111111-1111-4111-8111-111111111111";

async function apply(db: PGlite, path: string) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll(
    "notify pgrst, 'reload schema';",
    "",
  );
  await db.exec(sql);
}

async function database(t: TestContext, slugs: string[], pending = false) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create schema if not exists auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.session (uid uuid, role text not null);
    insert into auth.session (uid, role) values ('${USER}', 'authenticated');
    create function auth.uid() returns uuid language sql stable as $$ select uid from auth.session $$;
    create function auth.role() returns text language sql stable as $$ select role from auth.session $$;
    create table auth.users (
      id uuid primary key,
      raw_app_meta_data jsonb not null default '{}'::jsonb
    );
    create table public.profiles (
      id uuid primary key,
      username text,
      favorite_market_slugs text[] not null default '{}',
      onboarded_at timestamptz
    );
    create type public.claim_target as enum ('market', 'vendor');
    create table public.saves (
      user_id uuid not null,
      kind text not null,
      slug text not null
    );
    create table public.posts (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      body text not null
    );
    create table public.portal_applications (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      kind public.claim_target not null,
      requested_target_id uuid,
      organization_name text,
      assigned_target_id uuid,
      status text not null default 'pending',
      created_at timestamptz not null default now()
    );
    create table public.vendors (
      id uuid primary key,
      claimed_by uuid,
      status text not null default 'published'
    );
    create table public.markets (
      id uuid primary key,
      slug text not null,
      status text not null,
      claimed_by uuid
    );
    create view public.published_markets as
      select id, slug, status from public.markets where status = 'published';
    insert into auth.users (id, raw_app_meta_data)
      values ('${USER}', '${pending ? '{"must_set_password": true}' : "{}"}'::jsonb);
    insert into public.profiles (id, username, favorite_market_slugs)
      values ('${USER}', 'regular', array[${slugs.map((slug) => `'${slug}'`).join(",")}]);
    insert into public.markets (id, slug, status) values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'hall-one', 'published'),
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'hall-two', 'published'),
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'hall-three', 'published'),
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'draft-hall', 'draft');
  `);
  await apply(db, "../supabase/migrations/20261211230000_live_password_and_handle.sql");
  await apply(db, "../supabase/migrations/20270102142000_account_write_guards.sql");
  return db;
}

test("stamp_onboarded_at needs three distinct published markets", async (t) => {
  const fake = await database(t, ["no-such-hall", "also-fake", "third-fake"]);
  const fakeStamp = await fake.query<{ stamp_onboarded_at: string | null }>(
    "select public.stamp_onboarded_at() as stamp_onboarded_at",
  );
  assert.equal(fakeStamp.rows[0]?.stamp_onboarded_at, null);

  const dup = await database(t, ["hall-one", "hall-one", "hall-two"]);
  const dupStamp = await dup.query<{ stamp_onboarded_at: string | null }>(
    "select public.stamp_onboarded_at() as stamp_onboarded_at",
  );
  assert.equal(dupStamp.rows[0]?.stamp_onboarded_at, null);

  const draft = await database(t, ["hall-one", "hall-two", "draft-hall"]);
  const draftStamp = await draft.query<{ stamp_onboarded_at: string | null }>(
    "select public.stamp_onboarded_at() as stamp_onboarded_at",
  );
  assert.equal(draftStamp.rows[0]?.stamp_onboarded_at, null);

  const ok = await database(t, ["hall-one", "hall-two", "hall-three"]);
  const stamped = await ok.query<{ stamp_onboarded_at: string | null }>(
    "select public.stamp_onboarded_at() as stamp_onboarded_at",
  );
  assert.ok(stamped.rows[0]?.stamp_onboarded_at);
});

test("stamp_onboarded_at refuses an owed password", async (t) => {
  const db = await database(t, ["hall-one", "hall-two", "hall-three"], true);
  let raised = false;
  try {
    await db.query("select public.stamp_onboarded_at()");
  } catch {
    raised = true;
  }
  const row = await db.query<{ onboarded_at: string | null }>(
    "select onboarded_at from public.profiles where id = $1",
    [USER],
  );
  assert.equal(raised || row.rows[0]?.onboarded_at == null, true);
  assert.equal(row.rows[0]?.onboarded_at, null);
});
