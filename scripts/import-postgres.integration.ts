/**
 * Requires local PostgreSQL 17 tools (PG_BINDIR or PATH) and Node 22+.
 * Run from the repo: PG_BINDIR="$(brew --prefix postgresql@17)/bin" node --experimental-strip-types \
 *   scripts/import-postgres.integration.ts
 * Optional: --samples N, --hold-ms N, and additional timestamped SQL migrations.
 * Creates and stops its own socket-only cluster; it never uses an existing server.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { menuRevision, priceDigest } from "../src/lib/imports/server/hashes.ts";
import { importDbPrelude } from "./fixtures/import-db-fixture.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationDir = join(root, "supabase", "migrations");
const compatibility = "20261221234424_restore_legacy_owned_menu_saves.sql";
const migrations = [
  "20261217160000_guard_owned_menu_edits.sql",
  "20261217161000_owner_import_prices.sql",
  "20261217180000_owner_import_guards.sql",
  "20261217190000_owner_import_receipt_privacy.sql",
  compatibility,
].map((name) => join(migrationDir, name));

function options() {
  let samples = 40;
  let holdMs = 25;
  const extra: string[] = [];
  const args = process.argv.slice(2);
  while (args.length) {
    const arg = args.shift()!;
    if (arg === "--samples" || arg === "--hold-ms") {
      const value = Number(args.shift());
      assert(Number.isInteger(value) && value >= 10 && value <= 250, `${arg} requires an integer from 10 to 250`);
      if (arg === "--samples") samples = value;
      else holdMs = value;
    } else {
      assert(/^\d{14}_.+\.sql$/.test(basename(arg)), `expected a timestamped SQL migration, got ${arg}`);
      extra.push(resolve(arg));
    }
  }
  const additional = extra.length ? extra : readdirSync(migrationDir)
    .filter((name) => name > compatibility && /^\d{14}_.*(?:owner_import|owned_menu).*\.sql$/.test(name))
    .map((name) => join(migrationDir, name));
  const selected = [...new Set([...migrations, ...additional])].sort((a, b) => basename(a).localeCompare(basename(b)));
  assert.equal(new Set(selected.map((path) => basename(path).slice(0, 14))).size, selected.length, "duplicate migration timestamp");
  return { samples, holdMs, selected };
}

const actor = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const vendor = "33333333-3333-4333-8333-333333333333";
const secondVendor = "33333333-3333-4333-8333-333333333334";
const ownerKey = (id: string) => createHash("sha256").update(`owner:${id}`).digest("hex");
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;
const id = (index: number) => `44444444-4444-4444-8444-${index.toString(16).padStart(12, "0")}`;
const itemName = (index: number) => `Local fixture item ${index}`;
const menuPrice = (index: number, price: number) => menuRevision({
  id: id(index),
  name: itemName(index),
  priceCents: price,
  forSale: false,
  containsAlcohol: false,
  productCategory: null,
});
const change = (index: number, from: number, priceCents: number) => ({
  id: id(index), revision: menuPrice(index, from), priceCents,
});
const request = (key = "fixture-request-0001", items = [change(1, 700, 750)], account = actor, listing = vendor) =>
  `select public.commit_vendor_import_prices(
    ${literal(account)}, ${literal(listing)}, ${literal(key)}, ${literal(priceDigest(items))},
    ${literal(ownerKey(account))}, ${literal(JSON.stringify(items))}::jsonb
  );`;
const manualSave = (price = 725, expected = menuPrice(1, 700)) =>
  `select public.save_owned_menu_item(
    ${literal(vendor)}, ${literal(id(1))}, ${literal(itemName(1))}, null, ${price}, null, '{}',
    p_expected_revision => ${literal(expected)}
  );`;
const transfer = `update public.vendors set claimed_by = ${literal(other)} where id = ${literal(vendor)};`;

const prelude = `
  create schema extensions;
  create extension pgcrypto with schema extensions;
  ${importDbPrelude}

  -- The PGlite fixture uses a shared auth row; concurrent connections need independent claims.
  create or replace function auth.role()
  returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claim.role', true), '')
  $$;
  create or replace function auth.uid()
  returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  drop table auth.session;
  grant usage on schema auth to anon, authenticated, service_role;
  alter role service_role bypassrls;

  -- Match the real quota key index. The synthetic menu index is used for list/row locks.
  create index mail_sends_kind_key_created on public.mail_sends (kind, key_hash, created_at desc);
  create index vendor_menus_fixture_vendor_id on public.vendor_menus (vendor_id);
  insert into auth.users (id, email_confirmed_at) values (${literal(actor)}, now()), (${literal(other)}, now());
`;

type Reply = { lines: string[]; state: string; error: string; ms: number };
type Pending = { marker: string; lines: string[]; start: number; errOffset: number; resolve: (result: Reply) => void; reject: (error: Error) => void };
class Session {
  child: ChildProcessWithoutNullStreams;
  pending?: Pending;
  serial = 0;
  stderr = "";
  pid = 0;

  constructor(bin: string, args: string[], env: NodeJS.ProcessEnv) {
    this.child = spawn(bin, args, { env });
    const fail = (error: Error) => this.pending?.reject(error);
    this.child.on("error", fail);
    this.child.stdin.on("error", fail);
    this.child.on("exit", (code) => fail(new Error(`psql exited (${code}): ${this.stderr}`)));
    this.child.stderr.setEncoding("utf8").on("data", (chunk: string) => { this.stderr += chunk; });
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      const pending = this.pending;
      if (!pending) return;
      if (!line.startsWith(`${pending.marker} `)) {
        pending.lines.push(line);
        return;
      }
      this.pending = undefined;
      const [, state, message] = /^\S+ (\S+)(?: (.*))?$/.exec(line)!;
      pending.resolve({
        lines: pending.lines,
        state,
        error: state === "00000" ? "" : message || this.stderr.slice(pending.errOffset).trim(),
        ms: performance.now() - pending.start,
      });
    });
  }

  run(sql: string) {
    assert(!this.pending, "a session cannot run two commands concurrently");
    const marker = `__import_fixture_${++this.serial}__`;
    return new Promise<Reply>((resolve, reject) => {
      this.pending = { marker, lines: [], start: performance.now(), errOffset: this.stderr.length, resolve, reject };
      this.child.stdin.write(`${sql}\n\\echo ${marker} :SQLSTATE :LAST_ERROR_MESSAGE\n`);
    });
  }

  async use(role: "postgres" | "authenticated" | "service_role", account = "") {
    // Separate psql frames mean each SET is checked, not just the final command.
    await success(this, `set role ${role};`);
    await success(this, `set request.jwt.claim.role = ${literal(role)};`);
    await success(this, `set request.jwt.claim.sub = ${literal(account)};`);
  }
}

function ok(reply: Reply) {
  assert.equal(reply.state, "00000", `SQLSTATE ${reply.state}: ${reply.error}`);
  return reply;
}

async function success(session: Session, sql: string) {
  return ok(await session.run(sql));
}

function rejected(reply: Reply, state: string, message: RegExp) {
  assert.equal(reply.state, state, reply.error);
  assert.match(reply.error, message);
}

function json<T>(reply: Reply): T {
  return JSON.parse(ok(reply).lines.at(-1)!);
}

function imported(reply: Reply, prices: number[], replay = false) {
  const data = json<{ changed: number; replay: boolean; ids: string[]; items: { id: string; priceCents: number }[] }>(reply);
  assert.equal(data.replay, replay);
  assert.equal(data.changed, prices.length);
  assert.equal(data.ids.length, prices.length);
  assert.deepEqual(data.items.sort((a, b) => a.id.localeCompare(b.id)).map((item) => item.priceCents), prices);
}

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG")));
env.LC_ALL = "C";
const binary = (name: string) => process.env.PG_BINDIR ? resolve(process.env.PG_BINDIR, name) : name;

function command(name: string, args: string[], input?: string) {
  const result = spawnSync(binary(name), args, { encoding: "utf8", env, input, timeout: 30_000 });
  if (result.error || result.status !== 0) {
    throw new Error(`${name}: ${result.error?.message ?? (result.stderr.trim() || `exit ${result.status}`)}\n${result.stdout.trim()}`);
  }
  return result.stdout.trim();
}

const { samples, holdMs, selected } = options();
const version = command("postgres", ["--version"]);
assert.match(version, /\b17\.\d+\b/, "PostgreSQL 17 is required; set PG_BINDIR");
const temp = mkdtempSync("/tmp/marketregular-pg17-");
const data = join(temp, "data");
const socket = join(temp, "socket");
const log = join(temp, "postgres.log");
const port = String(randomInt(49152, 65536));
const args = ["-X", "-qAtw", "-h", socket, "-p", port, "-U", "postgres", "-d", "postgres"];
const sessions: Session[] = [];
let startAttempted = false;
let cleaned = false;

function cleanup() {
  if (cleaned) return;
  cleaned = true;
  for (const session of sessions) session.child.kill();
  if (startAttempted) {
    // The path is ours. Stop this cluster even if startup failed partway through.
    const status = spawnSync(binary("pg_ctl"), ["-D", data, "status"], { encoding: "utf8", env, timeout: 12_000 });
    if (status.status === 0) command("pg_ctl", ["-D", data, "-m", "fast", "-t", "10", "-w", "stop"]);
    else if (status.status !== 3) throw new Error(`Could not check isolated cluster at ${data}: ${status.error ?? status.stderr}`);
  }
  rmSync(temp, { recursive: true, force: true });
}

for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.once(signal, () => {
    try { cleanup(); }
    catch (error) { console.error(error); }
    process.exit(code);
  });
}

async function run() {
  mkdirSync(socket, { mode: 0o700 });
  command("initdb", ["-D", data, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  startAttempted = true;
  command("pg_ctl", [
    "-D", data, "-l", log, "-t", "10", "-w", "-o",
    `-h '' -p ${port} -k ${socket} -c unix_socket_permissions=0700 -c log_lock_waits=on -c deadlock_timeout=5ms`,
    "start",
  ]);
  console.log(`${version}, private Unix socket, TCP disabled`);
  command("psql", [...args, "-v", "ON_ERROR_STOP=1", "-1", "-f", "-"], prelude);
  for (const migration of selected) {
    console.log(`  Apply ${basename(migration)}`);
    command("psql", [...args, "-v", "ON_ERROR_STOP=1", "-1", "-f", migration]);
  }
  const [observer, first, second] = Array.from({ length: 3 }, () => {
    const session = new Session(binary("psql"), args, env);
    sessions.push(session);
    return session;
  });

  for (const session of sessions) {
    session.pid = Number((await success(session, "select pg_backend_pid();")).lines[0]);
    assert(session.pid > 0);
    await success(session, "set statement_timeout = '10s';");
    await success(session, "set idle_in_transaction_session_timeout = '15s';");
    await success(session, "\\set VERBOSITY terse");
  }
  assert.equal(new Set(sessions.map((session) => session.pid)).size, 3);

  async function seed(rows = 2) {
    await success(observer, "truncate public.vendor_menus, public.vendors, public.import_receipts, public.mail_sends restart identity;");
    await success(observer, `insert into public.vendors (id, slug, name, claimed_by) values (${literal(vendor)}, 'local-fixture', 'Local fixture', ${literal(actor)});`);
    await success(observer, `insert into public.vendor_menus (id, vendor_id, name, price_cents) values ${Array.from(
      { length: rows }, (_, n) => `(${literal(id(n + 1))}, ${literal(vendor)}, ${literal(itemName(n + 1))}, 700)`,
    ).join(", ")};`);
    await success(observer, "update public.census_calls set n = 0;");
  }

  async function state(session: Session, prices: number[], charges: number, receiptCounts: number[], census: number, owner = actor) {
    assert.deepEqual(json(await session.run(`
      select jsonb_build_object(
        'prices', (select jsonb_agg(price_cents order by id) from public.vendor_menus),
        'charges', (select count(*) from public.mail_sends where kind = 'owner_save'),
        'receipts', (select coalesce(jsonb_agg(changed_count order by changed_count), '[]') from public.import_receipts),
        'census', (select n from public.census_calls),
        'owner', (select claimed_by from public.vendors where id = ${literal(vendor)})
      );
    `)), { prices, charges, receipts: receiptCounts, census, owner });
  }

  type Block = { wait: string; type: string };
  async function compete(sql: string, release = "commit", hold = 0) {
    let finished = false;
    const contender = second.run(sql).finally(() => { finished = true; });
    void contender.catch(() => {}); // The holder is always released before awaiting the contender.
    // Observe the exact holder/contender pair before releasing locks.
    let blocked: Block | undefined;
    try {
      const deadline = performance.now() + 2_000;
      while (!finished && performance.now() < deadline) {
        const row = (await success(observer, `
          select jsonb_build_object('wait', a.wait_event, 'type', l.locktype)
          from pg_stat_activity a
          join pg_locks l on l.pid = a.pid and not l.granted
          where a.pid = ${second.pid} and a.wait_event_type = 'Lock'
            and ${first.pid} = any(pg_blocking_pids(a.pid));
        `)).lines[0];
        if (row) {
          blocked = JSON.parse(row) as Block;
          break;
        }
        await delay(2);
      }
      if (blocked && hold) await delay(hold);
    } finally {
      await success(first, `${release};`);
    }
    const result = await contender;
    assert(blocked, `expected pid ${second.pid} to wait for ${first.pid}; contender SQLSTATE ${result.state}: ${result.error}`);
    return { result, blocked };
  }

  async function scenario(label: string, check: () => Promise<Block>) {
    const lock = await check();
    console.log(`PASS ${label} (${lock.type}/${lock.wait})`);
  }

  await scenario("manual save → stale import", async () => {
    await seed();
    await first.use("authenticated", actor);
    await second.use("service_role");
    await success(first, "begin;");
    assert.deepEqual((await success(first, manualSave())).lines, [id(1)]);
    const { result, blocked } = await compete(request());
    rejected(result, "P0001", /Reload this menu/);
    await state(observer, [725, 700], 0, [], 1);
    return blocked;
  });
  await scenario("import → stale manual save", async () => {
    await seed();
    await first.use("service_role");
    await second.use("authenticated", actor);
    await success(first, "begin;");
    imported(await first.run(request()), [750]);
    const { result, blocked } = await compete(manualSave());
    rejected(result, "P0001", /This item changed/);
    await state(observer, [750, 700], 1, [1], 1);
    return blocked;
  });
  for (const variant of ["replay", "changed digest", "stale", "disjoint"] as const) {
    await scenario(`two imports: ${variant}`, async () => {
      await seed();
      await first.use("service_role");
      await second.use("service_role");
      await success(first, "begin;");
      imported(await first.run(request()), [750]);
      const { result, blocked } = await compete({
        replay: request(),
        "changed digest": request("fixture-request-0001", [change(1, 700, 760)]),
        stale: request("fixture-request-0002", [change(1, 700, 760)]),
        disjoint: request("fixture-request-0002", [change(2, 700, 775)]),
      }[variant]);
      if (variant === "replay") imported(result, [750], true);
      if (variant === "changed digest") rejected(result, "P0001", /already used/);
      if (variant === "stale") rejected(result, "P0001", /Reload this menu/);
      if (variant === "disjoint") imported(result, [775]);
      if (variant === "disjoint") await state(observer, [750, 775], 2, [1, 1], 2);
      else await state(observer, [750, 700], 1, [1], 1);
      return blocked;
    });
  }
  for (const period of ["hourly", "daily"] as const) {
    await scenario(`two listings share the ${period} changed-price budget`, async () => {
      await seed();
      await success(observer, `insert into public.vendors (id, slug, name, claimed_by) values (${literal(secondVendor)}, 'local-fixture-2', 'Local fixture 2', ${literal(actor)});`);
      await success(observer, `
        insert into public.vendor_menus (id, vendor_id, name, price_cents)
        values (${literal(id(3))}, ${literal(secondVendor)}, ${literal(itemName(3))}, 700);
      `);
      await success(observer, "update public.census_calls set n = 0;");
      const prefilled = period === "hourly" ? 498 : 1998;
      const receiptCounts = Array.from({ length: Math.ceil(prefilled / 80) }, (_, n) => Math.min(80, prefilled - n * 80));
      await success(observer, `
        insert into public.import_receipts (actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, created_at, expires_at)
        select ${literal(actor)}, ${literal(vendor)}, 'fixture-budget-history-' || n, repeat('a', 64), '{}',
          n_prices, ${period === "hourly" ? "now()" : "now() - interval '2 hours'"}, now() + interval '1 day'
        from unnest(array[${receiptCounts.join(", ")}]) with ordinality as prices(n_prices, n);
      `);
      await first.use("service_role");
      await second.use("service_role");
      await success(first, "begin;");
      imported(await first.run(request("fixture-budget-winner", [change(1, 700, 750), change(2, 700, 775)])), [750, 775]);
      const { result, blocked } = await compete(request("fixture-budget-contender", [change(3, 700, 780)], actor, secondVendor));
      assert.equal(blocked.type, "advisory");
      rejected(result, "P0001", /Wait a bit/);
      await state(observer, [750, 775, 700], 1, [...receiptCounts, 2].sort((a, b) => a - b), 1);
      return blocked;
    });
  }
  await scenario("ownership transfer → former owner's queued import", async () => {
    await seed();
    await first.use("postgres");
    await second.use("service_role");
    await success(first, "begin;");
    await success(first, transfer);
    const { result, blocked } = await compete(request());
    rejected(result, "42501", /not allowed/);
    await state(observer, [700, 700], 0, [], 0, other);
    imported(await second.run(request("fixture-new-owner-0001", [change(1, 700, 750)], other)), [750]);
    await state(observer, [750, 700], 1, [1], 1, other);
    return blocked;
  });
  await scenario("import → ownership transfer; former owner cannot replay", async () => {
    await seed();
    await first.use("service_role");
    await second.use("postgres");
    await success(first, "begin;");
    imported(await first.run(request()), [750]);
    const { result, blocked } = await compete(transfer);
    ok(result);
    await first.use("service_role");
    rejected(await first.run(request()), "42501", /not allowed/);
    await state(observer, [750, 700], 1, [1], 1, other);
    return blocked;
  });
  await scenario("rolled-back import → waiting same-key retry commits once", async () => {
    await seed();
    const batch = request("fixture-rollback-0001", [change(1, 700, 750), change(2, 700, 775)]);
    await first.use("postgres");
    await success(first, "begin;");
    await success(first, "set local role service_role;");
    await success(first, "set local request.jwt.claim.role = 'service_role';");
    imported(await first.run(batch), [750, 775]);
    await success(first, "reset role;");
    await state(first, [750, 775], 1, [2], 1);
    await state(observer, [700, 700], 0, [], 0);
    await second.use("service_role");
    const { result, blocked } = await compete(batch, "rollback");
    imported(result, [750, 775]);
    await state(observer, [750, 775], 1, [2], 1);
    return blocked;
  });

  // Fail after INSERT so the imported prices, charge, and receipt all existed in the failed statement.
  await success(observer, `
    create function public.fixture_fail_import_receipt()
    returns trigger language plpgsql as $fixture$
    begin
      if current_setting('fixture.fail_import_receipt', true) = 'on' then
        if (select count(*) from public.vendor_menus where price_cents in (750, 775)) <> 2
          or (select count(*) from public.mail_sends where kind = 'owner_save') <> 30
          or (select count(*) from public.import_receipts where id = new.id) <> 1 then
          raise exception 'receipt fault was not reached after both prices, charge, and receipt';
        end if;
        raise exception 'fixture forced receipt failure' using errcode = 'PZ001';
      end if;
      return new;
    end
    $fixture$;
  `);
  await success(observer, `
    create trigger fixture_fail_import_receipt after insert on public.import_receipts
    for each row execute function public.fixture_fail_import_receipt();
  `);
  await seed();
  await success(observer, `insert into public.mail_sends (kind, key_hash) select 'owner_save', ${literal(ownerKey(actor))} from generate_series(1, 29);`);
  await second.use("service_role");
  await success(second, "set fixture.fail_import_receipt = 'on';");
  const batch = request("fixture-receipt-failure", [change(1, 700, 750), change(2, 700, 775)]);
  rejected(await second.run(batch), "PZ001", /fixture forced receipt failure/);
  await state(observer, [700, 700], 29, [], 0);
  await success(second, "set fixture.fail_import_receipt = 'off';");
  imported(await second.run(batch), [750, 775]);
  rejected(await second.run(request("fixture-quota-full-0001", [change(1, 750, 790)])), "P0001", /Wait a bit/);
  await state(observer, [750, 775], 30, [2], 1);
  console.log("PASS receipt failure rolls back both prices, receipt, census, and the final quota slot");

  const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]!.toFixed(2);
  const loggedWaits = () => [...readFileSync(log, "utf8").matchAll(/process (\d+) acquired [^\n]+ after ([\d.]+) ms/g)]
    .filter((entry) => Number(entry[1]) === second.pid)
    .map((entry) => Number(entry[2]));

  await first.use("postgres");
  await second.use("service_role");
  const warmups = 3;
  for (const rows of [1, 80]) {
    const solo: number[] = [];
    const contended: number[] = [];
    let offset = 0;
    const range = (from: number, to: number) => Array.from({ length: rows }, (_, n) => change(n + 1, from, to));
    const soloSql = request("fixture-profile-solo", range(700, 750));
    const waitSql = request("fixture-profile-wait", range(750, 775));
    for (let n = 0; n < samples + warmups; n++) {
      if (n === warmups) offset = loggedWaits().length;
      await seed(rows);
      const baseline = await second.run(soloSql);
      imported(baseline, Array<number>(rows).fill(750));
      await success(first, "begin;");
      await success(first, `select 1 from public.vendors where id = ${literal(vendor)} for update;`);
      const { result, blocked } = await compete(waitSql, "commit", holdMs);
      assert.equal(blocked.type, "transactionid", "profile should measure only the holder's vendor-row lock");
      imported(result, Array<number>(rows).fill(775));
      await state(observer, Array<number>(rows).fill(775), 2, [rows, rows], 2);
      if (n >= warmups) {
        solo.push(baseline.ms);
        contended.push(result.ms);
      }
    }
    const waits = loggedWaits().slice(offset);
    assert.equal(waits.length, samples, "expected exactly one server-logged lock acquisition per contended sample");
    console.log(`${rows} row(s): n=${samples} each, p95 uncontended=${p95(solo)} ms, contended=${p95(contended)} ms, PostgreSQL lock wait=${p95(waits)} ms`);
  }
  console.log(`Synthetic profile only: ${warmups} warmups per size, one vendor, one observer, two workers; the holder waits ~${holdMs} ms after observing contention.`);
  console.log("Client duration includes local psql framing, SQL and commit; lock duration is from PostgreSQL logs. No network, PostgREST, real Auth, production triggers/schema/data, or load capacity estimate.");
}

try {
  await run();
} finally {
  cleanup();
}
