import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function apply(db: PGlite, path: string) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll("notify pgrst, 'reload schema';", "");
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
  return db;
}

test("browse allows a typing burst and then refuses the next hit in that minute", async (t) => {
  const db = await database(t);
  for (let i = 0; i < 120; i += 1) {
    const row = await db.query<{ ok: boolean }>(
      "select public.take_burst_slot('browse', array['ip'], 120, 2000, 10000) as ok",
    );
    assert.equal(row.rows[0]?.ok, true, `hit ${i + 1}`);
  }
  const blocked = await db.query<{ ok: boolean }>(
    "select public.take_burst_slot('browse', array['ip'], 120, 2000, 10000) as ok",
  );
  assert.equal(blocked.rows[0]?.ok, false);
});

test("audience is a known mail kind and catalog stays available", async (t) => {
  const db = await database(t);
  const audience = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('audience', array['ip'], 240, 1500) as ok",
  );
  assert.equal(audience.rows[0]?.ok, true);
  const catalog = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('catalog', array['ip'], 60, 400) as ok",
  );
  assert.equal(catalog.rows[0]?.ok, true);
  const unknown = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('browse', array['ip'], 120, 2000) as ok",
  );
  assert.equal(unknown.rows[0]?.ok, true);
});
