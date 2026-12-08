import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = [
  "20261207113000_market_opportunities.sql",
  "20261207155000_market_opportunities_seed_contract.sql",
  "20261208150000_market_opportunity_details.sql",
  "20261208173000_market_opportunity_published_details.sql",
];

async function database(t: TestContext) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.markets (
      id uuid primary key default gen_random_uuid(),
      slug text not null unique,
      status text not null
    );
    create function public.set_updated_at()
    returns trigger
    language plpgsql
    as $$
    begin
      new.updated_at = now();
      return new;
    end;
    $$;
    insert into public.markets (slug, status) values
      ('wychwood-barns', 'published'),
      ('hidden-market', 'draft');
  `);
  for (const migration of MIGRATIONS) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  return db;
}

async function fail(db: PGlite, sql: string) {
  try {
    await db.exec(sql);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error(`expected failure: ${sql}`);
}

async function row(db: PGlite, sourceKey: string) {
  const result = await db.query<Record<string, unknown>>(
    `select title, fee_label, fee_amount_cents, fee_unit, organizer_email, organizer_phone,
            requirements, requirement_flags, deadline_basis, apply_url, event_venue,
            opens_on::text as opens_on, closes_on::text as closes_on, opens_month::text as opens_month
     from public.market_opportunities where source_key = $1`,
    [sourceKey],
  );
  return result.rows[0];
}

test("the extended upsert keeps the old call and stores published detail", async (t) => {
  const db = await database(t);
  const signature = await db.query<{ args: string }>(`
    select pg_get_function_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'upsert_market_opportunity'
  `);
  assert.equal(signature.rows.length, 1);
  assert.match(signature.rows[0]!.args, /^p_source_key text, p_market_slug text, p_title text, p_summary text/);
  assert.match(signature.rows[0]!.args, /p_fee_label text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_fee_amount_cents integer DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_fee_unit text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_organizer_email text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_organizer_phone text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_requirements text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_requirement_flags text\[\] DEFAULT '{}'/);
  assert.match(signature.rows[0]!.args, /p_deadline_basis text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_opens_month date DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_event_starts_on date DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_event_ends_on date DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_event_venue text DEFAULT NULL/);
  assert.match(signature.rows[0]!.args, /p_replace_details boolean DEFAULT false/);

  const privileges = await db.query<{ rolname: string; allowed: boolean }>(`
    select r.rolname, has_function_privilege(r.oid, p.oid, 'execute') as allowed
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_roles r on r.rolname in ('anon', 'authenticated', 'service_role')
    where n.nspname = 'public' and p.proname = 'upsert_market_opportunity'
    order by r.rolname
  `);
  assert.deepEqual(
    privileges.rows.map((entry) => [entry.rolname, entry.allowed]),
    [
      ["anon", false],
      ["authenticated", false],
      ["service_role", true],
    ],
  );

  await db.exec(`
    select public.upsert_market_opportunity(
      'wychwood-barns:2027:vendor-call',
      'wychwood-barns',
      'Baker wanted',
      'Applications are open for bread.',
      array['bread-and-bakery'],
      'http://example.com/apply'
    );
  `);
  const seeded = await row(db, "wychwood-barns:2027:vendor-call");
  assert.equal(seeded?.fee_label, null);
  assert.equal(seeded?.fee_amount_cents, null);
  assert.deepEqual(seeded?.requirement_flags, []);
  assert.equal(seeded?.apply_url, "https://example.com/apply");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:vendor-call',
      p_market_slug => 'wychwood-barns',
      p_title => 'Baker wanted',
      p_summary => 'Applications are open for bread.',
      p_fee_label => ' $150 per day ',
      p_fee_amount_cents => 15000,
      p_fee_unit => 'Daily',
      p_organizer_email => 'Vendors@Example.com',
      p_organizer_phone => '905-735-1700 ext. 4000',
      p_requirements => 'Liability insurance is required.',
      p_requirement_flags => array['Insurance', 'insurance', 'food-permit'],
      p_deadline_basis => 'organizer',
      p_closes_on => date '2027-03-31',
      p_opens_month => date '2027-01-01',
      p_event_starts_on => date '2027-06-01',
      p_event_ends_on => date '2027-06-02',
      p_event_venue => ' The barns '
    );
  `);
  const detailed = await row(db, "wychwood-barns:2027:vendor-call");
  assert.equal(detailed?.fee_label, "$150 per day");
  assert.equal(detailed?.fee_amount_cents, 15000);
  assert.equal(detailed?.fee_unit, "daily");
  assert.equal(detailed?.organizer_email, "vendors@example.com");
  assert.equal(detailed?.organizer_phone, "905-735-1700 ext. 4000");
  assert.equal(detailed?.requirements, "Liability insurance is required.");
  assert.deepEqual(detailed?.requirement_flags, ["food-permit", "insurance"]);
  assert.equal(detailed?.deadline_basis, "organizer");
  assert.equal(detailed?.opens_month, "2027-01-01");
  assert.equal(detailed?.event_venue, "The barns");

  await db.exec(`
    select public.upsert_market_opportunity(
      'wychwood-barns:2027:vendor-call',
      'wychwood-barns',
      'Baker still wanted',
      'Applications are open for bread.'
    );
  `);
  const kept = await row(db, "wychwood-barns:2027:vendor-call");
  assert.equal(kept?.title, "Baker still wanted");
  assert.equal(kept?.fee_label, "$150 per day");
  assert.equal(kept?.fee_amount_cents, 15000);
  assert.equal(kept?.organizer_email, "vendors@example.com");
  assert.deepEqual(kept?.requirement_flags, ["food-permit", "insurance"]);
  assert.equal(kept?.deadline_basis, null);
  assert.equal(kept?.opens_on, null);

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:vendor-call',
      p_market_slug => 'wychwood-barns',
      p_title => 'Baker still wanted',
      p_summary => 'Applications are open for bread.',
      p_fee_label => '$40 a week',
      p_fee_amount_cents => 4000,
      p_fee_unit => 'weekly'
    );
  `);
  const replaced = await row(db, "wychwood-barns:2027:vendor-call");
  assert.equal(replaced?.fee_label, "$40 a week");
  assert.equal(replaced?.fee_unit, "weekly");
  assert.equal(replaced?.organizer_email, null);
  assert.equal(replaced?.event_venue, null);

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:opening-soon',
      p_market_slug => 'wychwood-barns',
      p_title => 'Artisan applications',
      p_summary => 'Applications open in January.',
      p_opens_month => date '2027-01-01',
      p_event_starts_on => date '2027-05-01',
      p_event_ends_on => date '2027-10-31',
      p_event_venue => 'Outdoor grounds',
      p_fee_label => 'Fees posted with the form'
    );
  `);
  const soon = await row(db, "wychwood-barns:2027:opening-soon");
  assert.equal(soon?.opens_on, null);
  assert.equal(soon?.fee_amount_cents, null);
  assert.equal(soon?.fee_unit, null);
  assert.equal(soon?.opens_month, "2027-01-01");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:basis',
      p_market_slug => 'wychwood-barns',
      p_title => 'Basis call',
      p_summary => 'The deadline is an estimate.',
      p_deadline_basis => 'estimate',
      p_closes_on => date '2027-04-01',
      p_opens_month => date '2027-03-01'
    );
  `);
  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:basis',
      p_market_slug => 'wychwood-barns',
      p_title => 'Basis call',
      p_summary => 'The deadline is an estimate.',
      p_closes_on => date '2027-04-01'
    );
  `);
  const sameDate = await row(db, "wychwood-barns:2027:basis");
  assert.equal(sameDate?.closes_on, "2027-04-01");
  assert.equal(sameDate?.deadline_basis, "estimate");
  assert.equal(sameDate?.opens_month, "2027-03-01");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:basis',
      p_market_slug => 'wychwood-barns',
      p_title => 'Basis call',
      p_summary => 'The deadline moved.',
      p_closes_on => date '2027-05-01'
    );
  `);
  const movedDate = await row(db, "wychwood-barns:2027:basis");
  assert.equal(movedDate?.closes_on, "2027-05-01");
  assert.equal(movedDate?.deadline_basis, null);
  assert.equal(movedDate?.opens_month, "2027-03-01");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:basis',
      p_market_slug => 'wychwood-barns',
      p_title => 'Basis call',
      p_summary => 'The open day is now known.',
      p_opens_on => date '2027-03-15',
      p_closes_on => date '2027-05-01'
    );
  `);
  const opened = await row(db, "wychwood-barns:2027:basis");
  assert.equal(opened?.opens_on, "2027-03-15");
  assert.equal(opened?.opens_month, null);
  assert.equal(opened?.deadline_basis, null);

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:phone',
      p_market_slug => 'wychwood-barns',
      p_title => 'Phone call',
      p_summary => 'The organizer published an extension.',
      p_organizer_phone => '905-735-1700 EXT. 4000'
    );
  `);
  const phone = await row(db, "wychwood-barns:2027:phone");
  assert.equal(phone?.organizer_phone, "905-735-1700 EXT. 4000");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:open-day',
      p_market_slug => 'wychwood-barns',
      p_title => 'Open day',
      p_summary => 'The fee stays when the open day is set.',
      p_fee_label => '$40 a day',
      p_fee_amount_cents => 4000,
      p_fee_unit => 'daily',
      p_deadline_basis => 'organizer',
      p_closes_on => date '2027-04-01',
      p_organizer_email => 'vendors@example.com'
    );
  `);
  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:open-day',
      p_market_slug => 'wychwood-barns',
      p_title => 'Open day',
      p_summary => 'The fee stays when the open day is set.',
      p_opens_on => date '2027-03-01',
      p_opens_month => date '2027-03-01',
      p_closes_on => date '2027-04-01'
    );
  `);
  const openDay = await row(db, "wychwood-barns:2027:open-day");
  assert.equal(openDay?.opens_on, "2027-03-01");
  assert.equal(openDay?.opens_month, null);
  assert.equal(openDay?.fee_label, "$40 a day");
  assert.equal(openDay?.fee_amount_cents, 4000);
  assert.equal(openDay?.organizer_email, "vendors@example.com");
  assert.equal(openDay?.deadline_basis, "organizer");

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:phone-shapes',
      p_market_slug => 'wychwood-barns',
      p_title => 'Phone shapes',
      p_summary => 'Published phone shapes stay as written.',
      p_organizer_phone => '905 516-9678'
    );
  `);
  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:phone-shapes',
      p_market_slug => 'wychwood-barns',
      p_title => 'Phone shapes',
      p_summary => 'Published phone shapes stay as written.',
      p_organizer_phone => '+1 (519) 537-8212'
    );
  `);

  await db.exec(`
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:vendor-call',
      p_market_slug => 'wychwood-barns',
      p_title => 'Baker still wanted',
      p_summary => 'Applications are open for bread.',
      p_replace_details => true
    );
  `);
  const cleared = await row(db, "wychwood-barns:2027:vendor-call");
  assert.equal(cleared?.fee_label, null);
  assert.equal(cleared?.fee_amount_cents, null);
  assert.deepEqual(cleared?.requirement_flags, []);

  assert.match(await fail(db, `
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:bad-fee',
      p_market_slug => 'wychwood-barns',
      p_title => 'Bad fee',
      p_summary => 'A number without a unit.',
      p_fee_label => '$40',
      p_fee_amount_cents => 4000
    );
  `), /fee_amount_cents needs fee_unit/);
  assert.match(await fail(db, `
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:bad-month',
      p_market_slug => 'wychwood-barns',
      p_title => 'Bad month',
      p_summary => 'A day pretending to be a month.',
      p_opens_month => date '2027-01-15'
    );
  `), /opens_month must be the first day of the month/);
  assert.match(await fail(db, `
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:bad-basis',
      p_market_slug => 'wychwood-barns',
      p_title => 'Bad basis',
      p_summary => 'An estimate with no date.',
      p_deadline_basis => 'estimate'
    );
  `), /deadline_basis needs closes_on/);
  assert.match(await fail(db, `
    select public.upsert_market_opportunity(
      p_source_key => 'wychwood-barns:2027:bad-flag',
      p_market_slug => 'wychwood-barns',
      p_title => 'Bad flag',
      p_summary => 'An unknown requirement.',
      p_requirement_flags => array['curated']
    );
  `), /unknown requirement: curated/);
  assert.match(await fail(db, `
    select public.upsert_market_opportunity(
      'hidden-market:2027:vendor-call',
      'hidden-market',
      'Hidden',
      'This market is not published.'
    );
  `), /market is not published/);

  await db.exec(await readFile(new URL("../supabase/migrations/20261208150000_market_opportunity_details.sql", import.meta.url), "utf8"));
  const replayed = await row(db, "wychwood-barns:2027:open-day");
  assert.equal(replayed?.fee_label, "$40 a day");
  assert.equal(replayed?.opens_month, null);

  await db.exec(`
    insert into public.markets (slug, status) values ('ajax-winterfest', 'published');
    select public.upsert_market_opportunity(
      p_source_key => 'ajax-winterfest:2027:town-of-ajax',
      p_market_slug => 'ajax-winterfest',
      p_title => 'Winterfest vendors',
      p_summary => 'A later seed already stored the organizer mailbox.',
      p_organizer_email => 'newer@example.com',
      p_requirement_flags => array['juried']
    );
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261208173000_market_opportunity_published_details.sql", import.meta.url), "utf8"));
  const filled = await row(db, "ajax-winterfest:2027:town-of-ajax");
  assert.equal(filled?.organizer_email, "newer@example.com");
  assert.deepEqual(filled?.requirement_flags, ["juried"]);
  assert.equal(filled?.event_venue, "Audley Recreation Centre");

  await db.exec("set role anon");
  const denied = await fail(db, `
    select public.upsert_market_opportunity(
      'wychwood-barns:2027:anon',
      'wychwood-barns',
      'Anon',
      'This role cannot write.'
    );
  `);
  await db.exec("reset role");
  assert.match(denied, /permission denied/);
});
