import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGENT_CATALOG_BYTE_CAP,
  AGENT_CATALOG_MAX_PARTS,
  buildAgentCatalog,
  toCatalogItem,
  type AgentCatalogVendor,
} from "../src/lib/agent-catalog.ts";

const ORIGIN = "https://www.marketregular.com";

test("copies stored names and leaves alcohol prices and contact fields out", () => {
  const doc = buildAgentCatalog(
    [
      {
        name: "Honey from the barn",
        slug: "honey-from-the-barn",
        about: "Clover honey.",
        markets: [{ name: "Wychwood Barns", slug: "wychwood-barns" }],
        items: [
          toCatalogItem("Clover honey", "honey", 1200),
          toCatalogItem("Mead", "alcohol", 1500),
        ],
      },
    ],
    ORIGIN,
  );

  assert.equal(doc.droppedAbout, false);
  assert.equal(doc.withheldItems, false);
  assert.deepEqual(doc.parts, []);
  assert.equal(
    doc.index,
    `# MarketRegular catalog
Published vendors and the items they sell.

# Honey from the barn
Clover honey.
- Markets: Wychwood Barns https://www.marketregular.com/markets/wychwood-barns
- Clover honey — $12.00 — Honey
- Mead — Alcohol
- Stall: https://www.marketregular.com/vendors/honey-from-the-barn
`,
  );
  assert.equal(doc.index.includes("15.00"), false);
  assert.equal(doc.index.includes("416-"), false);
  assert.equal(doc.index.includes("@"), false);
});

test("drops about text once the file passes the cap and keeps the item", () => {
  const vendor: AgentCatalogVendor = {
    name: "Honey stall",
    slug: "honey-stall",
    about: "a".repeat(400),
    markets: [],
    items: [{ name: "Clover honey", priceCents: 500, category: "Honey" }],
  };
  const full = buildAgentCatalog([vendor], "https://example.com");
  const tight = buildAgentCatalog([vendor], "https://example.com", { byteCap: full.bytes - 1 });
  assert.equal(tight.droppedAbout, true);
  assert.equal(tight.withheldItems, false);
  assert.equal(tight.index.includes("a".repeat(400)), false);
  assert.equal(tight.index.includes("Clover honey"), true);
  assert.equal(tight.index.includes("$5.00"), true);
});

test("splits into at most four parts and does not throw past that", () => {
  const vendors: AgentCatalogVendor[] = Array.from({ length: 5 }, (_, index) => ({
    name: `V${index}`,
    slug: `v-${index}`,
    about: null,
    markets: [],
    items: [{ name: "n".repeat(80), priceCents: null, category: null }],
  }));
  const one = buildAgentCatalog([vendors[0]], "https://example.com");
  assert.doesNotThrow(() =>
    buildAgentCatalog(vendors, "https://example.com", { byteCap: one.bytes, maxParts: 4 }),
  );
  const over = buildAgentCatalog(vendors, "https://example.com", {
    byteCap: one.bytes,
    maxParts: 4,
  });
  assert.equal(over.withheldItems, true);
  assert.deepEqual(over.parts, []);
  assert.equal(over.index.includes("n".repeat(80)), false);

  const split = buildAgentCatalog(vendors.slice(0, 4), "https://example.com", {
    byteCap: one.bytes,
    maxParts: AGENT_CATALOG_MAX_PARTS,
  });
  assert.equal(split.withheldItems, false);
  assert.equal(split.parts.length, 4);
  assert.match(split.index, /https:\/\/example.com\/agents\/catalog\/1/);
  assert.equal(split.parts[0].includes("# V0"), true);
  assert.equal(split.parts[3].includes("# V3"), true);
  for (const body of split.parts) {
    assert.ok(new TextEncoder().encode(body).length <= one.bytes);
  }
});

test("the default cap stays at 3MB and four parts", () => {
  assert.equal(AGENT_CATALOG_BYTE_CAP, 3 * 1024 * 1024);
  assert.equal(AGENT_CATALOG_MAX_PARTS, 4);
});
