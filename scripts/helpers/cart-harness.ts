import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { restoreTestClock, startTestClock } from "./test-clock.ts";

const FILES = [
  "supabase/migrations/20261230010000_web_cart_checkout.sql",
  "supabase/migrations/20261230020000_checkout_settings.sql",
  "supabase/migrations/20261230030000_market_date_overrides.sql",
  "supabase/migrations/20261230040000_list_market_products.sql",
  "supabase/migrations/20261230050000_checkout_mail_limits.sql",
  "supabase/migrations/20261230060000_cart_order_fixes.sql",
  "supabase/migrations/20261230070000_cart_mail_outbox.sql",
];

const TABLES = new Set([
  "checkout_settings",
  "market_date_overrides",
  "market_schedules",
  "market_vendors",
  "markets",
  "menu_item_photos",
  "orders",
  "platform_fees",
  "published_markets",
  "published_menus",
  "published_vendors",
  "purchases",
  "cart_mail_jobs",
  "vendor_charges",
  "vendor_fee_overrides",
  "vendor_menus",
  "vendor_stripe_accounts",
  "vendors",
]);

const RPCS = new Set([
  "abandon_cart_payment",
  "apply_cart_refund",
  "begin_cart_payment",
  "cancel_cart_reservation",
  "claim_cart_mail",
  "claim_cart_refund",
  "claim_cart_refund_mail",
  "finish_cart_mail",
  "record_cart_mail_delivery",
  "record_cart_refund_failure",
  "confirm_cart_charge",
  "create_web_purchase",
  "expire_cart_charge",
  "list_market_products",
  "record_cart_charge_paid",
  "record_cart_fee",
  "release_cart_session",
  "release_mail_slot",
  "search_market_vendors",
  "set_cart_handover",
  "take_mail_slot",
]);

type Row = Record<string, unknown>;
type FailRule = { target: string; times: number };

export type CartHarness = {
  db: PGlite;
  client: SupabaseClient;
  stripe: StripeFake;
  mail: Array<{ kind: string; chargeHint: string; refundCents: number | null; recipient: string | null; idempotencyKey: string | null }>;
  alerts: Array<{ id: string; vendorId: string; refundId: string | null }>;
  stripeCalls: string[];
  dbRequests: string[];
  waveCount: number;
  failNext: (target: string, times?: number) => void;
  failWrite: (table: string, times?: number) => void;
  failStripe: (method: string, times?: number) => void;
  failMail: (times?: number) => void;
  loseNextCreate: () => void;
  delayStripe: (ms: number) => void;
  setRefundStatus: (status: string) => void;
  advance: (ms: number) => void;
  now: () => Date;
  close: () => Promise<void>;
};

let current: CartHarness | null = null;
let modules: CartModules | null = null;

export type CartModules = {
  vendorOrders: typeof import("../../src/lib/vendor-orders.ts");
  cartPayments: typeof import("../../src/lib/app-cart-payments.ts");
  webCart: typeof import("../../src/lib/web-cart.ts");
  offers: typeof import("../../src/lib/offers.ts");
};

