import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAIL_LIMITS } from "../src/lib/mail-limit.ts";

const onboarding = readFileSync(new URL("../src/app/actions/onboarding.ts", import.meta.url), "utf8");
const mailLimit = readFileSync(new URL("../src/lib/mail-limit.ts", import.meta.url), "utf8");
const steps = readFileSync(new URL("../src/components/onboarding-steps.tsx", import.meta.url), "utf8");
const migrations = fileURLToPath(new URL("../supabase/migrations", import.meta.url));

function usernameAvailableBody() {
  const start = onboarding.indexOf("export async function usernameAvailable");
  const end = onboarding.indexOf("export async function completeOnboarding");
  assert.ok(start >= 0 && end > start);
  return onboarding.slice(start, end);
}

test("handle checks take their own slot, not the catalog slot shared with browsing", () => {
  const body = usernameAvailableBody();
  assert.equal(body.includes("takeCatalogSlot"), false);
  assert.match(body, /takeHandleSlot/);
  assert.match(mailLimit, /export async function takeHandleSlot/);
  assert.match(mailLimit, /"handle"/);
});

test("a handle-check limit tells the user to wait instead of a generic failure", () => {
  const body = usernameAvailableBody();
  assert.match(body, /Too many handle checks/);
  assert.equal(body.includes('takeCatalogSlot()) return { available: false as const, error: "Wait a bit'), false);
  assert.match(steps, /Too many handle checks|Could not check/);
});

test("handle limits stay above a person typing and retrying a few handles", () => {
  assert.ok(MAIL_LIMITS.handle.hour >= 60);
  assert.ok(MAIL_LIMITS.handle.day >= MAIL_LIMITS.handle.hour);
  assert.notEqual(MAIL_LIMITS.handle.hour, MAIL_LIMITS.catalog.hour);
});

test("the newest Data API gate lets a signed-in user call username_is_taken", () => {
  const files = readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const hits = files.filter((name) =>
    readFileSync(join(migrations, name), "utf8").includes("username_is_taken"),
  );
  assert.ok(hits.length > 0, "a migration must mention username_is_taken");
  const allowlist = hits.find((name) =>
    readFileSync(join(migrations, name), "utf8").includes("reject_postgis_data_api"),
  );
  assert.ok(allowlist, "a migration must add username_is_taken to the Data API gate");
  const sql = readFileSync(join(migrations, allowlist ?? ""), "utf8");
  assert.match(sql, /username_is_taken/);
});
