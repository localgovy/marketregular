import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261230030000_market_date_overrides.sql";

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.markets (id uuid primary key);
  `);
  const sql = (await readFile(new URL(`../${MIGRATION}`, import.meta.url), "utf8")).replaceAll("notify pgrst, 'reload schema';", "");
  await db.exec(sql);
  await db.exec(sql);
  return db;
}

test("a market can close or change hours on one date, and browser roles cannot read overrides", async (t) => {
  const db = await database(t);
  const market = randomUUID();
  await db.query("insert into public.markets (id) values ($1)", [market]);
  await db.query(
    "insert into public.market_date_overrides (market_id, on_date, closed, note) values ($1, '2027-01-01', true, 'New Year')",
    [market],
  );
  await db.query(
    "insert into public.market_date_overrides (market_id, on_date, closed, opens_at, closes_at, note) values ($1, '2026-12-31', false, '08:00', '16:00', 'New Year Eve')",
    [market],
  );
  await assert.rejects(
    db.query(
      "insert into public.market_date_overrides (market_id, on_date, closed) values ($1, '2027-01-01', true)",
      [market],
    ),
  );
  await assert.rejects(
    db.query(
      "insert into public.market_date_overrides (market_id, on_date, closed, opens_at, closes_at) values ($1, '2027-01-02', false, '16:00', '08:00')",
      [market],
    ),
  );
  await db.exec("set role anon");
  await assert.rejects(db.query("select on_date from public.market_date_overrides"), /permission denied|row-level security/i);
  await db.exec("reset role");
  const rows = await db.query("select note from public.market_date_overrides where market_id = $1 order by on_date", [market]);
  assert.equal(rows.rows.length, 2);
});