function ident(name: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Bad identifier ${name}`);
  return name;
}

function columnSql(column: string) {
  const json = /^([a-z_][a-z0-9_]*)->>([a-z_][a-z0-9_]*)$/.exec(column);
  if (json) return `${ident(json[1]!)}->>'${json[2]}'`;
  return ident(column);
}

function parseFilter(raw: string): { op: string; value: string; not: boolean } {
  let text = raw;
  let not = false;
  if (text.startsWith("not.")) {
    not = true;
    text = text.slice(4);
  }
  const dot = text.indexOf(".");
  if (dot < 1) throw new Error(`Bad filter ${raw}`);
  return { op: text.slice(0, dot), value: text.slice(dot + 1), not };
}

function sqlValue(op: string, value: string, params: unknown[]) {
  if (op === "is") {
    if (value === "null") return "is null";
    if (value === "true") return "is true";
    if (value === "false") return "is false";
    throw new Error(`Bad is filter ${value}`);
  }
  if (op === "in") {
    const inner = value.startsWith("(") && value.endsWith(")") ? value.slice(1, -1) : value;
    const items = inner.length ? inner.split(",").map((item) => item.replace(/^"|"$/g, "")) : [];
    if (!items.length) return "in (null)";
    const slots = items.map((item) => {
      params.push(item);
      return `$${params.length}`;
    });
    return `in (${slots.join(", ")})`;
  }
  params.push(value);
  const slot = `$${params.length}`;
  if (op === "eq") return `= ${slot}`;
  if (op === "neq") return `<> ${slot}`;
  if (op === "gt") return `> ${slot}`;
  if (op === "gte") return `>= ${slot}`;
  if (op === "lt") return `< ${slot}`;
  if (op === "lte") return `<= ${slot}`;
  if (op === "gte") return `>= ${slot}`;
  throw new Error(`Unknown operator ${op}`);
}

function whereSql(paramsUrl: URLSearchParams, params: unknown[], alias = "") {
  const clauses: string[] = [];
  const prefix = alias ? `${alias}.` : "";
  for (const [key, raw] of paramsUrl) {
    if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(key)) continue;
    if (key === "or") {
      const inner = raw.startsWith("(") && raw.endsWith(")") ? raw.slice(1, -1) : raw;
      const parts = inner.split(",").map((part) => {
        const split = part.indexOf(".");
        const column = part.slice(0, split);
        const filter = parseFilter(part.slice(split + 1));
        const expr = `${prefix}${columnSql(column)} ${sqlValue(filter.op, filter.value, params)}`;
        return filter.not ? `not (${expr})` : expr;
      });
      clauses.push(`(${parts.join(" or ")})`);
      continue;
    }
    const column = key;
    const filter = parseFilter(raw);
    const expr = `${prefix}${columnSql(column)} ${sqlValue(filter.op, filter.value, params)}`;
    clauses.push(filter.not ? `not (${expr})` : expr);
  }
  return clauses.length ? ` where ${clauses.join(" and ")}` : "";
}

function orderSql(paramsUrl: URLSearchParams) {
  const order = paramsUrl.get("order");
  if (!order) return "";
  const parts = order.split(",").map((part) => {
    const [column, direction] = part.split(".");
    const dir = direction === "desc" ? "desc" : "asc";
    return `${columnSql(column!)} ${dir}`;
  });
  return ` order by ${parts.join(", ")}`;
}

function limitSql(paramsUrl: URLSearchParams) {
  const limit = paramsUrl.get("limit");
  return limit ? ` limit ${Number(limit)}` : "";
}

async function rowsAsJson(db: PGlite, sql: string, params: unknown[]) {
  const trimmed = sql.trimStart().toLowerCase();
  const wrapped = trimmed.startsWith("select")
    ? `select to_jsonb(found) as row from (${sql}) as found`
    : `with found as (${sql}) select to_jsonb(found) as row from found`;
  const result = await db.query<{ row: Row }>(wrapped, params);
  return result.rows.map((row) => row.row);
}

function wantsObject(headers: Headers) {
  return (headers.get("accept") ?? "").includes("application/vnd.pgrst.object+json");
}

function wantsRepresentation(headers: Headers) {
  return (headers.get("prefer") ?? "").includes("return=representation");
}

async function applySchema(db: PGlite) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema if not exists auth;
    create table auth.session (role text not null, uid uuid);
    insert into auth.session (role, uid) values ('service_role', null);
    create function auth.role() returns text language sql stable as $$ select role from auth.session $$;
    create table public.profiles (id uuid primary key);
    create table public.markets (
      id uuid primary key,
      slug text,
      name text,
      status text not null default 'published',
      address text,
      city text
    );
    create table public.vendors (
      id uuid primary key,
      slug text,
      name text,
      email text,
      phone text,
      status text not null default 'published',
      selling_approved boolean not null default true,
      claimed_by uuid
    );
    create table public.published_vendors (
      id uuid primary key,
      slug text not null,
      name text not null
    );
    create table public.published_markets (
      id uuid primary key,
      slug text not null,
      name text not null,
      address text,
      city text
    );
    create table public.published_menus (
      id uuid primary key,
      vendor_id uuid,
      name text,
      description text,
      price_cents integer,
      product_category text,
      contains_alcohol boolean not null default false,
      offer_pickup boolean not null default true,
      offer_preorder boolean not null default false,
      offer_terms text,
      can_buy boolean not null default false,
      image_url text,
      dietary text[] not null default '{}'
    );
    create table public.vendor_menus (
      id uuid primary key,
      vendor_id uuid not null,
      name text not null,
      description text,
      price_cents integer,
      dietary text[] not null default '{}',
      product_category text,
      product_slug text,
      contains_alcohol boolean not null default false,
      offer_pickup boolean not null default true,
      offer_preorder boolean not null default false,
      menu_section_order integer
    );
    create table public.menu_item_photos (
      menu_id uuid primary key,
      image_url text not null
    );
    create table public.market_vendors (
      market_id uuid not null,
      vendor_id uuid not null,
      stall text,
      days smallint[] not null default '{3}'
    );
    create table public.market_schedules (
      market_id uuid not null,
      weekday integer not null,
      opens_at text not null,
      closes_at text not null,
      season_start text,
      season_end text
    );
    create table public.vendor_stripe_accounts (
      vendor_id uuid primary key,
      stripe_account_id text not null,
      owner_user_id uuid,
      card_payments_active boolean not null default true,
      payouts_active boolean not null default true
    );
    create table public.vendor_fee_overrides (
      vendor_id uuid primary key,
      intro_bps integer,
      standard_bps integer,
      flat_cents integer,
      intro_until timestamptz
    );
    create table public.purchases (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid references public.profiles (id) on delete restrict,
      created_at timestamptz not null default now()
    );
    create table public.vendor_charges (
      id uuid primary key default gen_random_uuid(),
      purchase_id uuid not null references public.purchases (id) on delete restrict,
      vendor_id uuid not null references public.vendors (id) on delete restrict,
      status text not null default 'pending',
      subtotal_cents integer not null default 0,
      service_fee_cents integer not null default 0,
      commission_cents integer not null default 0,
      commission_bps integer not null default 400,
      flat_fee_cents integer not null default 0,
      service_fee_refunded boolean not null default false,
      stripe_account_id text,
      stripe_checkout_session_id text,
      stripe_payment_intent_id text,
      paid_at timestamptz,
      confirm_after timestamptz,
      confirm_reminded_at timestamptz,
      created_at timestamptz not null default now(),
      constraint vendor_charges_status_check
        check (status in ('pending', 'paid', 'expired', 'reserved', 'refunded', 'partially_refunded', 'cancelled'))
    );
    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      buyer_id uuid,
      vendor_id uuid not null,
      seller_user_id uuid,
      menu_item_id uuid,
      item_name text not null default 'Item',
      unit_price_cents integer not null default 100,
      quantity integer not null default 1,
      charge_cents integer not null default 100,
      fulfillment text not null default 'pickup',
      fulfillment_note text,
      pickup_name text,
      market_name text,
      market_id uuid,
      terms_snapshot text,
      buyer_email text,
      vendor_charge_id uuid,
      purchase_id uuid,
      stripe_account_id text,
      status text not null default 'pending',
      paid_at timestamptz,
      refunded_cents integer not null default 0,
      confirmed_at timestamptz,
      declined_at timestamptz,
      disputed_at timestamptz,
      ready_at timestamptz,
      picked_up_at timestamptz,
      confirm_after timestamptz,
      confirm_reminded_at timestamptz,
      pickup_starts_at timestamptz,
      pickup_ends_at timestamptz,
      refund_cause text,
      service_fee_cents integer not null default 0,
      commission_cents integer not null default 0,
      commission_bps integer not null default 400,
      flat_fee_cents integer not null default 0,
      created_at timestamptz not null default now()
    );
    create table public.platform_fees (
      vendor_id uuid not null,
      order_id uuid,
      vendor_charge_id uuid,
      percent_cents integer not null,
      flat_cents integer not null,
      service_fee_cents integer not null default 0,
      voided boolean not null default false,
      collected_on_charge boolean not null default false,
      earned_on date not null
    );
    create unique index platform_fees_vendor_charge_key
      on public.platform_fees (vendor_charge_id)
      where vendor_charge_id is not null;
    create table public.mail_sends (
      id bigint generated always as identity primary key,
      kind text not null,
      key_hash text not null,
      created_at timestamptz not null default now()
    );
    alter table public.mail_sends add constraint mail_sends_kind_check
      check (kind = any (array['claim'::text, 'invite'::text]));
  `);
  for (const file of FILES) {
    const sql = (await readFile(new URL(`../../${file}`, import.meta.url), "utf8")).replaceAll("notify pgrst, 'reload schema';", "");
    await db.exec(sql);
  }
}

