import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../src/app/actions", import.meta.url));
const ALLOW = new Set([
  "updatePassword",
  "signOut",
  "signInWithPassword",
  "signUpWithPassword",
  "signUpForPortal",
  "requestPasswordReset",
  "verifyEmailOtp",
  "confirmEmailContinue",
  "stageGoogleSignIn",
  "guardGoogleAuthorize",
]);
const READS = new Set([
  "getDirectorySlice",
  "moreProducts",
  "listShopProducts",
  "getComposerDirectory",
  "getHomeMapMarkets",
  "getSavedRailMarkets",
  "getVendorsTodaySlice",
  "menuItemSaleOffers",
  "menuItemPhotoUrls",
  "usernameAvailable",
  "listingPortalOwned",
  "readPortalOrgDefault",
  "loadVendorPortal",
  "loadMarketPortal",
  "searchPortalMarkets",
  "searchPortalVendors",
  "loadMarketInviteDesk",
  "searchVendorsForMarket",
  "loadVendorInviteInbox",
  "persistListingSave",
  "composeFloorNote",
]);

function functionsOf(source: string) {
  const matches = [...source.matchAll(/export async function (\w+)/g)];
  return matches.map((match, index) => {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? source.length;
    return { name: match[1]!, body: source.slice(start, end) };
  });
}

function gated(body: string) {
  return (
    body.includes("requireWritableUser") ||
    body.includes("requireOnboardedUser") ||
    body.includes("writableUserError") ||
    body.includes("requireAdmin") ||
    body.includes("requireOwned") ||
    body.includes("ownedListing") ||
    body.includes("ownedMarket") ||
    body.includes("ownedVendor")
  );
}

test("every signed-in write in server actions calls requireWritableUser or requireAdmin", () => {
  const missing: string[] = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(join(dir, file), "utf8");
    for (const fn of functionsOf(source)) {
      if (ALLOW.has(fn.name) || READS.has(fn.name)) continue;
      const signedIn =
        /getUser\(|createAuthedServerClient\(|requireUser\(|requireWritableUser\(|requireOwned\(|ownedListing\(|requireAdmin\(/.test(
          fn.body,
        );
      const writes =
        /\.insert\(|\.update\(|\.delete\(|\.upsert\(|rpc\(|filePortalApplication|startWebCart|payWebCharge|cancelPurchaseOrder|reportOrderNoShow|cancelShopperOrder|reportVendorNoShow|openStallCheckout|recordTermsAcceptance/.test(
          fn.body,
        );
      if (!signedIn || !writes) continue;
      if (!gated(fn.body)) missing.push(`${file}:${fn.name}`);
    }
  }
  assert.deepEqual(missing, []);
});
