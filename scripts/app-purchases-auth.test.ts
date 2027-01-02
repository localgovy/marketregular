import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("app purchase reads refuse an owed password", () => {
  for (const path of [
    "../src/app/api/app/purchases/route.ts",
    "../src/app/api/app/purchases/[id]/route.ts",
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /writableUserError/);
    assert.match(source, /Set a password first|PASSWORD_OWED|owed/);
  }
});
