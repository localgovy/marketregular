import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import Stripe from "stripe";
import { getStripe } from "../src/lib/stripe.ts";

const stripeRoute = import.meta.resolve("../src/app/api/stripe/webhook/route.ts");
const sweepRoute = import.meta.resolve("../src/app/api/orders/sweep/route.ts");
const appRoutes = new Set([
  import.meta.resolve("../src/app/api/app/checkout/route.ts"),
  import.meta.resolve("../src/app/api/app/purchases/[id]/confirm/route.ts"),
  import.meta.resolve("../src/app/api/app/charges/[id]/cancel/route.ts"),
]);

let webhook: typeof import("../src/app/api/stripe/webhook/route.ts");
let sweep: typeof import("../src/app/api/orders/sweep/route.ts");
let checkout: typeof import("../src/app/api/app/checkout/route.ts");
let confirm: typeof import("../src/app/api/app/purchases/[id]/confirm/route.ts");
let cancel: typeof import("../src/app/api/app/charges/[id]/cancel/route.ts");

const platformSecret = "fixture-platform-signing-secret";
const connectSecret = "fixture-connect-signing-secret";
const fixtureKey = ["rk", "test", "fixture"].join("_");
const signer = new Stripe(fixtureKey);
const cronSecret = "fixture-cron-secret";
const env = {
  STRIPE_SECRET_KEY: fixtureKey,
  STRIPE_WEBHOOK_SECRET: platformSecret,
  STRIPE_CONNECT_WEBHOOK_SECRET: connectSecret,
  CRON_SECRET: cronSecret,
};
const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
const calls: unknown[][] = [];
let failRefund = false;
let failSweep = false;

// Exercise the real Next route exports and signature verifier. Only stub the
// route's I/O handlers; native Node needs the explicit suffix for Next's entry.
before(async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const { parentURL } = context;
      if (specifier === "next/server") return nextResolve("next/server.js", context);
      if (
        (parentURL === stripeRoute &&
          (specifier === "@/lib/stall-payments" || specifier === "@/lib/app-cart-payments")) ||
        (parentURL === sweepRoute &&
          (specifier === "@/lib/stall-payments" || specifier === "@/lib/ops-mail")) ||
        (parentURL && appRoutes.has(parentURL) &&
          (specifier === "@/lib/app-auth" || specifier === "@/lib/app-checkout"))
      ) {
        return { url: import.meta.url, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    [webhook, sweep, checkout, confirm, cancel] = await Promise.all([
      import("../src/app/api/stripe/webhook/route.ts"),
      import("../src/app/api/orders/sweep/route.ts"),
      import("../src/app/api/app/checkout/route.ts"),
      import("../src/app/api/app/purchases/[id]/confirm/route.ts"),
      import("../src/app/api/app/charges/[id]/cancel/route.ts"),
    ]);
  } finally {
    hooks.deregister();
  }
});

beforeEach(() => {
  Object.assign(process.env, env);
  calls.length = 0;
  failRefund = false;
  failSweep = false;
});

after(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function observed(name: string) {
  return async (...args: unknown[]) => {
    calls.push([name, ...args]);
  };
}

export const recordStallCheckout = observed("stall checkout");
export const recordStallCartCheckout = observed("cart checkout");
export const recordPlatformFee = observed("platform fee");
export const expireStallCheckout = observed("expire stall checkout");
export const expireStallCartCheckout = observed("expire cart checkout");
export const applyStallRefund = observed("charge refund");
export const applyOpenDispute = observed("open dispute");
export const applyClosedDispute = observed("closed dispute");
export const syncAccountEvent = observed("account sync");
export const sendStripeKeyAlert = observed("key alert");

export async function applyRefundUpdate(...args: unknown[]) {
  calls.push(["refund update", ...args]);
  if (failRefund) throw new Error("temporary fixture failure");
}

export async function sweepOrderDeadlines() {
  calls.push(["deadline sweep"]);
  if (failSweep) throw new Error("database fixture failure");
}

export function userFromAppRequest() {
  assert.fail("Closed app checkout must not authenticate");
}

export function startAppCheckout() {
  assert.fail("Closed app checkout must not create a checkout");
}

export function confirmAppCharge() {
  assert.fail("Closed app checkout must not confirm a charge");
}

export function cancelAppCharge() {
  assert.fail("Closed app checkout must not cancel a charge");
}

function snapshot(type: Stripe.Event.Type, object: unknown, account?: string, livemode = false) {
  return {
    id: "evt_fixture",
    object: "event",
    type,
    account,
    livemode,
    data: { object },
  };
}

function signedRequest(event: unknown, secret = connectSecret, bodyOverride?: string) {
  const payload = JSON.stringify(event);
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret });
  return new Request("https://test.invalid/api/stripe/webhook", {
    method: "POST",
    body: bodyOverride ?? payload,
    headers: { "stripe-signature": signature },
  });
}

