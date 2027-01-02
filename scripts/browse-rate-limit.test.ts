import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const files = [
  "../src/app/api/suggest/route.ts",
  "../src/app/api/suggest/stalls/route.ts",
  "../src/app/api/app/markets/route.ts",
  "../src/app/api/app/products/route.ts",
  "../src/app/api/app/lookup/route.ts",
  "../src/app/api/app/markets/[slug]/route.ts",
  "../src/app/api/app/vendors/[slug]/route.ts",
];

test("suggest and app browse routes take the browse burst slot, not the catalog slot", () => {
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /takeBrowseSlot/, file);
    assert.equal(source.includes("takeCatalogSlot"), false, file);
    assert.match(source, /429/, file);
  }
});

test("audience writes take the audience slot", () => {
  const source = readFileSync(new URL("../src/app/api/audience/route.ts", import.meta.url), "utf8");
  assert.match(source, /takeAudienceSlot/);
});

test("app checkout takes checkout slots and refuses an owed password", () => {
  const source = readFileSync(new URL("../src/app/api/app/checkout/route.ts", import.meta.url), "utf8");
  assert.match(source, /checkout_ip/);
  assert.match(source, /requireWritableUser|writableUserError|mustSetPassword/);
});
