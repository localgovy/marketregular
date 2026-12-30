/**
 * Refuses to start unless the environment is a sandbox.
 *   node --env-file=.env.sandbox scripts/web-cart-sandbox-rehearsal.mjs
 */
import { readFileSync } from "node:fs";

function envValue(text, name) {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    if (trimmed.slice(0, index) !== name) continue;
    return trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return "";
}

const key = process.env.STRIPE_SECRET_KEY ?? "";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
let liveUrl = "";
try {
  liveUrl = envValue(readFileSync(".env.local", "utf8"), "NEXT_PUBLIC_SUPABASE_URL");
} catch {
  liveUrl = "";
}

if (!key.startsWith("sk_test_")) {
  console.error("Refusing to rehearse unless the Stripe key starts with sk_test_.");
  process.exit(1);
}
if (!url) {
  console.error("Set the sandbox Supabase URL before rehearsing.");
  process.exit(1);
}
if (liveUrl && url === liveUrl) {
  console.error("Refusing to rehearse against the production database in .env.local.");
  process.exit(1);
}

console.log("Sandbox guards passed. Run the 17 cases in the plan against this environment.");
console.log("Needed: a separate Supabase project, two test vendor accounts, and the Stripe CLI.");
