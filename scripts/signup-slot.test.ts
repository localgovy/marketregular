import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { MAIL_LIMITS } from "../src/lib/mail-limit.ts";

test("signup limits stay tight per email and wider per address", () => {
  assert.deepEqual(MAIL_LIMITS.signup, { hour: 3, day: 5 });
  assert.deepEqual(MAIL_LIMITS.signup_ip, { hour: 20, day: 60 });
});

test("consumer and portal signup take a signup slot before creating the account", () => {
  const auth = readFileSync(new URL("../src/app/actions/auth.ts", import.meta.url), "utf8");
  for (const name of ["signUpWithPassword", "signUpForPortal"]) {
    const start = auth.indexOf(`export async function ${name}`);
    assert.ok(start > 0, name);
    const next = auth.indexOf("export async function", start + 1);
    const body = auth.slice(start, next === -1 ? auth.length : next);
    const slotAt = body.indexOf("takeSignupSlot");
    const signUpAt = body.indexOf("auth.signUp");
    assert.ok(slotAt > 0 && signUpAt > slotAt, name);
  }
});

async function apply(db: PGlite, path: string) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll(
    "notify pgrst, 'reload schema';",
    "",
  );
  await db.exec(sql);
}

test("take_mail_slot accepts signup kinds", async (t: TestContext) => {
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
  await db.exec(`
    alter table public.mail_sends drop constraint if exists mail_sends_kind_check;
    alter table public.mail_sends add constraint mail_sends_kind_check
      check (kind = any (array[
        'claim'::text, 'claim_ip'::text, 'visit'::text, 'catalog'::text,
        'signin'::text, 'signin_ip'::text, 'mail_site'::text, 'reset'::text,
        'owner_save'::text, 'invite'::text, 'checkout'::text, 'checkout_ip'::text,
        'offers'::text, 'market_products'::text, 'browse'::text, 'audience'::text,
        'handle'::text
      ]));
  `);
  await apply(db, "../supabase/migrations/20270102141000_signup_mail_kind.sql");
  const handle = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('handle', array['email'], 3, 5) as ok",
  );
  assert.equal(handle.rows[0]?.ok, true);
  const email = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('signup', array['email'], 3, 5) as ok",
  );
  const ip = await db.query<{ ok: boolean }>(
    "select public.take_mail_slot('signup_ip', array['ip'], 20, 60) as ok",
  );
  assert.equal(email.rows[0]?.ok, true);
  assert.equal(ip.rows[0]?.ok, true);
});
