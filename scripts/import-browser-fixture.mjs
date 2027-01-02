#!/usr/bin/env node
// Loopback-only Supabase HTTP fixture. Never loads dotenv or forwards requests.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "54329" },
    "app-port": { type: "string", default: "3035" },
    env: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log(`Smart Import browser smoke (synthetic only)

  node scripts/import-browser-fixture.mjs [--port 54329] [--app-port 3035]

In a disposable copy of the current sources with no .env files or inherited
service credentials, run the fixture in one terminal. In another, configure
the same loopback ports for both the production build and Next start:

  eval "$(node scripts/import-browser-fixture.mjs --env)"
  npm run build
  npm run start -- --hostname 127.0.0.1 --port 3035

Use the same --port/--app-port arguments for --env if overriding defaults, and
pass the chosen app port to Next start. Keep build and runtime egress confined
to loopback and supply local font responses; the fixture serves Supabase only.
Do not reuse a build compiled with a hosted NEXT_PUBLIC_SUPABASE_URL. The real
editor dialog must target /owner-import; production intentionally blocks /preview/*.

In a fresh test browser context, open http://127.0.0.1:54329/__fixture/session
to install the synthetic SSR cookie, then use the vendor/market URLs in the JSON.
Cookies are scoped to the hostname, not the port: use 127.0.0.1 for both URLs.
Alternatively GET /__fixture from the runner and call context.addCookies with
its cookie array before loading either editor. Do not copy any real session.

Use the fixture JSON's sheets.vendorPaste for a vendor paste check (expect
700→750 and 1100→1200 cents). After the first receipt, reopen the desk with
sheets.vendorCsv for the second save (expect 750→800 and 1200→1250). Use
sheets.marketCsv in the Market Vendors view and choose Everyone who applied;
the pending row must not count as confirmed, and there is no Apply. For file
upload, pass the filename and text as an in-memory CSV buffer or save
the supplied text to a temporary file.

For lost acknowledgement, POST /__fixture/lose-next-commit before the second
Apply: the mock will persist the write and close the RPC connection before
sending its response. To lose the browser response specifically, instead
intercept only the next /api/owner-import/commit, await route.fetch() and
confirm success, then route.abort(); do not arm both failure methods.
GET /__fixture/state shows prices, committed keys, and RPC/receipt bodies.
POST /__fixture/reset resets prices, captured calls, and loss mode.

At 390px, use Tab/Enter through open, check, confirm and close; verify focus
returns to the editor trigger. Capture browser requests from the whole context
(including the iframe), recording attempted external URLs and aborting every
origin except the two fixture origins before transmission. Inspect preview JSON
for vendorId/requestKey and items (id, revision, priceCents, confirmExtreme).
Commit adds proof; receipt has only vendorId/requestKey, matching the lost
commit. No sheet strings, private markers or analytics requests should leave
the editor/desk. Check for attempted gtag, Vercel Insights or analytics collect
requests; an unrelated page such as /privacy can be a positive control.
Do not disable CSP: it may block the shell's direct browser-to-Supabase calls
on a second origin; the editor's server-side loaders and same-origin import
API do not depend on those shell calls.

This is a browser/HTTP smoke, not an Auth, RLS or SQL migration test.`);
  process.exit(0);
}

