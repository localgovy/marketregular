import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const MARKET = "55555555-5555-4555-8555-555555555555";
const CLAIM = "66666666-6666-4666-8666-666666666666";
const CLAIM2 = "77777777-7777-4777-8777-777777777777";

function extractFunction(relativePath: string, name: string, functionSchema = "public") {
  const sql = readFileSync(join(root, relativePath), "utf8");
  const lowered = sql.toLowerCase();
  const signature = `function ${functionSchema}.${name.toLowerCase()}`;
  const at = lowered.indexOf(signature);
  if (at < 0) throw new Error(`Missing ${name} in ${relativePath}`);
  const createAt = lowered.lastIndexOf("create or replace function", at);
  if (createAt < 0) throw new Error(`Missing create for ${name}`);
  const header = sql.slice(createAt);
  const asMatch = header.match(/\bas\s+(\$[A-Za-z0-9_]*\$)/);
  if (!asMatch || asMatch.index == null) throw new Error(`Missing body for ${name}`);
  const tag = asMatch[1]!;
  const bodyAt = createAt + asMatch.index + asMatch[0].length;
  const close = sql.indexOf(tag, bodyAt);
  if (close < 0) throw new Error(`Unclosed ${name}`);
  const end = sql.indexOf(";", close + tag.length);
  if (end < 0) throw new Error(`Missing semicolon after ${name}`);
  const statement = sql.slice(createAt, end + 1);
  if (!statement.toLowerCase().includes(name.toLowerCase())) {
    throw new Error(`Extracted statement is not ${name}`);
  }
  return statement;
}

