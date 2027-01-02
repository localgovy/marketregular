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

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create schema if not exists auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create type public.claim_target as enum ('market', 'vendor');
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
      role text not null default 'user',
      display_name text,
      username text,
      favorite_market_slugs text[] not null default '{}',
      onboarded_at timestamptz
    );
    create table public.saves (
      user_id uuid not null,
      kind text not null,
      slug text not null,
      primary key (user_id, kind, slug)
    );
    create table public.posts (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      market_id uuid,
      body text not null
    );
    create table public.portal_applications (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      kind text not null,
      requested_target_id uuid,
      organization_name text,
      assigned_target_id uuid,
      status text not null default 'pending',
      created_at timestamptz not null default now()
    );
    create table public.markets (
      id uuid primary key,
      slug text not null,
      status text not null default 'published'
    );
    create view public.published_markets as
      select id, slug, status from public.markets where status = 'published';
    create table public.vendors (
      id uuid primary key,
      slug text not null,
      status text not null default 'published',
      claimed_by uuid
    );
    insert into auth.users (id, raw_app_meta_data)
      values ('${USER}', '{"must_set_password": true}'::jsonb);
    insert into public.profiles (id, username, favorite_market_slugs)
      values ('${USER}', 'regular', array['hall-one','hall-two','hall-three']);
    insert into public.markets (id, slug) values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'hall-one'),
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'hall-two'),
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'hall-three');
    alter table public.saves enable row level security;
    alter table public.posts enable row level security;
    alter table public.profiles enable row level security;
    create policy "users insert own saves" on public.saves for insert to authenticated
      with check (user_id = auth.uid());
    create policy "users delete own saves" on public.saves for delete to authenticated
      using (user_id = auth.uid());
    create policy "auth insert posts" on public.posts for insert to authenticated
      with check (user_id = auth.uid());
    create policy "users delete own posts" on public.posts for delete to authenticated
      using (user_id = auth.uid());
    create policy "users update own profile" on public.profiles for update to authenticated
      using (id = auth.uid()) with check (id = auth.uid());
    grant usage on schema public to authenticated;
    grant select, insert, delete on public.saves to authenticated;
    grant select, insert, delete on public.posts to authenticated;
    grant select, update on public.profiles to authenticated;
  `);
  await apply(db, "../supabase/migrations/20261211230000_live_password_and_handle.sql");
  await apply(db, "../supabase/migrations/20270102142000_account_write_guards.sql");
  await db.exec("set role authenticated");
  return db;
}

async function expectRaise(run: () => Promise<unknown>) {
  try {
    await run();
    return false;
  } catch {
    return true;
  }
}

test("an owed password cannot write saves, posts, profile, applications, or onboarding", async (t) => {
  const db = await database(t);
  assert.equal(
    await expectRaise(() =>
      db.query("insert into public.saves (user_id, kind, slug) values ($1, 'market', 'hall-one')", [USER]),
    ),
    true,
  );
  assert.equal(
    await expectRaise(() =>
      db.query("insert into public.posts (user_id, body) values ($1, 'hello stall')", [USER]),
    ),
    true,
  );
  assert.equal(
    await expectRaise(() => db.query("update public.profiles set display_name = 'Nope' where id = $1", [USER])),
    true,
  );
  assert.equal(
    await expectRaise(() =>
      db.query("select public.insert_portal_application('vendor', null, 'Org', false)"),
    ),
    true,
  );
  assert.equal(await expectRaise(() => db.query("select public.stamp_onboarded_at()")), true);
});
