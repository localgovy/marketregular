import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(async () => {
    await db.close();
  });
  await db.exec(`
    create schema if not exists private;
    create table public.listing_slug_aliases (
      kind text not null,
      from_slug text not null,
      to_slug text not null,
      primary key (kind, from_slug)
    );
    create table public.saves (
      user_id uuid,
      kind text,
      slug text,
      detail jsonb,
      created_at timestamptz default now()
    );
    create table public.vendors (
      id uuid primary key,
      slug text not null,
      status text not null
    );
    create table public.markets (
      id uuid primary key,
      slug text not null,
      status text not null
    );
    create function private.product_save_slug(text, jsonb) returns text language sql as $$ select $1 $$;
    create function private.listing_save_slug(text, text, text) returns text language sql as $$ select $3 $$;
    create function private.replace_save_slug(uuid, text, text, text, jsonb, timestamptz) returns void language sql as $$ select $$;
  `);
  const sql = await readFile(new URL("../supabase/migrations/20270101123000_published_slug_aliases.sql", import.meta.url), "utf8");
  await db.exec(sql.replaceAll("notify pgrst, 'reload schema';", ""));
  await db.exec(`
    create trigger vendors_record_slug_alias
    after update of slug on public.vendors
    for each row
    when (old.slug is distinct from new.slug)
    execute function private.record_listing_slug_alias('vendor');
    create trigger markets_record_slug_alias
    after update of slug on public.markets
    for each row
    when (old.slug is distinct from new.slug)
    execute function private.record_listing_slug_alias('market');
  `);
  return db;
}

test("a draft rename writes no public alias, and a published rename still does", async (t) => {
  const db = await database(t);
  await db.exec(`
    insert into public.vendors (id, slug, status) values
      ('44444444-4444-4444-8444-444444444444', 'draft-stall', 'draft'),
      ('55555555-5555-4555-8555-555555555555', 'live-stall', 'published');
    update public.vendors set slug = 'draft-stall-renamed' where slug = 'draft-stall';
    update public.vendors set slug = 'live-stall-renamed' where slug = 'live-stall';
  `);
  const aliases = await db.query<{ from_slug: string; to_slug: string }>(
    "select from_slug, to_slug from public.listing_slug_aliases order by from_slug",
  );
  assert.deepEqual(aliases.rows, [{ from_slug: "live-stall", to_slug: "live-stall-renamed" }]);
});