const decideClaimSql = extractFunction(
  "supabase/migrations/20261203190000_selling_on_new_owner.sql",
  "decide_claim",
);
const atomicAssignment = "supabase/migrations/20261204001628_atomic_vendor_assignment.sql";
const sellingOptIn = "supabase/migrations/20261207101900_claimed_vendor_selling.sql";
const claimClosesApplication = "supabase/migrations/20261209120000_claim_closes_portal_application.sql";
const schema = `
create role anon;
create role authenticated;
create role service_role;
create schema if not exists auth;
create schema private;
revoke all on schema private from public, anon, authenticated, service_role;
create table auth.session (
  role text not null,
  uid uuid
);
insert into auth.session (role, uid) values ('anon', null);
create function auth.role()
returns text
language sql
stable
as $$ select role from auth.session $$;
create function auth.uid()
returns uuid
language sql
stable
as $$ select uid from auth.session $$;
create table auth.users (
  id uuid primary key,
  email text,
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

create type public.user_role as enum ('user', 'vendor', 'admin');
create type public.listing_status as enum ('draft', 'published');
create type public.claim_status as enum ('pending', 'approved', 'rejected');
create type public.claim_target as enum ('market', 'vendor');

create table public.profiles (
  id uuid primary key,
  role public.user_role not null default 'user'
);
create table public.markets (
  id uuid primary key,
  slug text not null,
  name text not null,
  city text not null default '',
  status public.listing_status not null default 'published',
  claimed_by uuid references public.profiles (id)
);
create table public.market_schedules (
  id uuid primary key,
  market_id uuid not null references public.markets (id),
  weekday smallint not null,
  opens_at time not null,
  closes_at time not null,
  season_start text,
  season_end text,
  notes text
);
create table public.vendors (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  about text,
  website text,
  instagram text,
  tiktok text,
  facebook text,
  phone text,
  email text,
  logo_url text,
  tags text[] not null default '{}',
  status public.listing_status not null default 'draft',
  claimed_by uuid references public.profiles (id),
  review_count integer not null default 0,
  rating_avg numeric(3, 2),
  selling_approved boolean not null default false,
  created_by_market_id uuid,
  maintenance_opt_outs text[] not null default '{}'
);
create table public.market_vendors (
  market_id uuid not null references public.markets (id),
  vendor_id uuid not null references public.vendors (id),
  stall text,
  days smallint[] not null default '{}',
  primary key (market_id, vendor_id)
);
create table public.vendor_menus (
  id uuid primary key,
  vendor_id uuid not null references public.vendors (id),
  name text not null,
  description text,
  price_cents integer,
  season text,
  dietary text[] not null default '{}',
  for_sale boolean not null default false,
  offer_delivery boolean not null default false,
  offer_pickup boolean not null default false,
  offer_preorder boolean not null default false,
  offer_terms text
);
create table public.vendor_stripe_accounts (
  vendor_id uuid primary key references public.vendors (id),
  card_payments_active boolean not null default false,
  payouts_active boolean not null default false
);
create table public.orders (
  id uuid primary key,
  vendor_id uuid not null references public.vendors (id),
  item_name text not null,
  quantity integer not null,
  charge_cents integer not null,
  fulfillment text not null,
  status text not null,
  fulfillment_note text,
  delivery_name text,
  delivery_line1 text,
  delivery_city text,
  delivery_region text,
  delivery_postal text,
  buyer_email text,
  paid_at timestamptz,
  seller_user_id uuid
);
create table public.platform_fees (
  id uuid primary key,
  vendor_id uuid not null references public.vendors (id),
  percent_cents integer not null,
  flat_cents integer not null,
  voided boolean not null default false,
  earned_on date not null,
  created_at timestamptz not null default now(),
  order_id uuid
);
create table public.platform_fee_payments (
  id uuid primary key,
  vendor_id uuid not null references public.vendors (id),
  amount_cents integer not null,
  seller_user_id uuid
);
create table public.claim_requests (
  id uuid primary key,
  user_id uuid not null references public.profiles (id),
  target_type public.claim_target not null,
  target_id uuid not null,
  evidence text not null,
  status public.claim_status not null default 'pending',
  admin_note text,
  created_at timestamptz not null default now()
);
create table public.portal_applications (
  id uuid primary key,
  user_id uuid not null references public.profiles (id),
  kind public.claim_target not null,
  status public.claim_status not null default 'pending',
  assigned_target_id uuid
);
create unique index portal_applications_one_pending_idx
  on public.portal_applications (user_id, kind) where status = 'pending';

${extractFunction("supabase/migrations/20261002183516_vendor_portal.sql", "portal_tags")}
${extractFunction("supabase/migrations/20260825022654_public_release_security.sql", "owns_vendor")}
${extractFunction("supabase/migrations/20261005215839_account_security_fixes.sql", "save_owned_vendor")}
${extractFunction("supabase/migrations/20261005211604_portal_account_editor_fixes.sql", "password_change_pending")}
${extractFunction("supabase/migrations/20261005215839_account_security_fixes.sql", "release_stall_commercial_state")}
${extractFunction("supabase/migrations/20261005215839_account_security_fixes.sql", "guard_claim_insert")}
${extractFunction("supabase/migrations/20260829235108_security_scan_lockdown.sql", "listing_href_ok")}
${extractFunction("supabase/migrations/20260829235108_security_scan_lockdown.sql", "guard_listing_hrefs")}
${decideClaimSql}
${extractFunction("supabase/migrations/20261002190443_vendor_owner_onboarding.sql", "auth_user_id_for_email")}
${extractFunction(atomicAssignment, "assign_vendor_listing", "private")}
${extractFunction(atomicAssignment, "assign_vendor_owner")}
${extractFunction("supabase/migrations/20261206120000_postgres_session_listing_columns.sql", "protect_vendor_privilege_columns")}
${extractFunction("supabase/migrations/20261005215839_account_security_fixes.sql", "my_vendor_portal")}

create trigger guard_listing_hrefs
  before insert or update on public.vendors
  for each row
  execute function public.guard_listing_hrefs();

create trigger protect_vendor_privilege_columns
  before update on public.vendors
  for each row
  execute function public.protect_vendor_privilege_columns();

create trigger release_stall_commercial_state
  before update of claimed_by on public.vendors
  for each row
  execute function public.release_stall_commercial_state();
`;

async function database() {
  const db = new PGlite();
  await db.exec(schema);
  await db.exec(readFileSync(join(root, sellingOptIn), "utf8"));
  await db.exec(readFileSync(join(root, claimClosesApplication), "utf8"));
  await db.exec(
    readFileSync(join(root, "supabase/migrations/20270102143000_published_listing_assign.sql"), "utf8").replaceAll(
      "notify pgrst, 'reload schema';",
      "",
    ),
  );
  return db;
}

async function setAuth(db: PGlite, role: string, uid: string | null) {
  await db.query("update auth.session set role = $1, uid = $2", [role, uid]);
}

async function seedDirectory(db: PGlite, ownerRole: "user" | "admin" = "user") {
  await db.query(
    "insert into public.profiles (id, role) values ($1, $2::public.user_role), ($3, 'user')",
    [OWNER, ownerRole, OTHER],
  );
  await db.query(
    "insert into auth.users (id, email) values ($1, 'owner@example.com'), ($2, 'other@example.com')",
    [OWNER, OTHER],
  );
  await db.query(
    "insert into public.vendors (id, slug, name, status) values ($1, 'river-fruit', 'River Fruit', 'published')",
    [VENDOR],
  );
  await db.query(
    "insert into public.markets (id, slug, name, city) values ($1, 'withrow', 'Withrow', 'Toronto')",
    [MARKET],
  );
}

