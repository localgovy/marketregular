import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isImportAnalyticsPath, sanitizeAnalyticsUrl } from "../src/lib/analytics.ts";
import { IMPORT_DESK_PATH, IMPORT_FIXTURE_PATH } from "../src/lib/imports/paths.ts";
import { importAccess } from "../src/lib/imports/server/access.ts";
import { canCommitPrices } from "../src/lib/imports/state.ts";
import { sameOrigin } from "../src/lib/imports/server/request.ts";
import { onboardingExemptPath } from "../src/lib/onboarding.ts";

const user = "11111111-1111-4111-8111-111111111111";

test("preview and writes stay closed without the server flags and ownership", () => {
  assert.deepEqual(importAccess({
    userId: null,
    mustSetPassword: false,
    preview: true,
    writes: true,
    ownsVendor: true,
    intent: "preview",
  }).status, 401);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: true,
    preview: true,
    writes: true,
    ownsVendor: true,
    intent: "commit",
  }).ok, false);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: false,
    writes: false,
    ownsVendor: true,
    intent: "preview",
  }).status, 404);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: true,
    writes: false,
    ownsVendor: true,
    intent: "commit",
  }).status, 404);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: true,
    writes: false,
    ownsVendor: true,
    intent: "preview",
  }).ok, true);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: true,
    writes: false,
    ownsVendor: true,
    intent: "receipt",
  }).ok, true);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: true,
    writes: true,
    ownsVendor: false,
    intent: "preview",
  }).status, 404);
  assert.equal(importAccess({
    userId: user,
    mustSetPassword: false,
    preview: true,
    writes: true,
    ownsVendor: false,
    intent: "preview",
  }).error, "Not found.");
  assert.equal(canCommitPrices("market", true), false);
  assert.equal(canCommitPrices("vendor", false), false);
  assert.equal(canCommitPrices("vendor", true), true);
});

test("import and editor paths stay out of analytics", () => {
  const vendor = "https://www.marketregular.com/vendor/11111111-1111-4111-8111-111111111111?marker=secret-cell";
  assert.equal(sanitizeAnalyticsUrl(vendor), null);
  assert.equal(sanitizeAnalyticsUrl(`${IMPORT_DESK_PATH}#vendor:${user}`), null);
  assert.equal(isImportAnalyticsPath(IMPORT_FIXTURE_PATH), true);
  assert.equal(isImportAnalyticsPath("/markets"), false);
  assert.equal(sameOrigin("https://www.marketregular.com", "www.marketregular.com"), true);
  assert.equal(sameOrigin("https://evil.example", "www.marketregular.com"), false);
});

test("the framed desk stays outside the production preview rewrite and has no fixture", () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  assert.equal(IMPORT_DESK_PATH.startsWith("/preview/"), false);
  assert.equal(onboardingExemptPath(IMPORT_DESK_PATH), true);
  const desk = source(`app${IMPORT_DESK_PATH}/page.tsx`);
  assert.match(desk, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  assert.match(desk, /<ImportFrame\s*\/>/);
  assert.match(desk, /importPreviewFlagOn\(\)/);
  assert.match(desk, /notFound\(\)/);
  const privacy = source("app/privacy/page.tsx");
  assert.match(privacy, /importPreviewFlagOn\(\)/);
  assert.match(privacy, /paste, CSV, or Excel file/);
  assert.match(privacy, /left out of analytics/);
  assert.match(source("components/site-analytics.tsx"), /ga-disable-\$\{GA_MEASUREMENT_ID\}/);
  assert.match(source("components/imports/import-dialog.tsx"), /\$\{IMPORT_DESK_PATH\}\$\{importFrameHash\(snapshot\)\}/);
  assert.match(source(`app${IMPORT_FIXTURE_PATH}/page.tsx`), /NODE_ENV !== "development"\) notFound\(\)/);
  assert.match(source("components/cart/cart-chrome.tsx"), /isImportDeskPath/);
  assert.match(source("components/imports/import-desk.tsx"), /onPendingChange\?\.\(pending \|\| Boolean\(attempt\?\.uncertain\)\)/);
  assert.match(source("components/imports/import-desk.tsx"), /replayWait/);
  assert.match(source("components/vendor-portal-editor.tsx"), /importSnapshot && listing\.status === "published"/);
});