function readPort(value) {
  if (!/^[0-9]{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error("Ports must be integers from 1 to 65535.");
  }
  return Number(value);
}

const host = "127.0.0.1";
const port = readPort(values.port);
const appPort = readPort(values["app-port"]);
if (port === appPort) throw new Error("The fixture and Next need different ports.");
const origin = `http://${host}:${port}`;
const appOrigin = `http://${host}:${appPort}`;
const anonKey = "sb_publishable_owner_import_browser_fixture_only";
const serviceKey = "sb_secret_owner_import_browser_fixture_only";
const ownerId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1";
const vendorId = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const marketId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

if (values.env) {
  for (const [name, value] of Object.entries({
    NEXT_PUBLIC_SUPABASE_URL: origin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_URL: origin,
    SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    MARKETREGULAR_DATA_API_GATE: "synthetic-browser-data-api-gate-only",
    OWNER_IMPORT_PREVIEW: "1",
    OWNER_IMPORT_PRICE_WRITES: "1",
    OWNER_IMPORT_COHORT: `${vendorId},${marketId}`,
    OWNER_IMPORT_PROOF_KEY: "synthetic-browser-import-proof-key-only",
    NEXT_TELEMETRY_DISABLED: "1",
  })) {
    console.log(`export ${name}='${value}'`);
  }
  process.exit(0);
}

const now = new Date();
const owner = {
  id: ownerId,
  email: "import-owner@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  created_at: now.toISOString(),
};
const profile = {
  id: ownerId,
  display_name: "Synthetic Import Owner",
  role: "vendor",
  onboarded_at: now.toISOString(),
  terms_accepted_at: now.toISOString(),
};
const accessToken = `synthetic-fixture-only-${randomUUID()}`;
const session = {
  access_token: accessToken,
  refresh_token: `synthetic-fixture-only-${randomUUID()}`,
  expires_at: Math.floor(now.getTime() / 1000) + 86_400,
  expires_in: 86_400,
  token_type: "bearer",
  user: owner,
};
// @supabase/supabase-js uses the first hostname segment, not the whole IP.
const cookieName = `sb-${host.split(".")[0]}-auth-token`;
const cookieValue = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;

const vendor = { id: vendorId, slug: "smoke-cedar-orchard", name: "Cedar Orchard", status: "published", claimed_by: ownerId };
const market = {
  id: marketId, slug: "smoke-east-market", name: "East Market", status: "published",
  address: "100 Example Street", city: "Toronto", province: "ON", email: "market@example.invalid",
};
const saturday = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", weekday: 6, opens_at: "09:00", closes_at: "13:00" };
const roster = [
  { vendor_id: vendorId, vendor_name: vendor.name, vendor_slug: vendor.slug, stall: "A1", days: [6], claimed: true },
  { vendor_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", vendor_name: "Lake Bakery", vendor_slug: "smoke-lake-bakery", stall: "B2", days: [6] },
];
const initialMenu = [
  { id: "dddddddd-dddd-4ddd-8ddd-dddddddddd12", name: "Honey 250 g", price_cents: 700 },
  { id: "dddddddd-dddd-4ddd-8ddd-dddddddddd13", name: "Honey 500 g", price_cents: 1100 },
].map((row) => ({ ...row, vendor_id: vendorId, for_sale: false, contains_alcohol: false, product_category: null }));

const details = {
  appOrigin,
  vendorUrl: `${appOrigin}/vendor/${vendorId}?view=products`,
  marketUrl: `${appOrigin}/market/${marketId}?view=vendors`,
  cookie: [
    { url: appOrigin, name: cookieName, value: cookieValue, sameSite: "Lax" },
    { url: appOrigin, name: "mr-signed-in", value: "1", sameSite: "Lax" },
  ],
  sheets: {
    vendorPaste: "Product name\tRetail price CAD\tWholesale\nHoney 250 g\t$7.50\tSMOKE_PRIVATE_WHOLESALE\nHoney 500 g\t$12.00\t$6.00",
    vendorCsv: {
      filename: "synthetic-prices.csv",
      text: "Product name,Retail price CAD,Email\nHoney 250 g,$8.00,smoke-private-price@example.invalid\nHoney 500 g,$12.50,\n",
    },
    marketCsv: {
      filename: "synthetic-roster.csv",
      text: "Business name,Booth,Confirmed weekdays,Application status,Email\nCedar Orchard,007,Saturday,Approved,smoke-private-roster@example.invalid\nLake Bakery,B2,Saturday,Pending,\n",
    },
  },
};

let menu;
let receipts;
let calls;
let loseNextCommit;
function reset() {
  menu = initialMenu.map((row) => ({ ...row }));
  receipts = new Map();
  calls = [];
  loseNextCommit = false;
}
reset();

function json(res, body, status = 200) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function fault(res, status, code, message) {
  return json(res, { code, message, details: null, hint: null }, status);
}

async function readJson(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 64 * 1024) return null;
    chunks.push(chunk);
  }
  try {
    const data = bytes ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// Concurrency token matches src/lib/imports/server/hashes.ts, not a credential.
function revision(row) {
  return createHash("md5").update([
    row.id, row.name, row.price_cents ?? "", row.for_sale ? "1" : "0",
    row.contains_alcohol ? "1" : "0", row.product_category ?? "",
  ].join("\n")).digest("hex");
}

function pricedItems(ids) {
  return menu.filter((row) => ids.includes(row.id)).map((row) => ({
    id: row.id, priceCents: row.price_cents, revision: revision(row),
  }));
}

function runImportRpc(res, rpc, body, service) {
  if (!service || body.p_actor !== ownerId || body.p_vendor_id !== vendorId) {
    return fault(res, 403, "42501", "Unknown fixture owner or vendor.");
  }
  if (typeof body.p_idempotency_key !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(body.p_idempotency_key)) {
    return fault(res, 400, "P0001", "Invalid request key.");
  }
  const previous = receipts.get(body.p_idempotency_key);
  const call = { rpc, body };
  calls.push(call);
  if (rpc === "owner_import_receipt") {
    return json(res, previous
      ? { found: true, changed: previous.ids.length, items: pricedItems(previous.ids) }
      : { found: false });
  }
  if (previous) {
    if (previous.digest !== body.p_digest) return fault(res, 400, "P0001", "That import was already used.");
    return json(res, { replay: true, changed: previous.ids.length, items: pricedItems(previous.ids) });
  }
  const items = body.p_items;
  if (!Array.isArray(items) || !items.length || items.length > 80 || new Set(items.map((item) => item?.id)).size !== items.length) {
    return fault(res, 400, "P0001", "Invalid fixture items.");
  }
  const rows = items.map((item) => menu.find((row) => row.id === item?.id));
  if (rows.some((row, i) => !row || revision(row) !== items[i].revision || row.for_sale || row.contains_alcohol ||
    !Number.isInteger(items[i].priceCents) || items[i].priceCents < 1 || items[i].priceCents > 1_000_000)) {
    return fault(res, 400, "P0001", "Reload this menu and try again.");
  }
  const changed = [];
  rows.forEach((row, index) => {
    if (row.price_cents !== items[index].priceCents) changed.push(row.id);
    row.price_cents = items[index].priceCents;
  });
  if (changed.length) receipts.set(body.p_idempotency_key, { ids: changed, digest: body.p_digest });
  if (loseNextCommit && changed.length) {
    loseNextCommit = false;
    call.responseLost = true;
    return res.destroy();
  }
  return json(res, { replay: false, changed: changed.length, items: pricedItems(rows.map((row) => row.id)) });
}

const ownerRpc = {
  my_vendor_portal: () => [{
    ...vendor,
    menus: menu,
    stalls: [{
      market_id: marketId, market_slug: market.slug, market_name: market.name, market_city: market.city,
      market_address: market.address, stall: "A1", days: [6], open_days: [6], hours: [saturday],
    }],
  }],
  my_market_portal: () => [{ ...market, schedules: [saturday], stalls: roster }],
  owns_vendor: (body) => body.p_id === vendorId,
  owns_market: (body) => body.p_id === marketId,
  my_profile: () => [profile],
  vendor_invite_inbox: () => ({ invites_open: true, invites: [] }),
  listing_audience_report: () => null,
  product_search_report: () => null,
  has_owned_vendor: () => true,
  has_owned_market: () => true,
  awaiting_vendor_portal: () => false,
  awaiting_market_portal: () => false,
  is_admin: () => false,
  save_owned_menu_item: (body) => {
    const row = menu.find((item) => item.id === body.p_item_id);
    if (!row || body.p_vendor_id !== vendorId) return null;
    if (typeof body.p_expected_revision === "string" && body.p_expected_revision !== revision(row)) {
      const error = new Error("This item changed");
      error.code = "P0001";
      throw error;
    }
    if (typeof body.p_name === "string") row.name = body.p_name;
    if (typeof body.p_description === "string") row.description = body.p_description;
    if (body.p_price_cents === null || typeof body.p_price_cents === "number") row.price_cents = body.p_price_cents;
    if (typeof body.p_season === "string") row.season = body.p_season;
    return null;
  },
};

async function handle(req, res) {
  if (req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== appOrigin)) {
    return fault(res, 403, "fixture_host", "Loopback fixture only.");
  }
  const { pathname, searchParams } = new URL(req.url, origin);
  const method = req.method;
  const read = method === "GET" || method === "HEAD";
  res.setHeader("Access-Control-Allow-Origin", appOrigin);
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "content-type");
  res.setHeader("Access-Control-Expose-Headers", "content-range");
  if (method === "OPTIONS") return res.writeHead(204).end();

  if (method === "GET" && pathname === "/__fixture") return json(res, details);
  if (method === "GET" && pathname === "/__fixture/session") {
    res.setHeader("Set-Cookie", details.cookie.map(({ name, value }) => `${name}=${value}; Path=/; SameSite=Lax`));
    return json(res, details);
  }
  if (method === "GET" && pathname === "/__fixture/state") {
    return json(res, { menu, calls, commits: [...receipts.keys()], loseNextCommit });
  }
  if (method === "POST" && pathname === "/__fixture/reset") {
    reset();
    return json(res, { ok: true });
  }
  if (method === "POST" && pathname === "/__fixture/lose-next-commit") {
    loseNextCommit = true;
    return json(res, { ok: true });
  }

  const key = req.headers.apikey;
  const service = key === serviceKey;
  const signedIn = key === anonKey && req.headers.authorization === `Bearer ${accessToken}`;
  if (!service && key !== anonKey) return fault(res, 401, "fixture_key", "Unknown fixture key.");
  if (method === "GET" && pathname === "/auth/v1/user") {
    return signedIn ? json(res, owner) : fault(res, 401, "session_not_found", "Missing fixture session.");
  }

  const rpc = pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
  if (rpc && (method === "POST" || read)) {
    const body = read ? Object.fromEntries(searchParams) : await readJson(req);
    if (!body) return fault(res, 400, "fixture_json", "Expected a small JSON object.");
    if (Object.hasOwn(ownerRpc, rpc)) {
      if (!signedIn) return fault(res, 403, "42501", "Missing fixture session.");
      try {
        return json(res, ownerRpc[rpc](body));
      } catch (error) {
        return fault(res, 400, error.code ?? "P0001", error.message ?? "Fixture save failed.");
      }
    }
    if (rpc === "take_import_request" || rpc === "take_import_probe") return json(res, service && body.p_actor === ownerId);
    if (rpc === "take_mail_slot") return json(res, service);
    if (rpc === "commit_vendor_import_prices" || rpc === "owner_import_receipt") return runImportRpc(res, rpc, body, service);
    if (rpc === "menu_vendor_ids") return json(res, []);
    if (rpc === "list_products" || rpc === "search_products") {
      return json(res, menu.map((row) => ({
        menu_id: row.id,
        item_name: row.name,
        product_category: row.product_category,
        product_slug: "honey",
        price_cents: row.price_cents,
        vendor_name: vendor.name,
        vendor_slug: vendor.slug,
        vendor_id: vendorId,
        markets: [],
        image_url: null,
        description: null,
        dietary: [],
        can_buy: false,
        contains_alcohol: false,
        total_count: menu.length,
      })));
    }
  }

  const resource = pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
  if (resource && read) {
    const eq = (column, value) => searchParams.get(column) === `eq.${value}`;
    let rows = [];
    if (resource === "vendors" && service && eq("id", vendorId)) rows = [vendor];
    if (resource === "vendor_menus" && service && eq("vendor_id", vendorId)) rows = menu;
    if (resource === "profiles" && (service || signedIn) && eq("id", ownerId)) rows = [profile];
    if (resource === "published_stalls" && eq("vendor_id", vendorId)) rows = [{ vendor_id: vendorId, market_id: marketId }];
    if (resource === "published_markets" && searchParams.get("id") === `in.(${marketId})`) rows = [market];
    if (resource === "directory_census") rows = [{ markets: 1, vendors: 1, menus: menu.length, tallied_at: now.toISOString() }];
    // Unrelated build snapshot, saves, and order sweep reads see an empty dataset.
    res.setHeader("Content-Range", rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0");
    if (method === "HEAD") return res.writeHead(200).end();
    if (req.headers.accept === "application/vnd.pgrst.object+json") {
      return rows.length === 1 ? json(res, rows[0]) : fault(res, 406, "PGRST116", "No single fixture row.");
    }
    return json(res, rows);
  }

  console.warn(`Unmocked fixture request: ${method} ${pathname}`);
  return fault(res, 404, "fixture_route", "This route is not mocked.");
}

createServer((req, res) => {
  void handle(req, res).catch(() => {
    if (!res.headersSent && !res.destroyed) fault(res, 500, "fixture_error", "Fixture request failed.");
    else res.destroy();
  });
}).listen(port, host, () => {
  console.log(`Smart Import fixture: ${origin}/__fixture/session (use --help for setup and smoke steps)`);
});
