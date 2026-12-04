/**
 * Read-only check of the Stripe account behind STRIPE_SECRET_KEY.
 * Prints modes and webhook events. Never prints the key.
 *
 *   node --experimental-strip-types scripts/check-stripe-live.ts
 */
import Stripe from "stripe";

const WEBHOOK_URL = "https://www.marketregular.com/api/stripe/webhook";
const PREVIEW_VERSION = "2026-10-28.preview";
const REQUIRED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.refund.updated",
  "refund.updated",
  "refund.failed",
  "charge.dispute.created",
  "charge.dispute.funds_withdrawn",
  "charge.dispute.closed",
  "account.updated",
  "capability.updated",
];
const THIN_EVENTS = [
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[configuration.merchant].updated",
  "v2.core.account.updated",
  "v2.core.account.closed",
];

function keyMode(key: string) {
  if (key.startsWith("sk_live") || key.startsWith("rk_live")) return "live";
  if (key.startsWith("sk_test") || key.startsWith("rk_test")) return "test";
  return "unknown";
}

function missingEvents(enabled: string[]) {
  if (enabled.includes("*")) return [];
  return REQUIRED_EVENTS.filter((event) => !enabled.includes(event));
}

const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
if (!key) {
  console.error("STRIPE_SECRET_KEY is not set.");
  process.exit(1);
}

const mode = keyMode(key);
console.log(`key: ${mode}${key.startsWith("rk_") ? " restricted" : ""}`);
if (mode === "unknown") {
  console.error("Key is neither live nor test.");
  process.exit(1);
}

const stripe = new Stripe(key);
function apiFailure(error: unknown) {
  if (error instanceof Stripe.errors.StripeError) {
    return [error.type, error.statusCode, error.code].filter(Boolean).join(" ");
  }
  return "request failed";
}

await check().catch((error: unknown) => {
  console.error(`Stripe check: ${apiFailure(error)}`);
  process.exitCode = 1;
});

async function check() {
  let failed = false;

  const account = await stripe.accounts.retrieve();
  console.log(
    `platform: ${account.country ?? "unknown"} charges=${account.charges_enabled === true} payouts=${account.payouts_enabled === true} details=${account.details_submitted === true}`,
  );
  if (account.country !== "CA" || !account.charges_enabled || !account.payouts_enabled) {
    console.error("The platform must be Canadian with charges and payouts enabled.");
    failed = true;
  }

  const ours = [];
  for await (const destination of stripe.v2.core.eventDestinations.list(
    { include: ["webhook_endpoint.url"], limit: 100 },
    { apiVersion: PREVIEW_VERSION },
  )) {
    if (destination.webhook_endpoint?.url === WEBHOOK_URL) ours.push(destination);
  }
  const snapshots = ours.filter((destination) => destination.event_payload === "snapshot");
  const thin = ours.filter((destination) => destination.event_payload === "thin");
  const chargeSnapshot = snapshots.find(
    (destination) =>
      destination.status === "enabled" &&
      (destination.events_from ?? []).includes("@accounts") &&
      missingEvents(destination.enabled_events).length === 0,
  );
  if (!chargeSnapshot) {
    console.error("No enabled snapshot destination has all required connected-account events.");
    failed = true;
  }
  for (const destination of ours) {
    const missing = missingEvents(destination.enabled_events);
    console.log(
      `${destination.event_payload} ${destination.id} status=${destination.status} from=${(destination.events_from ?? []).join("|") || "unset"} missing=${destination.event_payload === "snapshot" ? missing.join(",") || "none" : "n/a"}`,
    );
  }
  const vendorThin = thin.find((destination) =>
    destination.status === "enabled" && THIN_EVENTS.every((event) => destination.enabled_events.includes(event)),
  );
  if (!vendorThin) {
    console.log(
      "No enabled thin destination has all capability events. Keep account.updated on the snapshot destination and verify the hourly sweep.",
    );
  } else if (!(vendorThin.events_from ?? []).includes("@accounts")) {
    console.log(
      "Thin events are limited to the platform account. Keep account.updated on the snapshot destination and verify the hourly sweep.",
    );
  }
  try {
    await stripe.v2.core.accounts.list({ limit: 1 }, { apiVersion: PREVIEW_VERSION });
    console.log(`preview API ${PREVIEW_VERSION}: ok`);
  } catch (error) {
    console.error(`preview API: ${apiFailure(error)}`);
    failed = true;
  }

  if (failed) process.exitCode = 1;
  else console.log("Stripe check passed.");
}
