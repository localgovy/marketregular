import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function apply(db: PGlite, path: string) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll(
    "notify pgrst, 'reload schema';",
    "",
  );
  await db.exec(sql);
}

async function mailDatabase(t: TestContext) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create schema if not exists auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.session (role text not null);
    insert into auth.session (role) values ('service_role');
    create function auth.role() returns text language sql stable as $$ select role from auth.session $$;
    create table public.mail_sends (
      id bigint generated always as identity primary key,
      kind text not null,
      key_hash text not null,
      created_at timestamptz not null default now()
    );
  `);
  await apply(db, "../supabase/migrations/20261230050000_checkout_mail_limits.sql");
  await apply(db, "../supabase/migrations/20270101120000_browse_mail_kind.sql");
  await apply(db, "../supabase/migrations/20270101121000_audience_mail_kind.sql");
  await apply(db, "../supabase/migrations/20270102061000_handle_mail_kind.sql");
  return db;
}

async function gateDatabase(t: TestContext) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    create schema extensions;
    create table private.data_api_gate (id boolean, token_hash text);
    create function auth.role() returns text language sql
      as $$ select current_setting('request.jwt.claim.role', true); $$;
    create function public.reject_postgis_data_api()
    returns void
    language plpgsql
    stable
    security definer
    set search_path to 'pg_catalog', 'public', 'private', 'extensions', 'auth'
    as $fn$
    declare
      path text := lower(coalesce(current_setting('request.path', true), ''));
      rpc text;
    begin
      if path = '' then
        return;
      end if;
      path := split_part(path, '?', 1);
      rpc := substring(path from '/rpc/([^/]+)');
      if rpc is not null then
        if auth.role() = 'authenticated'
          and rpc in (
            'is_admin',
            'my_profile',
            'stamp_onboarded_at',
            'product_search_report'
          )
        then
          return;
        end if;
        raise exception 'not allowed' using errcode = '42501';
      end if;
      raise exception 'not allowed' using errcode = '42501';
    end;
    $fn$;
  `);
  await apply(db, "../supabase/migrations/20270102060000_username_is_taken_allowlist.sql");
  return db;
}

async function checkRpc(db: PGlite, role: string, rpc: string) {
  await db.query(
    "select set_config('request.jwt.claim.role', $1, false), set_config('request.path', $2, false)",
    [role, `/rpc/${rpc}`],
  );
  return db.query("select public.reject_postgis_data_api()");
}

test("a signed-in handle check passes the Data API gate and anon stays blocked", async (t) => {
  const db = await gateDatabase(t);
  await checkRpc(db, "authenticated", "username_is_taken");
  await checkRpc(db, "authenticated", "stamp_onboarded_at");
  await assert.rejects(() => checkRpc(db, "anon", "username_is_taken"), { code: "42501" });
  await assert.rejects(() => checkRpc(db, "authenticated", "take_mail_slot"), { code: "42501" });
});

test("handle checks have their own mail kind and catalog stays available", async (t) => {
  const db = await mailDatabase(t);
  const handle = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('handle', array['user'], 90, 240) as ok",
  );
  assert.equal(handle.rows[0]?.ok, true);
  const catalog = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('catalog', array['ip'], 60, 400) as ok",
  );
  assert.equal(catalog.rows[0]?.ok, true);
  for (let i = 0; i < 90; i += 1) {
    const row = await db.query<{ ok: boolean }>(
      "select public.take_mail_slot('handle', array['burst'], 90, 240) as ok",
    );
    assert.equal(row.rows[0]?.ok, true, `hit ${i + 1}`);
  }
  const blocked = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('handle', array['burst'], 90, 240) as ok",
  );
  assert.equal(blocked.rows[0]?.ok, false);
});
