import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { supabaseApiKeyHeaders } from "../src/lib/supabase/api-key-headers.ts";
import {
  DATA_API_GATE_HEADER,
  dataApiGateHeaders,
} from "../src/lib/supabase/data-api-gate.ts";

const migration = new URL(
  "../supabase/migrations/20261113193000_service_role_data_api_gate.sql",
  import.meta.url,
);

test("service client sends the gate only when a server secret is set", () => {
  const previous = process.env.MARKETREGULAR_DATA_API_GATE;
  try {
    delete process.env.MARKETREGULAR_DATA_API_GATE;
    assert.deepEqual(dataApiGateHeaders(), {});
    process.env.MARKETREGULAR_DATA_API_GATE = "too-short";
    assert.deepEqual(dataApiGateHeaders(), {});
    const gate = "a".repeat(64);
    process.env.MARKETREGULAR_DATA_API_GATE = `  ${gate}  `;
    assert.deepEqual(dataApiGateHeaders(), { [DATA_API_GATE_HEADER]: gate });
  } finally {
    if (previous === undefined) delete process.env.MARKETREGULAR_DATA_API_GATE;
    else process.env.MARKETREGULAR_DATA_API_GATE = previous;
  }
});

test("signed-in market editors can save which sections they keep", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261124175227_market_portal_opt_outs.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /'save_owned_maintenance_opt_outs'/);
  assert.match(sql, /maintenance_opt_outs/);
  assert.doesNotMatch(sql, /if auth\.role\(\) = 'service_role' then\s+return;/);
});

test("the portal signup RPC passes the Data API gate only as an authenticated user", async () => {
  const db = new PGlite();
  try {
    const previous = readFileSync(
      new URL("../supabase/migrations/20261124175227_market_portal_opt_outs.sql", import.meta.url),
      "utf8",
    );
    const upgrade = readFileSync(
      new URL("../supabase/migrations/20261205154758_allow_portal_signup_rpc.sql", import.meta.url),
      "utf8",
    );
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
      ${previous.slice(previous.indexOf("create or replace function public.reject_postgis_data_api()"))}
    `);
    async function check(role: string, rpc: string) {
      await db.query("select set_config('request.jwt.claim.role', $1, false), set_config('request.path', $2, false)", [role, `/rpc/${rpc}`]);
      return db.query("select public.reject_postgis_data_api()");
    }

    await assert.rejects(() => check("authenticated", "insert_portal_application"), { code: "42501" });
    await db.exec(upgrade);
    await db.exec(upgrade);
    await check("authenticated", "insert_portal_application");
    await check("authenticated", "stamp_onboarded_at");
    await assert.rejects(() => check("anon", "insert_portal_application"), { code: "42501" });
    await assert.rejects(() => check("authenticated", "assign_vendor_listing"), { code: "42501" });

    const invites = readFileSync(
      new URL("../supabase/migrations/20261207200000_vendor_invites.sql", import.meta.url),
      "utf8",
    );
    const allowlist = invites.slice(invites.indexOf("do $migration$"), invites.indexOf("notify pgrst"));
    await db.exec(allowlist);
    await check("authenticated", "search_vendors_for_market");
    await check("authenticated", "send_market_vendor_invite");
    await check("authenticated", "vendor_invite_inbox");
    await assert.rejects(() => check("anon", "send_market_vendor_invite"), { code: "42501" });
    await assert.rejects(() => check("authenticated", "assign_vendor_listing"), { code: "42501" });
  } finally {
    await db.close();
  }
});

test("service role no longer skips the data api allowlist", () => {
  const sql = readFileSync(migration, "utf8");
  const admin = readFileSync(new URL("../src/lib/supabase/admin.ts", import.meta.url), "utf8");
  assert.match(sql, /x-marketregular-gate/);
  assert.match(sql, /private\.data_api_gate/);
  assert.match(sql, /not allowed/);
  assert.doesNotMatch(sql, /if auth\.role\(\) = 'service_role' then\s+return;/);
  assert.match(admin, /dataApiGateHeaders\(\)/);
});

test("new api keys are not sent as bearer tokens", () => {
  assert.deepEqual(supabaseApiKeyHeaders("sb_publishable_example"), {
    apikey: "sb_publishable_example",
  });
  assert.deepEqual(supabaseApiKeyHeaders("sb_secret_example"), {
    apikey: "sb_secret_example",
  });
  assert.deepEqual(supabaseApiKeyHeaders("eyJhbGciOiJlegacy"), {
    apikey: "eyJhbGciOiJlegacy",
    Authorization: "Bearer eyJhbGciOiJlegacy",
  });
});