async function seedVendorClaim(db: PGlite, id: string, userId: string) {
  await db.query(
    `insert into public.claim_requests (id, user_id, target_type, target_id, evidence)
     values ($1, $2, 'vendor', $3, 'I run this stall')`,
    [id, userId, VENDOR],
  );
}

async function roleOf(db: PGlite, id: string) {
  const result = await db.query<{ role: string }>("select role::text as role from public.profiles where id = $1", [id]);
  return result.rows[0]?.role;
}

async function vendorOwner(db: PGlite) {
  const result = await db.query<{ claimed_by: string | null }>(
    "select claimed_by::text as claimed_by from public.vendors where id = $1",
    [VENDOR],
  );
  return result.rows[0]?.claimed_by ?? null;
}

async function expectRaise(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const raised = error as { code?: string; message?: string };
    return { code: raised.code ?? "", message: raised.message ?? String(error) };
  }
  assert.fail("expected the database to reject that call");
}

function portalRows(value: unknown) {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  assert.ok(Array.isArray(parsed));
  return parsed as { id: string; name: string }[];
}

test("a non-service role cannot decide a claim", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "authenticated", OWNER);
  const raised = await expectRaise(() => db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]));
  assert.equal(raised.code, "42501");
  assert.match(raised.message, /not allowed/);
  assert.equal(await vendorOwner(db), null);
  assert.equal(await roleOf(db, OWNER), "user");
  const claim = await db.query<{ status: string }>(
    "select status::text as status from public.claim_requests where id = $1",
    [CLAIM],
  );
  assert.equal(claim.rows[0]?.status, "pending");
});

test("legacy vendor claim grants ownership, the editor role, and selling", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(await roleOf(db, OWNER), "vendor");
  const approvedSelling = await db.query<{ selling_approved: boolean }>(
    "select selling_approved from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(approvedSelling.rows[0]?.selling_approved, true);
  await db.query("update public.vendors set selling_approved = false where id = $1", [VENDOR]);
  await seedVendorClaim(db, CLAIM2, OWNER);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM2]);
  const keptOff = await db.query<{ selling_approved: boolean; claimed_by: string }>(
    "select selling_approved, claimed_by::text as claimed_by from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(keptOff.rows[0]?.claimed_by, OWNER);
  assert.equal(keptOff.rows[0]?.selling_approved, false);
  await db.query("update public.vendors set selling_approved = true where id = $1", [VENDOR]);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OTHER, VENDOR]);
  const resetSelling = await db.query<{ selling_approved: boolean; claimed_by: string }>(
    "select selling_approved, claimed_by::text as claimed_by from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(resetSelling.rows[0]?.claimed_by, OTHER);
  assert.equal(resetSelling.rows[0]?.selling_approved, false);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  const claim = await db.query<{ status: string }>(
    "select status::text as status from public.claim_requests where id = $1",
    [CLAIM],
  );
  assert.equal(claim.rows[0]?.status, "approved");
});

test("an admin claimant keeps the admin role and still owns the stall", async () => {
  const db = await database();
  await seedDirectory(db, "admin");
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(await roleOf(db, OWNER), "admin");
});

test("direct assignment grants editing and turns selling on for a new owner", async (t) => {
  const db = await database();
  t.after(() => db.close());
  await seedDirectory(db);
  await db.query(
    "insert into public.portal_applications (id, user_id, kind) values ($1, $3, 'vendor'), ($2, $3, 'market')",
    [CLAIM, CLAIM2, OWNER],
  );
  const assign = (email: string, vendorId = VENDOR) =>
    db.query<{ slug: string }>("select public.assign_vendor_owner($1, $2) as slug", [vendorId, email]);
  await setAuth(db, "authenticated", OWNER);
  assert.equal((await expectRaise(() => assign("owner@example.com"))).code, "42501");
  await setAuth(db, "service_role", null);
  assert.match((await expectRaise(() => assign("unknown@example.com"))).message, /No account uses/);
  assert.match((await expectRaise(() => assign("owner@example.com", MARKET))).message, /vendor is missing/);
  await db.query("delete from public.profiles where id = $1", [OTHER]);
  assert.match((await expectRaise(() => assign("other@example.com"))).message, /account profile is missing/);
  assert.equal(await vendorOwner(db), null);
  assert.equal((await ownedProfile(db))?.selling_approved, false);
  await db.query("insert into public.profiles (id) values ($1)", [OTHER]);
  assert.equal((await assign(" OWNER@EXAMPLE.COM ")).rows[0]?.slug, "river-fruit");
  assert.equal((await ownedProfile(db))?.selling_approved, true);
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(await roleOf(db, OWNER), "vendor");
  assert.deepEqual(
    (await db.query("select kind, status, assigned_target_id from public.portal_applications order by id")).rows,
    [
      { kind: "vendor", status: "approved", assigned_target_id: VENDOR },
      { kind: "market", status: "pending", assigned_target_id: null },
    ],
  );
  await db.query("update public.vendors set selling_approved = false where id = $1", [VENDOR]);
  await assign("owner@example.com");
  assert.equal((await ownedProfile(db))?.selling_approved, false);
  assert.match((await expectRaise(() => assign("other@example.com"))).message, /already runs/);
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(await roleOf(db, OTHER), "user");
});

