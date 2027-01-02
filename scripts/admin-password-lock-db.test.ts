import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create schema if not exists auth;
    create role anon;
    create role authenticated;
    create table auth.session (uid uuid);
    insert into auth.session (uid) values ('${ADMIN}');
    create function auth.uid() returns uuid language sql stable as $$ select uid from auth.session $$;
    create table auth.users (
      id uuid primary key,
      raw_app_meta_data jsonb not null default '{}'::jsonb
    );
    create table public.profiles (
      id uuid primary key,
      role text not null
    );
    insert into auth.users (id, raw_app_meta_data) values
      ('${ADMIN}', '{"must_set_password": true}'::jsonb),
      ('${USER}', '{}'::jsonb);
    insert into public.profiles (id, role) values
      ('${ADMIN}', 'admin'),
      ('${USER}', 'user');
  `);
  const pending = await readFile(new URL("../supabase/migrations/20261211230000_live_password_and_handle.sql", import.meta.url), "utf8");
  await db.exec(pending.slice(0, pending.indexOf("create or replace function public.username_is_taken")));
  const lock = await readFile(new URL("../supabase/migrations/20270101122000_admin_password_lock.sql", import.meta.url), "utf8");
  await db.exec(lock.replaceAll("notify pgrst, 'reload schema';", ""));
  return db;
}

test("is_admin is false while a one-time password is still owed", async (t) => {
  const db = await database(t);
  const owed = await db.query<{ is_admin: boolean }>("select public.is_admin() as is_admin");
  assert.equal(owed.rows[0]?.is_admin, false);

  await db.exec(`update auth.users set raw_app_meta_data = '{}'::jsonb where id = '${ADMIN}'`);
  const ready = await db.query<{ is_admin: boolean }>("select public.is_admin() as is_admin");
  assert.equal(ready.rows[0]?.is_admin, true);

  await db.exec(`update auth.session set uid = '${USER}'`);
  const shopper = await db.query<{ is_admin: boolean }>("select public.is_admin() as is_admin");
  assert.equal(shopper.rows[0]?.is_admin, false);
});