async function assertResponse(response: Response, status: number, body: unknown) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), body);
}

test("signed refund deliveries preserve the object and connected account", async () => {
  const account = "acct_fixture";
  const charge = { id: "ch_fixture", object: "charge", amount_refunded: 400 };
  await assertResponse(
    await webhook.POST(signedRequest(snapshot("charge.refunded", charge, account))),
    200,
    { received: true },
  );
  const expected: unknown[][] = [["charge refund", charge, account]];
  const updates = [
    { type: "charge.refund.updated", status: "canceled", account, secret: connectSecret },
    { type: "refund.updated", status: "succeeded", account, secret: connectSecret },
    { type: "refund.failed", status: "failed", account, secret: connectSecret },
    { type: "refund.updated", status: "pending", account: undefined, secret: platformSecret },
  ] as const;
  for (const { type, status, account, secret } of updates) {
    const refund = { id: "re_fixture", object: "refund", status, charge: charge.id };
    await assertResponse(
      await webhook.POST(signedRequest(snapshot(type, refund, account), secret)),
      200,
      { received: true },
    );
    expected.push(["refund update", refund, account ?? null]);
  }
  assert.deepEqual(calls, expected);
});

test("signed checkout and dispute events reach the web and cart payment handlers", async () => {
  const account = "acct_fixture";
  const session = { id: "cs_fixture", object: "checkout.session", payment_status: "paid" };
  const dispute = { id: "dp_fixture", object: "dispute" };
  const expected: unknown[][] = [];
  for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded"] as const) {
    await assertResponse(await webhook.POST(signedRequest(snapshot(type, session, account))), 200, {
      received: true,
    });
    expected.push(
      ["stall checkout", session, account],
      ["cart checkout", session, account],
      ["platform fee", session, account],
    );
  }
  for (const type of ["checkout.session.expired", "checkout.session.async_payment_failed"] as const) {
    await assertResponse(await webhook.POST(signedRequest(snapshot(type, session, account))), 200, {
      received: true,
    });
    expected.push(["expire stall checkout", session], ["expire cart checkout", session]);
  }
  for (const type of ["charge.dispute.created", "charge.dispute.funds_withdrawn", "charge.dispute.closed"] as const) {
    await assertResponse(await webhook.POST(signedRequest(snapshot(type, dispute, account))), 200, {
      received: true,
    });
    expected.push([type === "charge.dispute.closed" ? "closed dispute" : "open dispute", dispute, account]);
  }
  assert.deepEqual(calls, expected);
});

test("signed snapshot and thin events refresh the right connected account", async () => {
  const account = "acct_fixture";
  const deliveries = [
    snapshot("account.updated", { id: account, object: "account" }),
    snapshot("capability.updated", { id: "card_payments", object: "capability", account }),
    {
      id: "evt_thin_fixture",
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      livemode: false,
      related_object: { id: account, type: "v2.core.account" },
    },
  ];
  for (const event of deliveries) {
    await assertResponse(await webhook.POST(signedRequest(event)), 200, { received: true });
  }
  assert.deepEqual(calls, deliveries.map(() => ["account sync", account]));
});