test("direct vendor assignment preserves an admin's role", async (t) => {
  const db = await database();
  t.after(() => db.close());
  await seedDirectory(db, "admin");
  await setAuth(db, "service_role", null);
  await db.query("select public.assign_vendor_owner($1, 'owner@example.com')", [VENDOR]);
  assert.equal(await roleOf(db, OWNER), "admin");
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal((await ownedProfile(db))?.selling_approved, true);
});

test("direct assignment rolls back if the approval update affects zero rows", async (t) => {
  const db = await database();
  t.after(() => db.close());
  await seedDirectory(db);
  await db.query("insert into public.portal_applications (id, user_id, kind) values ($1, $2, 'vendor')", [CLAIM, OWNER]);
  await db.exec(`
    create function public.ignore_approval() returns trigger language plpgsql as $$ begin return null; end; $$;
    create trigger ignore_approval before update on public.portal_applications
      for each row execute function public.ignore_approval();
  `);
  await setAuth(db, "service_role", null);
  const raised = await expectRaise(() => db.query("select public.assign_vendor_owner($1, 'owner@example.com')", [VENDOR]));
  assert.match(raised.message, /Could not approve/);
  assert.equal(await vendorOwner(db), null);
  assert.equal(await roleOf(db, OWNER), "user");
  assert.equal((await ownedProfile(db))?.selling_approved, false);
  assert.deepEqual(
    (await db.query("select status, assigned_target_id from public.portal_applications")).rows,
    [{ status: "pending", assigned_target_id: null }],
  );
});

test("a second person cannot take a stall that was just approved", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  await seedVendorClaim(db, CLAIM2, OTHER);
  const raised = await expectRaise(() => db.query("select public.decide_claim($1, 'approved', null)", [CLAIM2]));
  assert.match(raised.message, /already claimed/);
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(await roleOf(db, OTHER), "user");
  assert.equal(await roleOf(db, OWNER), "vendor");
});

test("reject leaves the stall unclaimed and the role unchanged", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'rejected', $2)", [CLAIM, "Not enough evidence"]);
  assert.equal(await vendorOwner(db), null);
  assert.equal(await roleOf(db, OWNER), "user");
  const claim = await db.query<{ status: string; admin_note: string | null }>(
    "select status::text as status, admin_note from public.claim_requests where id = $1",
    [CLAIM],
  );
  assert.equal(claim.rows[0]?.status, "rejected");
  assert.equal(claim.rows[0]?.admin_note, "Not enough evidence");
});

test("approving a claim closes only the matching portal request", async () => {
  const db = await database();
  const marketRequest = "88888888-8888-4888-8888-888888888888";
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await db.query(
    "insert into public.portal_applications (id, user_id, kind) values ($1, $2, 'vendor'), ($3, $2, 'market')",
    [CLAIM2, OWNER, marketRequest],
  );
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  assert.deepEqual(
    (await db.query("select kind::text as kind, status::text as status, assigned_target_id::text as assigned_target_id from public.portal_applications order by kind")).rows,
    [
      { kind: "market", status: "pending", assigned_target_id: null },
      { kind: "vendor", status: "approved", assigned_target_id: VENDOR },
    ],
  );
});

test("a claim approval rolls back when the portal request cannot close", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await db.query("insert into public.portal_applications (id, user_id, kind) values ($1, $2, 'vendor')", [CLAIM2, OWNER]);
  await db.exec(`
    create function public.ignore_approval() returns trigger language plpgsql as $$ begin return null; end; $$;
    create trigger ignore_approval before update on public.portal_applications
      for each row execute function public.ignore_approval();
  `);
  await setAuth(db, "service_role", null);
  const raised = await expectRaise(() => db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]));
  assert.match(raised.message, /Could not approve that request/);
  assert.equal(await vendorOwner(db), null);
  assert.equal(await roleOf(db, OWNER), "user");
  const claim = await db.query<{ status: string }>(
    "select status::text as status from public.claim_requests where id = $1",
    [CLAIM],
  );
  assert.equal(claim.rows[0]?.status, "pending");
  assert.deepEqual(
    (await db.query("select status::text as status, assigned_target_id from public.portal_applications")).rows,
    [{ status: "pending", assigned_target_id: null }],
  );
});

