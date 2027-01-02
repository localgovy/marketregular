import assert from "node:assert/strict";
import { test } from "node:test";
import { admitImportActor } from "../src/lib/imports/server/gate.ts";

test("owner checks stay open while failed ownership probes hit a separate budget", async () => {
  let probes = 0;
  for (let index = 0; index < 50; index += 1) {
    const gate = await admitImportActor({
      ownsVendor: true,
      published: true,
      takeProbe: async () => {
        probes += 1;
        return false;
      },
    });
    assert.equal(gate.ok, true);
  }
  assert.equal(probes, 0);
});