test("unsigned, tampered, and wrong-mode deliveries never reach payment handlers", async () => {
  const refund = { id: "re_fixture", object: "refund", status: "failed" };
  const delivery = snapshot("refund.failed", refund, "acct_fixture");
  await assertResponse(
    await webhook.POST(
      new Request("https://test.invalid/api/stripe/webhook", {
        method: "POST",
        body: JSON.stringify(delivery),
      }),
    ),
    400,
    { error: "Missing signature." },
  );
  await assertResponse(
    await webhook.POST(signedRequest(delivery, connectSecret, `${JSON.stringify(delivery)} `)),
    400,
    { error: "Invalid signature." },
  );
  await assertResponse(
    await webhook.POST(signedRequest(snapshot("refund.failed", refund, "acct_fixture", true))),
    500,
    { error: "Mode mismatch." },
  );
  assert.deepEqual(calls, []);
});

test("a refund handler failure leaves the signed webhook retryable", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const refund = { id: "re_fixture", object: "refund", status: "failed" };
  failRefund = true;
  await assertResponse(
    await webhook.POST(signedRequest(snapshot("refund.failed", refund, "acct_fixture"))),
    500,
    { error: "Could not record that event." },
  );
  assert.deepEqual(calls, [["refund update", refund, "acct_fixture"]]);
  assert.deepEqual(log.mock.calls[0]?.arguments, ["stripe webhook", "refund.failed", "temporary fixture failure"]);
});

function sweepRequest(authorization: string = `Bearer ${cronSecret}`) {
  return new Request("https://test.invalid/api/orders/sweep", { headers: { authorization } });
}

test("cron requires its bearer secret before running payment work", async () => {
  delete process.env.CRON_SECRET;
  await assertResponse(await sweep.GET(sweepRequest()), 500, { error: "Not configured." });
  process.env.CRON_SECRET = cronSecret;
  await assertResponse(await sweep.GET(sweepRequest("Bearer wrong")), 401, { error: "Not allowed." });
  assert.deepEqual(calls, []);
});

test("cron reports sweep failures without exposing the underlying error", async (t) => {
  t.mock.method(getStripe()!.balance, "retrieve", async () => ({}));
  const log = t.mock.method(console, "error", () => {});
  await assertResponse(await sweep.GET(sweepRequest()), 200, { ok: true });
  failSweep = true;
  await assertResponse(await sweep.GET(sweepRequest()), 500, { error: "Could not sweep orders." });
  assert.deepEqual(calls, [["deadline sweep"], ["deadline sweep"]]);
  assert.deepEqual(log.mock.calls[0]?.arguments, ["order deadline sweep", "database fixture failure"]);
});

test("cron still alerts on a key problem and reports either failure", async (t) => {
  t.mock.method(console, "error", () => {});
  delete process.env.STRIPE_SECRET_KEY;
  await assertResponse(await sweep.GET(sweepRequest()), 503, { error: "Stripe key problem." });
  failSweep = true;
  await assertResponse(await sweep.GET(sweepRequest()), 500, { error: "Could not sweep orders." });
  assert.deepEqual(calls, [
    ["key alert", "missing"],
    ["deadline sweep"],
    ["key alert", "missing"],
    ["deadline sweep"],
  ]);
});

test("all three app payment routes stay closed before auth or body parsing", async () => {
  const cases = [
    ["/api/app/checkout", checkout.POST, checkout.OPTIONS],
    ["/api/app/purchases/purchase_fixture/confirm", confirm.POST, confirm.OPTIONS],
    ["/api/app/charges/charge_fixture/cancel", cancel.POST, cancel.OPTIONS],
  ] as const;
  for (const [path, post, options] of cases) {
    const request = new Request(`https://test.invalid${path}`, {
      method: "POST",
      body: "{invalid",
      headers: { authorization: "Bearer fixture" },
    });
    const response = await post(request, {
      get params(): Promise<{ id: string }> {
        assert.fail("Closed app checkout must not read route params");
      },
    });
    await assertResponse(response, 503, { error: "Checkout is not open in the app yet." });
    assert.equal(request.bodyUsed, false);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const preflight = options();
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /\bPOST\b/);
  }
});