test("rejecting a claim leaves the portal request pending", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await db.query("insert into public.portal_applications (id, user_id, kind) values ($1, $2, 'vendor')", [CLAIM2, OWNER]);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'rejected', null)", [CLAIM]);
  assert.equal(await vendorOwner(db), null);
  assert.deepEqual(
    (await db.query("select status::text as status from public.portal_applications")).rows,
    [{ status: "pending" }],
  );
});

test("market approval claims the market and leaves the stall alone", async () => {
  const db = await database();
  await seedDirectory(db);
  await db.query(
    `insert into public.claim_requests (id, user_id, target_type, target_id, evidence)
     values ($1, $2, 'market', $3, 'I run this market')`,
    [CLAIM, OWNER, MARKET],
  );
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  const market = await db.query<{ claimed_by: string | null }>(
    "select claimed_by::text as claimed_by from public.markets where id = $1",
    [MARKET],
  );
  assert.equal(market.rows[0]?.claimed_by, OWNER);
  assert.equal(await vendorOwner(db), null);
  assert.equal(await roleOf(db, OWNER), "user");
});

test("only the approved owner can see and edit the stall", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);

  await setAuth(db, "authenticated", OWNER);
  const owns = await db.query<{ owns: boolean }>("select public.owns_vendor($1) as owns", [VENDOR]);
  assert.equal(owns.rows[0]?.owns, true);
  const portal = await db.query<{ portal: unknown }>("select public.my_vendor_portal() as portal");
  const listings = portalRows(portal.rows[0]?.portal);
  assert.equal(listings.length, 1);
  assert.equal(listings[0]?.id, VENDOR);
  assert.equal(listings[0]?.name, "River Fruit");

  await db.query(
    `select public.save_owned_vendor($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[])`,
    [
      VENDOR,
      "River Fruit Co",
      "Peaches",
      "https://example.com",
      "https://instagram.com/river",
      null,
      null,
      "4165550100",
      "stall@example.com",
      ["produce"],
    ],
  );
  const saved = await db.query<{
    name: string;
    about: string | null;
    website: string | null;
    instagram: string | null;
    phone: string | null;
    email: string | null;
    tags: string[];
    slug: string;
    status: string;
    claimed_by: string;
    selling_approved: boolean;
  }>(
    `select name, about, website, instagram, phone, email, tags, slug, status::text as status,
            claimed_by::text as claimed_by, selling_approved
     from public.vendors where id = $1`,
    [VENDOR],
  );
  const row = saved.rows[0];
  assert.equal(row?.name, "River Fruit Co");
  assert.equal(row?.about, "Peaches");
  assert.equal(row?.website, "https://example.com");
  assert.equal(row?.instagram, "https://instagram.com/river");
  assert.equal(row?.phone, "4165550100");
  assert.equal(row?.email, "stall@example.com");
  assert.deepEqual(row?.tags, ["produce"]);
  assert.equal(row?.slug, "river-fruit");
  assert.equal(row?.status, "published");
  assert.equal(row?.claimed_by, OWNER);
  assert.equal(row?.selling_approved, true);

  await db.query(
    `select public.save_owned_vendor($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[])`,
    [
      VENDOR,
      "River Fruit Co",
      "Peaches",
      "https://example.com",
      "https://instagram.com/river",
      null,
      null,
      "416.555.0100",
      "stall@example.com",
      ["produce"],
    ],
  );
  const dotted = await db.query<{ phone: string | null }>(
    "select phone from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(dotted.rows[0]?.phone, "416.555.0100");

  await setAuth(db, "authenticated", OTHER);
  const stranger = await db.query<{ owns: boolean }>("select public.owns_vendor($1) as owns", [VENDOR]);
  assert.equal(stranger.rows[0]?.owns, false);
  const hidden = await db.query<{ portal: unknown }>("select public.my_vendor_portal() as portal");
  assert.deepEqual(portalRows(hidden.rows[0]?.portal), []);
  const denied = await expectRaise(() =>
    db.query(
      `select public.save_owned_vendor($1, 'Taken', null, null, null, null, null, null, null, '{}'::text[])`,
      [VENDOR],
    ),
  );
  assert.equal(denied.code, "42501");
  assert.equal(await vendorOwner(db), OWNER);
  assert.equal(
    (await db.query<{ name: string }>("select name from public.vendors where id = $1", [VENDOR])).rows[0]?.name,
    "River Fruit Co",
  );
});