class StripeFake {
  sessions = new Map<string, Stripe.Checkout.Session>();
  refunds = new Map<string, Stripe.Refund[]>();
  fees = new Map<string, { amount: number; amount_refunded: number }>();
  keys = new Map<string, { params: unknown; result: unknown }>();
  refundStatus = "succeeded";
  fail = new Map<string, number>();
  calls: string[] = [];
  loseCreate = 0;
  delayMs = 0;

  takeFail(method: string) {
    const left = this.fail.get(method) ?? 0;
    if (left < 1) return false;
    this.fail.set(method, left - 1);
    return true;
  }

  async pause() {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  remember(key: string | undefined, params: unknown, make: () => unknown) {
    if (!key) return make();
    const prior = this.keys.get(key);
    if (prior) {
      if (JSON.stringify(params) !== JSON.stringify(prior.params)) {
        throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters they were first used with."), {
          type: "idempotency_error",
          code: "idempotency_key_in_use",
        });
      }
      return structuredClone(prior.result);
    }
    const result = make();
    this.keys.set(key, { params: structuredClone(params), result: structuredClone(result) });
    return structuredClone(result);
  }

  client = {
    checkout: {
      sessions: {
        create: async (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => {
          this.calls.push("checkout.sessions.create");
          await this.pause();
          if (this.takeFail("checkout.sessions.create")) throw new Error("stripe create failed");
          const created = this.remember(options.idempotencyKey, { params, account: options.stripeAccount }, () => {
            const id = `cs_test_${this.sessions.size + 1}`;
            const total = (params.line_items ?? []).reduce(
              (sum, item) => sum + (item.quantity ?? 0) * (item.price_data?.unit_amount ?? 0),
              0,
            );
            const session = {
              id,
              url: `https://checkout.stripe.com/c/pay/${id}`,
              metadata: params.metadata ?? {},
              status: "open",
              payment_status: "unpaid",
              payment_intent: null,
              currency: "cad",
              amount_subtotal: total,
              amount_total: total,
              customer_email: params.customer_email ?? null,
              customer_details: null,
            } as unknown as Stripe.Checkout.Session;
            this.sessions.set(id, session);
            return session;
          });
          if (this.loseCreate > 0) {
            this.loseCreate -= 1;
            throw new Error("stripe create response lost");
          }
          return created;
        },
        retrieve: async (id: string) => {
          this.calls.push("checkout.sessions.retrieve");
          await this.pause();
          if (this.takeFail("checkout.sessions.retrieve")) throw new Error("stripe retrieve failed");
          const session = this.sessions.get(id);
          if (!session) throw new Error(`Unknown session ${id}`);
          return structuredClone(session);
        },
        expire: async (id: string) => {
          this.calls.push("checkout.sessions.expire");
          await this.pause();
          if (this.takeFail("checkout.sessions.expire")) throw new Error("stripe expire failed");
          const session = this.sessions.get(id);
          if (!session) throw new Error(`Unknown session ${id}`);
          if (session.status !== "open") throw Object.assign(new Error("not open"), { code: "checkout_session_not_open" });
          session.status = "expired";
          session.url = null;
          return structuredClone(session);
        },
      },
    },
    paymentIntents: {
      retrieve: async (id: string) => {
        this.calls.push("paymentIntents.retrieve");
        if (this.takeFail("paymentIntents.retrieve")) throw new Error("stripe intent failed");
        const session = [...this.sessions.values()].find((row) => row.payment_intent === id);
        if (!session || session.payment_status !== "paid") throw new Error(`Unknown intent ${id}`);
        const feeId = `fee_${id}`;
        if (!this.fees.has(feeId)) {
          const fee = (session.amount_total ?? 0) >= 1500 ? 184 : 107;
          this.fees.set(feeId, { amount: session.metadata?.fee ? Number(session.metadata.fee) : fee, amount_refunded: 0 });
        }
        return {
          id,
          application_fee_amount: this.fees.get(feeId)!.amount,
          latest_charge: {
            id: `ch_${id}`,
            payment_intent: id,
            amount: session.amount_total,
            currency: "cad",
            created: Math.floor(Date.now() / 1000),
            application_fee: feeId,
            amount_refunded: (this.refunds.get(id) ?? []).reduce((sum, refund) => sum + (refund.status === "succeeded" ? refund.amount : 0), 0),
          },
        };
      },
    },
    refunds: {
      list: ({ payment_intent }: { payment_intent: string }) => {
        this.calls.push("refunds.list");
        const rows = this.refunds.get(payment_intent) ?? [];
        return {
          async *[Symbol.asyncIterator]() {
            for (const refund of rows) yield structuredClone(refund);
          },
        };
      },
      create: async (params: Stripe.RefundCreateParams, options: Stripe.RequestOptions) => {
        this.calls.push("refunds.create");
        await this.pause();
        if (this.takeFail("refunds.create")) throw new Error("stripe refund failed");
        return this.remember(options.idempotencyKey, { params, account: options.stripeAccount }, () => {
          const intent = String(params.payment_intent);
          const session = [...this.sessions.values()].find((row) => row.payment_intent === intent);
          if (!session) throw new Error(`Unknown intent ${intent}`);
          const existing = this.refunds.get(intent) ?? [];
          const already = existing.reduce((sum, refund) => sum + (refund.status === "succeeded" || refund.status === "pending" ? refund.amount : 0), 0);
          const remaining = (session.amount_total ?? 0) - already;
          const amount = params.amount ?? remaining;
          if (amount > remaining) throw new Error("Refund is outside the charge.");
          const refund = {
            id: `re_${intent}_${existing.length + 1}`,
            amount,
            status: this.refundStatus,
            metadata: params.metadata ?? {},
            created: Math.floor(Date.now() / 1000),
            payment_intent: intent,
          } as unknown as Stripe.Refund;
          this.refunds.set(intent, [...existing, refund]);
          return refund;
        });
      },
    },
    applicationFees: {
      retrieve: async (id: string) => {
        this.calls.push("applicationFees.retrieve");
        if (this.takeFail("applicationFees.retrieve")) throw new Error("stripe fee failed");
        const fee = this.fees.get(id);
        if (!fee) throw Object.assign(new Error("missing fee"), { code: "resource_missing" });
        return { id, ...fee };
      },
      createRefund: async (id: string, params: Stripe.ApplicationFeeCreateRefundParams, options: Stripe.RequestOptions) => {
        this.calls.push("applicationFees.createRefund");
        if (this.takeFail("applicationFees.createRefund")) throw new Error("stripe fee refund failed");
        return this.remember(options.idempotencyKey, { id, params }, () => {
          const fee = this.fees.get(id);
          if (!fee) throw new Error(`Unknown fee ${id}`);
          const amount = params.amount ?? 0;
          if (fee.amount_refunded + amount > fee.amount) throw new Error("Fee refund is outside the fee.");
          fee.amount_refunded += amount;
          return { id: `fr_${id}_${fee.amount_refunded}`, amount };
        });
      },
    },
  };

  pay(sessionId: string, feeCents: number) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Unknown session ${sessionId}`);
    session.status = "complete";
    session.payment_status = "paid";
    session.payment_intent = `pi_${sessionId}`;
    session.customer_details = { email: "guest@example.test" } as Stripe.Checkout.Session.CustomerDetails;
    session.metadata = { ...(session.metadata ?? {}), fee: String(feeCents) };
    this.fees.set(`fee_pi_${sessionId}`, { amount: feeCents, amount_refunded: 0 });
    return structuredClone(session);
  }
}

let waveOpen = 0;
let waveTimer: ReturnType<typeof setTimeout> | null = null;
let harnessHooks: { deregister: () => void } | null = null;

function hookHarnessImports() {
  if (harnessHooks) return;
  const harnessUrl = import.meta.url;
  harnessHooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === "@/lib/supabase/admin" ||
        specifier === "@/lib/stripe" ||
        specifier === "@/lib/order-mail" ||
        specifier === "@/lib/ops-mail" ||
        specifier === "@/lib/stall-payments"
      ) {
        return { url: harnessUrl, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}

async function handle(harness: CartHarness, input: RequestInfo | URL, init?: RequestInit) {
  if (waveOpen === 0) harness.waveCount += 1;
  waveOpen += 1;
  if (waveTimer) clearTimeout(waveTimer);
  try {
    return await handleRequest(harness, input, init);
  } finally {
    waveOpen -= 1;
    waveTimer = setTimeout(() => {
      if (waveOpen === 0) waveTimer = null;
    }, 20);
  }
}

async function handleRequest(harness: CartHarness, input: RequestInfo | URL, init?: RequestInit) {
  await new Promise((resolve) => setTimeout(resolve, 15));
  const url = new URL(String(input));
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  harness.dbRequests.push(`${method} ${url.pathname}${url.search}`);

  if (url.pathname.startsWith("/auth/v1/admin/users/")) {
    const id = url.pathname.slice("/auth/v1/admin/users/".length);
    return Response.json({ user: { id, email: "owner@example.test" } });
  }

  const fail = (target: string) => {
    const rule = harness as CartHarness & { fails?: FailRule[] };
    const hit = rule.fails?.find((item) => (item.target === target || item.target === `${method} ${target}`) && item.times > 0);
    if (!hit) return false;
    hit.times -= 1;
    return true;
  };

  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    const name = url.pathname.slice("/rest/v1/rpc/".length);
    if (!RPCS.has(name)) throw new Error(`Unknown RPC ${name}`);
    if (fail(`rpc:${name}`) || fail(name)) {
      return Response.json({ code: "XX000", message: "Synthetic failure" }, { status: 400 });
    }
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    const keys = Object.keys(body);
    const args = keys.map((key, index) => `${ident(key)} => $${index + 1}`).join(", ");
    const values = keys.map((key) => {
      const value = body[key];
      if (Array.isArray(value)) return value;
      return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
    });
    try {
      const result = await harness.db.query<{ value: unknown }>(
        `select to_jsonb(rpc) as value from public.${ident(name)}(${args}) as rpc`,
        values,
      );
      const rows = result.rows.map((row) => row.value);
      if (rows.length === 1 && (rows[0] === null || typeof rows[0] !== "object")) return Response.json(rows[0]);
      if (rows.length === 1 && rows[0] && typeof rows[0] === "object" && !Array.isArray(rows[0]) && Object.keys(rows[0] as Row).length === 1) {
        const only = Object.values(rows[0] as Row)[0];
        if (only === null || typeof only !== "object") return Response.json(only);
      }
      return Response.json(rows);
    } catch (error) {
      return Response.json({ code: "P0001", message: error instanceof Error ? error.message : "rpc failed" }, { status: 400 });
    }
  }

  const table = url.pathname.replace(/^\/rest\/v1\//, "");
  if (!TABLES.has(table)) throw new Error(`Unknown table ${table}`);
  if (fail(table)) return Response.json({ code: "XX000", message: "Synthetic failure" }, { status: 400 });

  const select = url.searchParams.get("select") ?? "*";
  const nested = /vendor_stripe_accounts!inner\(([^)]+)\)/.exec(select);

  if (method === "GET") {
    const params: unknown[] = [];
    let sql: string;
    if (nested && table === "vendors") {
      const cols = nested[1]!.split(",").map((col) => col.trim());
      sql = `select vendors.claimed_by, vendors.status, vendors.selling_approved, jsonb_build_object(${cols.map((col) => `'${col}', vendor_stripe_accounts.${ident(col)}`).join(", ")}) as vendor_stripe_accounts
        from public.vendors join public.vendor_stripe_accounts on vendor_stripe_accounts.vendor_id = vendors.id`;
      const filters: string[] = [];
      for (const [key, raw] of url.searchParams) {
        if (["select", "order", "limit"].includes(key)) continue;
        const filter = parseFilter(raw);
        if (key.startsWith("vendor_stripe_accounts.")) {
          filters.push(`vendor_stripe_accounts.${columnSql(key.slice("vendor_stripe_accounts.".length))} ${sqlValue(filter.op, filter.value, params)}`);
        } else {
          filters.push(`vendors.${columnSql(key)} ${sqlValue(filter.op, filter.value, params)}`);
        }
      }
      if (filters.length) sql += ` where ${filters.join(" and ")}`;
    } else {
      const columns = select === "*" ? "*" : select.split(",").map((col) => columnSql(col.trim())).join(", ");
      sql = `select ${columns} from public.${ident(table)}${whereSql(url.searchParams, params)}${orderSql(url.searchParams)}${limitSql(url.searchParams)}`;
    }
    const rows = await rowsAsJson(harness.db, sql, params);
    if (wantsObject(headers)) {
      if (rows.length > 1) return Response.json({ code: "PGRST116", message: "multiple rows" }, { status: 406 });
      return Response.json(rows[0] ?? null);
    }
    return Response.json(rows);
  }

  if (method === "POST") {
    const body = JSON.parse(String(init?.body ?? "{}")) as Row | Row[];
    const rows = Array.isArray(body) ? body : [body];
    const inserted: Row[] = [];
    for (const row of rows) {
      const keys = Object.keys(row);
      const params = keys.map((key) => row[key]);
      const sql = `insert into public.${ident(table)} (${keys.map(ident).join(", ")}) values (${keys.map((_, index) => `$${index + 1}`).join(", ")}) returning *`;
      inserted.push(...await rowsAsJson(harness.db, sql, params));
    }
    return Response.json(wantsObject(headers) ? inserted[0] ?? null : inserted, { status: 201 });
  }

  if (method === "PATCH") {
    const body = JSON.parse(String(init?.body ?? "{}")) as Row;
    const keys = Object.keys(body);
    const params: unknown[] = keys.map((key) => {
      const value = body[key];
      return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
    });
    const sets = keys.map((key, index) => `${ident(key)} = $${index + 1}`).join(", ");
    const sql = `update public.${ident(table)} set ${sets}${whereSql(url.searchParams, params)} returning *`;
    const rows = await rowsAsJson(harness.db, sql, params);
    if (!wantsRepresentation(headers) && !wantsObject(headers)) return new Response(null, { status: 204 });
    if (wantsObject(headers)) return Response.json(rows[0] ?? null);
    return Response.json(rows);
  }

  throw new Error(`Unsupported ${method} ${table}`);
}

export async function openHarness(): Promise<CartHarness> {
  // Test helper, not a React hook.
  startTestClock();
  hookHarnessImports();
  process.env.ORDER_LINK_KEY = "k".repeat(32);
  process.env.STRIPE_SECRET_KEY = "sk_test_harness";
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_harness";
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.marketregular.com";
  const db = new PGlite();
  await applySchema(db);
  const stripe = new StripeFake();
  let mailFails = 0;
  const harness: CartHarness = {
    db,
    stripe,
    client: null as unknown as SupabaseClient,
    mail: [],
    alerts: [],
    stripeCalls: stripe.calls,
    dbRequests: [],
    waveCount: 0,
    failNext(target, times = 1) {
      const bag = harness as CartHarness & { fails: FailRule[] };
      bag.fails ??= [];
      bag.fails.push({ target, times });
    },
    failWrite(table, times = 1) {
      harness.failNext(`PATCH ${table}`, times);
    },
    failStripe(method, times = 1) {
      stripe.fail.set(method, times);
    },
    failMail(times = 1) {
      mailFails += times;
    },
    loseNextCreate() {
      stripe.loseCreate += 1;
    },
    delayStripe(ms) {
      stripe.delayMs = ms;
    },
    setRefundStatus(status) {
      stripe.refundStatus = status;
    },
    advance(ms) {
      mockTick(ms);
    },
    now() {
      return new Date();
    },
    async close() {
      if (current === harness) current = null;
      if (!current && harnessHooks) {
        harnessHooks.deregister();
        harnessHooks = null;
      }
      await db.close();
      restoreTestClock();
    },
  };
  (harness as CartHarness & { takeMailFail: () => boolean }).takeMailFail = () => {
    if (mailFails < 1) return false;
    mailFails -= 1;
    return true;
  };
  harness.client = createClient("https://cart-harness.invalid", "synthetic-only", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => handle(harness, input, init),
    },
  });
  current = harness;
  return harness;
}

export function createServiceClient() {
  return current?.client ?? null;
}

export function getStripe() {
  return (current?.stripe.client ?? null) as unknown as Stripe | null;
}

export function stripeChargesConfigured() {
  return Boolean(current);
}

export function stripeCheckoutRedirect(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && parsed.hostname === "checkout.stripe.com") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

export async function refreshStallCapabilities() {
  if (current && (current as CartHarness & { cardsOff?: boolean }).cardsOff) {
    return { cardPaymentsActive: false, payoutsActive: false };
  }
  return { cardPaymentsActive: true, payoutsActive: true };
}

function mockTick(ms: number) {
  mock.timers.tick(ms);
}

export function orderLetter() {
  return { subject: "Order", text: "Order", html: "<p>Order</p>" };
}

export async function deliverOrderMail(
  to: string,
  _letter: { subject: string; text: string; html: string },
  idempotencyKey?: string,
) {
  const bag = current as (CartHarness & { takeMailFail?: () => boolean; failRecipient?: string | null; mailedJobs?: Set<string> }) | null;
  if (bag?.failRecipient && bag.failRecipient === to) throw new Error("order mail failed");
  if (bag?.takeMailFail?.()) throw new Error("order mail failed");
  if (!to.includes("@")) return "invalid" as const;
  const parts = (idempotencyKey ?? "").split("/");
  let kind = "paid";
  let refundCents: number | null = null;
  let jobKey = idempotencyKey ?? to;
  if (parts[2] === "refunded") {
    refundCents = Number(parts[3]);
    jobKey = `${parts[1]}:refunded:${parts[3]}`;
    const charge = current
      ? await current.db.query<{ refund_actor: string | null; confirmed_at: string | null }>(
        "select refund_actor, confirmed_at from public.vendor_charges where id = $1",
        [parts[1]],
      )
      : { rows: [] };
    const actor = charge.rows[0]?.refund_actor;
    kind = actor === "shopper" ? "cancelled" : actor === "vendor" && !charge.rows[0]?.confirmed_at ? "declined" : actor === "platform" ? "expired" : "refunded";
  } else if (parts[1] && current) {
    const job = await current.db.query<{ kind: string; actor: string | null }>(
      "select kind, actor from public.cart_mail_jobs where id = $1",
      [parts[1]],
    );
    const row = job.rows[0];
    if (row?.kind === "refunded") {
      kind = row.actor === "shopper" ? "cancelled" : row.actor === "vendor" ? "declined" : row.actor === "platform" ? "expired" : "refunded";
    } else if (row?.kind) {
      kind = row.kind;
    }
    jobKey = parts[1];
  }
  bag!.mailedJobs ??= new Set();
  const stamp = `${jobKey}:${kind}:${refundCents ?? ""}`;
  if (!bag!.mailedJobs.has(stamp)) {
    bag!.mailedJobs.add(stamp);
    current?.mail.push({
      kind,
      chargeHint: jobKey,
      refundCents,
      recipient: to,
      idempotencyKey: idempotencyKey ?? null,
    });
  }
  return "sent" as const;
}

export async function sendOrderMail(input: {
  kind: string;
  refundCents?: number | null;
  order: { id: string; buyer_email?: string | null };
  stallEmails?: string[];
  idempotencyKey?: string | null;
}) {
  const bag = current as (CartHarness & { takeMailFail?: () => boolean }) | null;
  if (bag?.takeMailFail?.()) throw new Error("order mail failed");
  current?.mail.push({
    kind: input.kind,
    chargeHint: input.order.id,
    refundCents: input.refundCents ?? null,
    recipient: input.order.buyer_email ?? input.stallEmails?.[0] ?? null,
    idempotencyKey: input.idempotencyKey ?? null,
  });
}

export async function sendRefundFailedAlert(
  order: { id: string; vendor_id: string },
  refundId?: string,
) {
  current?.alerts.push({ id: order.id, vendorId: order.vendor_id, refundId: refundId ?? null });
  return true;
}

export async function loadCartModules() {
  if (modules) return modules;
  hookHarnessImports();
  modules = {
    vendorOrders: await import("../../src/lib/vendor-orders.ts"),
    cartPayments: await import("../../src/lib/app-cart-payments.ts"),
    webCart: await import("../../src/lib/web-cart.ts"),
    offers: await import("../../src/lib/offers.ts"),
  };
  return modules;
}

export async function seedPaidCatalog(harness: CartHarness) {
  const seller = randomUUID();
  const vendor = randomUUID();
  const market = randomUUID();
  const item = randomUUID();
  await harness.db.query("insert into public.vendors (id, slug, name, email, phone, claimed_by, status, selling_approved) values ($1, 'kind-bakery', 'Kind Bakery', 'stall@example.test', '416-555-0100', $2, 'published', true)", [vendor, seller]);
  await harness.db.query("insert into public.published_vendors (id, slug, name) values ($1, 'kind-bakery', 'Kind Bakery')", [vendor]);
  await harness.db.query("insert into public.markets (id, slug, name, status, address, city) values ($1, 'st-lawrence-market', 'St. Lawrence Market', 'published', '93 Front St E', 'Toronto')", [market]);
  await harness.db.query("insert into public.published_markets (id, slug, name, address, city) values ($1, 'st-lawrence-market', 'St. Lawrence Market', '93 Front St E', 'Toronto')", [market]);
  await harness.db.query("insert into public.market_vendors (market_id, vendor_id, days) values ($1, $2, '{3}')", [market, vendor]);
  await harness.db.query("insert into public.market_schedules (market_id, weekday, opens_at, closes_at) values ($1, 3, '09:00', '19:00')", [market]);
  await harness.db.query("insert into public.vendor_stripe_accounts (vendor_id, stripe_account_id, owner_user_id, card_payments_active) values ($1, 'acct_test', $2, true)", [vendor, seller]);
  await harness.db.query(
    "insert into public.published_menus (id, vendor_id, name, price_cents, product_category, can_buy, offer_pickup, offer_preorder) values ($1, $2, 'Sourdough', 800, 'bread-and-bakery', true, true, true)",
    [item, vendor],
  );
  await harness.db.query("update public.checkout_settings set mode = 'open' where id = true");
  return { seller, vendor, market, item };
}