async function ownedProfile(db: PGlite) {
  const saved = await db.query<{
    name: string;
    about: string | null;
    website: string | null;
    instagram: string | null;
    tiktok: string | null;
    facebook: string | null;
    phone: string | null;
    email: string | null;
    tags: string[];
    slug: string;
    status: string;
    claimed_by: string;
    selling_approved: boolean;
  }>(
    `select name, about, website, instagram, tiktok, facebook, phone, email, tags, slug,
            status::text as status, claimed_by::text as claimed_by, selling_approved
     from public.vendors where id = $1`,
    [VENDOR],
  );
  return saved.rows[0];
}

async function saveProfile(
  db: PGlite,
  fields: {
    name?: string;
    about?: string | null;
    website?: string | null;
    instagram?: string | null;
    tiktok?: string | null;
    facebook?: string | null;
    phone?: string | null;
    email?: string | null;
    tags?: string[];
  } = {},
) {
  await db.query(
    `select public.save_owned_vendor($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[])`,
    [
      VENDOR,
      fields.name ?? "River Fruit",
      fields.about ?? null,
      fields.website ?? null,
      fields.instagram ?? null,
      fields.tiktok ?? null,
      fields.facebook ?? null,
      fields.phone ?? null,
      fields.email ?? null,
      fields.tags ?? [],
    ],
  );
}

test("an owner can trim the profile and clear it without touching the address", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  await setAuth(db, "authenticated", OWNER);

  await saveProfile(db, {
    name: "  River Fruit Co  ",
    about: "  Peaches  ",
    website: "https://example.com",
    instagram: "https://instagram.com/river",
    tiktok: "https://www.tiktok.com/@river",
    facebook: "https://facebook.com/river",
    phone: " 416-555-0100 ",
    email: "Stall@Example.com",
    tags: ["Produce", "jamaican"],
  });
  const saved = await ownedProfile(db);
  assert.equal(saved?.name, "River Fruit Co");
  assert.equal(saved?.about, "Peaches");
  assert.equal(saved?.website, "https://example.com");
  assert.equal(saved?.instagram, "https://instagram.com/river");
  assert.equal(saved?.tiktok, "https://www.tiktok.com/@river");
  assert.equal(saved?.facebook, "https://facebook.com/river");
  assert.equal(saved?.phone, "416-555-0100");
  assert.equal(saved?.email, "stall@example.com");
  assert.deepEqual(saved?.tags, ["produce", "jamaican"]);
  assert.equal(saved?.slug, "river-fruit");
  assert.equal(saved?.status, "published");
  assert.equal(saved?.claimed_by, OWNER);
  assert.equal(saved?.selling_approved, true);

  await saveProfile(db, {
    name: "River Fruit Co",
    about: "   ",
    website: "",
    instagram: "",
    tiktok: "",
    facebook: "",
    phone: "",
    email: "",
    tags: [],
  });
  const cleared = await ownedProfile(db);
  assert.equal(cleared?.name, "River Fruit Co");
  assert.equal(cleared?.about, null);
  assert.equal(cleared?.website, null);
  assert.equal(cleared?.instagram, null);
  assert.equal(cleared?.tiktok, null);
  assert.equal(cleared?.facebook, null);
  assert.equal(cleared?.phone, null);
  assert.equal(cleared?.email, null);
  assert.deepEqual(cleared?.tags, []);
  assert.equal(cleared?.slug, "river-fruit");
  assert.equal(cleared?.claimed_by, OWNER);
});

test("a bad profile write does not change the stall", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  await setAuth(db, "authenticated", OWNER);
  await saveProfile(db, {
    name: "River Fruit Co",
    about: "Peaches",
    website: "https://example.com",
    phone: "4165550100",
    email: "stall@example.com",
    tags: ["produce"],
  });

  const attempts: Array<{ fields: Parameters<typeof saveProfile>[1]; message: RegExp }> = [
    { fields: { name: "   " }, message: /Add a name/ },
    { fields: { name: "River Fruit Co", phone: "call me" }, message: /phone number is not allowed/ },
    { fields: { name: "River Fruit Co", email: "not-an-email" }, message: /email is not allowed/ },
    { fields: { name: "River Fruit Co", tags: ["nope!"] }, message: /tag is not allowed/ },
    {
      fields: { name: "River Fruit Co", tags: Array.from({ length: 25 }, (_, index) => `tag${index}`) },
      message: /Too many tags/,
    },
    { fields: { name: "River Fruit Co", website: "javascript:alert(1)" }, message: /Listing URL is not allowed/ },
  ];
  for (const attempt of attempts) {
    const raised = await expectRaise(() => saveProfile(db, attempt.fields));
    assert.equal(raised.code, "P0001", attempt.message.source);
    assert.match(raised.message, attempt.message);
  }

  const row = await ownedProfile(db);
  assert.equal(row?.name, "River Fruit Co");
  assert.equal(row?.about, "Peaches");
  assert.equal(row?.website, "https://example.com");
  assert.equal(row?.phone, "4165550100");
  assert.equal(row?.email, "stall@example.com");
  assert.deepEqual(row?.tags, ["produce"]);
  assert.equal(row?.slug, "river-fruit");
  assert.equal(row?.status, "published");
  assert.equal(row?.claimed_by, OWNER);
  assert.equal(row?.selling_approved, true);

  await saveProfile(db, { name: "River Fruit Co", tags: Array.from({ length: 24 }, (_, index) => `tag${index}`) });
  assert.equal((await ownedProfile(db))?.tags.length, 24);
});

test("a signed-out caller cannot open the stall editor", async () => {
  const db = await database();
  await seedDirectory(db);
  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  await setAuth(db, "authenticated", null);
  const raised = await expectRaise(() => db.query("select public.my_vendor_portal()"));
  assert.equal(raised.code, "42501");
});

test("the privilege trigger blocks claimed_by and selling_approved for a non-service role", async () => {
  const db = await database();
  await seedDirectory(db);
  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  await setAuth(db, "authenticated", OWNER);
  const claimChange = await expectRaise(() =>
    db.query("update public.vendors set claimed_by = $1 where id = $2", [OTHER, VENDOR]),
  );
  assert.equal(claimChange.code, "42501");
  assert.match(claimChange.message, /privilege columns/);
  const sellingChange = await expectRaise(() =>
    db.query("update public.vendors set selling_approved = true where id = $1", [VENDOR]),
  );
  assert.equal(sellingChange.code, "42501");
  assert.equal(await vendorOwner(db), OWNER);
  const selling = await db.query<{ selling_approved: boolean }>(
    "select selling_approved from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(selling.rows[0]?.selling_approved, false);

  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set selling_approved = true where id = $1", [VENDOR]);
  const opened = await db.query<{ selling_approved: boolean }>(
    "select selling_approved from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(opened.rows[0]?.selling_approved, true);
});

test("a decided claim cannot be approved or rejected again", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await setAuth(db, "service_role", null);
  await db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]);
  const again = await expectRaise(() => db.query("select public.decide_claim($1, 'rejected', null)", [CLAIM]));
  assert.equal(again.code, "P0001");
  assert.match(again.message, /already decided/);
  assert.equal(await vendorOwner(db), OWNER);
  const claim = await db.query<{ status: string }>(
    "select status::text as status from public.claim_requests where id = $1",
    [CLAIM],
  );
  assert.equal(claim.rows[0]?.status, "approved");
});

test("a stall cannot take another stall's name", async () => {
  const db = await database();
  await seedDirectory(db);
  const peach = "99999999-9999-4999-8999-999999999999";
  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  await db.query(
    "insert into public.vendors (id, slug, name, status) values ($1, 'peach-stand', 'Peach Stand', 'published')",
    [peach],
  );
  await setAuth(db, "authenticated", OWNER);
  const taken = await expectRaise(() =>
    db.query(
      `select public.save_owned_vendor($1, 'peach stand', null, null, null, null, null, null, null, '{}'::text[])`,
      [VENDOR],
    ),
  );
  assert.match(taken.message, /already listed/);
  const name = await db.query<{ name: string }>("select name from public.vendors where id = $1", [VENDOR]);
  assert.equal(name.rows[0]?.name, "River Fruit");
});

test("changing owners drops the Stripe account and hides the previous buyers", async () => {
  const db = await database();
  await seedDirectory(db);
  const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const otherOrder = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  await db.query(
    "insert into public.vendor_stripe_accounts (vendor_id, card_payments_active, payouts_active) values ($1, true, true)",
    [VENDOR],
  );
  await db.query("update public.vendors set selling_approved = true where id = $1", [VENDOR]);
  await db.query(
    `insert into public.orders (
      id, vendor_id, seller_user_id, item_name, quantity, charge_cents, fulfillment, status, buyer_email
    ) values
      ($1, $3, $4, 'Peaches', 1, 800, 'pickup', 'paid', 'buyer@example.com'),
      ($2, $3, $5, 'Honey', 1, 900, 'pickup', 'paid', 'secret@example.com')`,
    [orderId, otherOrder, VENDOR, OWNER, OTHER],
  );
  await db.query(
    `insert into public.platform_fees (id, vendor_id, order_id, percent_cents, flat_cents, earned_on)
     values ($1, $2, $3, 80, 0, '2026-10-01'), ($4, $2, $5, 500, 0, '2026-10-01')`,
    [
      "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      VENDOR,
      orderId,
      "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      otherOrder,
    ],
  );
  await db.query(
    `insert into public.platform_fee_payments (id, vendor_id, amount_cents, seller_user_id)
     values ($1, $2, 80, $3)`,
    ["eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", VENDOR, OTHER],
  );

  await setAuth(db, "authenticated", OWNER);
  const portal = await db.query<{ portal: unknown }>("select public.my_vendor_portal() as portal");
  const parsed = typeof portal.rows[0]?.portal === "string" ? JSON.parse(portal.rows[0].portal) : portal.rows[0]?.portal;
  const listing = (parsed as {
    orders: { buyer_email: string }[];
    fee_balance_cents: number;
  }[])[0];
  assert.deepEqual(listing?.orders.map((order) => order.buyer_email), ["buyer@example.com"]);
  assert.equal(listing?.fee_balance_cents, 80);

  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OTHER, VENDOR]);
  const stripe = await db.query("select vendor_id from public.vendor_stripe_accounts where vendor_id = $1", [
    VENDOR,
  ]);
  assert.equal(stripe.rows.length, 0);
  const selling = await db.query<{ selling_approved: boolean }>(
    "select selling_approved from public.vendors where id = $1",
    [VENDOR],
  );
  assert.equal(selling.rows[0]?.selling_approved, false);

  await setAuth(db, "authenticated", OTHER);
  const next = await db.query<{ portal: unknown }>("select public.my_vendor_portal() as portal");
  const nextParsed = typeof next.rows[0]?.portal === "string" ? JSON.parse(next.rows[0].portal) : next.rows[0]?.portal;
  const inherited = (nextParsed as { orders: { buyer_email: string }[]; fee_balance_cents: number }[])[0];
  assert.deepEqual(inherited?.orders.map((order) => order.buyer_email), ["secret@example.com"]);
  assert.equal(inherited?.fee_balance_cents, 420);
});

test("approving or assigning a draft listing leaves it unclaimed", async () => {
  const db = await database();
  await seedDirectory(db);
  await seedVendorClaim(db, CLAIM, OWNER);
  await db.query("update public.vendors set status = 'draft' where id = $1", [VENDOR]);
  await db.query("update public.markets set status = 'draft' where id = $1", [MARKET]);
  await setAuth(db, "service_role", null);
  const vendorRaised = await expectRaise(() => db.query("select public.decide_claim($1, 'approved', null)", [CLAIM]));
  assert.match(vendorRaised.message, /published|draft|missing/i);
  assert.equal(await vendorOwner(db), null);
  const assignRaised = await expectRaise(() =>
    db.query("select public.assign_vendor_owner($1, 'owner@example.com')", [VENDOR]),
  );
  assert.match(assignRaised.message, /published|draft|missing/i);
  assert.equal(await vendorOwner(db), null);
});

test("an old claim cannot target a stall someone else runs", async () => {
  const db = await database();
  await seedDirectory(db);
  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = $1 where id = $2", [OWNER, VENDOR]);
  await db.exec(`
    create trigger guard_claim_insert
      before insert on public.claim_requests
      for each row
      execute function public.guard_claim_insert();
  `);
  await setAuth(db, "authenticated", OTHER);
  const raised = await expectRaise(() =>
    db.query(
      `insert into public.claim_requests (id, user_id, target_type, target_id, evidence)
       values ($1, $2, 'vendor', $3, 'I run this stall')`,
      [CLAIM, OTHER, VENDOR],
    ),
  );
  assert.match(raised.message, /already runs this stall/);

  await setAuth(db, "service_role", null);
  await db.query("update public.vendors set claimed_by = null where id = $1", [VENDOR]);
  await setAuth(db, "authenticated", OTHER);
  await db.query(
    `insert into public.claim_requests (id, user_id, target_type, target_id, evidence)
     values ($1, $2, 'vendor', $3, 'I run this stall')`,
    [CLAIM2, OTHER, VENDOR],
  );
  const filed = await db.query<{ user_id: string }>(
    "select user_id::text as user_id from public.claim_requests where id = $1",
    [CLAIM2],
  );
  assert.equal(filed.rows[0]?.user_id, OTHER);
});
