import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarketPortal } from "../src/lib/market-portal.ts";
import {
  maintenanceBlockMessage,
  manualListings,
  nextUpkeep,
  optOutsForUpkeep,
  sectionListings,
  readOptOuts,
  readUpkeep,
  touchedMarketSections,
  touchedVendorSections,
  upkeepFromOptOuts,
  type MarketMaintenanceFields,
  type VendorMaintenanceFields,
} from "../src/lib/maintenance-sections.ts";
import { parseVendorPortal } from "../src/lib/vendor-portal.ts";

const blankVendor: VendorMaintenanceFields = {
  about: null,
  logo_url: null,
  phone: null,
  email: null,
  website: null,
  instagram: null,
  tiktok: null,
  facebook: null,
  tags: [],
};

const blankMarket: MarketMaintenanceFields = {
  ...blankVendor,
  address: "725 Logan Ave",
  city: "Toronto",
  province: "ON",
  postal_code: "M4J 1M3",
  lat: 43.67,
  lng: -79.33,
};

test("opt-out keys stay inside the listing they belong to", () => {
  assert.deepEqual(readOptOuts("vendor", ["about", "nope", "about", "menu"]), ["about", "menu"]);
  assert.deepEqual(readOptOuts("market", ["menu", "hours"]), ["hours"]);
  assert.deepEqual(readOptOuts("vendor", null), []);
});

test("the choice saves every key, a subset, or none", () => {
  const vendorKeys = ["about", "logo", "contact", "links", "tags", "menu", "halls"];
  const marketKeys = ["about", "logo", "contact", "links", "tags", "place", "hours", "roster"];
  assert.deepEqual(optOutsForUpkeep("vendor", "manual"), vendorKeys);
  assert.deepEqual(optOutsForUpkeep("market", "manual"), marketKeys);
  assert.deepEqual(optOutsForUpkeep("vendor", "marketregular"), []);
  assert.deepEqual(optOutsForUpkeep("market", "marketregular"), []);
  assert.deepEqual(optOutsForUpkeep("vendor", "sections", ["menu", "nope", "menu"]), ["menu"]);
  assert.deepEqual(optOutsForUpkeep("market", "sections", ["hours", "place"]), ["place", "hours"]);
  assert.deepEqual(optOutsForUpkeep("vendor", "sections", []), []);
  assert.deepEqual(optOutsForUpkeep("vendor", "sections", vendorKeys), vendorKeys);

  assert.equal(upkeepFromOptOuts("vendor", []), "marketregular");
  assert.equal(upkeepFromOptOuts("market", ["roster"]), "sections");
  assert.equal(upkeepFromOptOuts("market", ["menu"]), "marketregular");
  assert.equal(upkeepFromOptOuts("market", marketKeys), "manual");
  assert.equal(upkeepFromOptOuts("vendor", vendorKeys), "manual");

  assert.equal(readUpkeep("marketregular"), "marketregular");
  assert.equal(readUpkeep("manual"), "manual");
  assert.equal(readUpkeep("sections"), "sections");
  assert.equal(readUpkeep("auto"), null);
  assert.equal(readUpkeep(""), null);
  assert.equal(readUpkeep(null), null);
});

test("a section switched off is the opt-out the seeder skips", () => {
  const marketOff = ["hours", "roster"];
  const marketUpkeep = upkeepFromOptOuts("market", marketOff);
  assert.equal(marketUpkeep, "sections");
  assert.deepEqual(optOutsForUpkeep("market", marketUpkeep, marketOff), ["hours", "roster"]);

  const vendorOff = ["menu", "halls"];
  const vendorUpkeep = upkeepFromOptOuts("vendor", vendorOff);
  assert.equal(vendorUpkeep, "sections");
  assert.deepEqual(optOutsForUpkeep("vendor", vendorUpkeep, vendorOff), ["menu", "halls"]);

  assert.deepEqual(optOutsForUpkeep("market", upkeepFromOptOuts("market", []), []), []);
  const everyMarket = ["about", "logo", "contact", "links", "tags", "place", "hours", "roster"];
  assert.deepEqual(optOutsForUpkeep("market", upkeepFromOptOuts("market", everyMarket), everyMarket), everyMarket);
  const everyVendor = ["about", "logo", "contact", "links", "tags", "menu", "halls"];
  assert.deepEqual(optOutsForUpkeep("vendor", upkeepFromOptOuts("vendor", everyVendor), everyVendor), everyVendor);
});

test("a patch names only the sections whose fields changed", () => {
  assert.deepEqual(touchedVendorSections(blankVendor, { ...blankVendor, about: "" }), []);
  assert.deepEqual(touchedVendorSections(blankVendor, { ...blankVendor, about: "Peaches" }), ["about"]);
  assert.deepEqual(touchedVendorSections(blankVendor, { ...blankVendor, phone: "416-555-0100" }), ["contact"]);
  assert.deepEqual(
    touchedVendorSections(blankVendor, { ...blankVendor, instagram: "https://www.instagram.com/river" }),
    ["links"],
  );
  assert.deepEqual(touchedVendorSections(blankVendor, { ...blankVendor, tags: ["produce"] }), ["tags"]);
  assert.deepEqual(
    touchedVendorSections({ ...blankVendor, tags: ["produce", "dairy"] }, { ...blankVendor, tags: ["dairy", "produce"] }),
    ["tags"],
  );
  assert.deepEqual(touchedMarketSections(blankMarket, blankMarket), []);
  assert.deepEqual(touchedMarketSections(blankMarket, { ...blankMarket, lat: 43.68 }), ["place"]);
  assert.deepEqual(
    touchedMarketSections(blankMarket, { ...blankMarket, about: "Saturday", city: "East York" }),
    ["about", "place"],
  );
});

test("blocked sections are named for admin, and listings are grouped by choice", () => {
  assert.equal(
    maintenanceBlockMessage([{ labels: ["About"], noun: "vendor" }]),
    "About stays with this vendor. Check Save these sections anyway to change it.",
  );
  assert.equal(
    maintenanceBlockMessage([{ labels: ["About", "Menu"], noun: "vendor" }]),
    "About and Menu stay with this vendor. Check Save these sections anyway to change them.",
  );
  assert.equal(
    maintenanceBlockMessage([
      { labels: ["Markets"], noun: "vendor" },
      { labels: ["Vendors"], noun: "market" },
    ]),
    "Markets stays with this vendor. Vendors stays with this market. Check Save these sections anyway to change them.",
  );
  assert.equal(maintenanceBlockMessage([{ labels: [], noun: "market" }]), null);

  const rows = [
    { id: "v2", name: "Zebra Honey", maintenance_opt_outs: optOutsForUpkeep("vendor", "manual") },
    { id: "v3", name: "Apple Orchard", maintenance_opt_outs: [] },
    { id: "v1", name: "River Fruit", maintenance_opt_outs: ["about"] },
  ];
  assert.deepEqual(
    manualListings("vendor", rows).map((row) => row.name),
    ["Zebra Honey"],
  );
  const picked = sectionListings("vendor", rows);
  assert.deepEqual(
    picked.map((row) => row.name),
    ["River Fruit"],
  );
  assert.deepEqual(picked[0]?.labels, ["About"]);
  assert.deepEqual(
    sectionListings("market", [
      { id: "m1", name: "Withrow", maintenance_opt_outs: ["hours"] },
      { id: "m2", name: "Dufferin Grove", maintenance_opt_outs: ["menu"] },
    ]).map((row) => ({ name: row.name, labels: row.labels })),
    [{ name: "Withrow", labels: ["Hours"] }],
  );
});

test("portal payloads keep known opt-outs and drop the rest", () => {
  const vendors = parseVendorPortal([
    {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "river-fruit",
      name: "River Fruit",
      maintenance_opt_outs: ["menu", "place", "menu"],
    },
  ]);
  assert.deepEqual(vendors[0]?.maintenance_opt_outs, ["menu"]);

  const markets = parseMarketPortal([
    {
      id: "55555555-5555-4555-8555-555555555555",
      slug: "withrow",
      name: "Withrow",
      address: "725 Logan Ave",
      city: "Toronto",
      province: "ON",
      maintenance_opt_outs: ["hours", "menu", "hours"],
    },
  ]);
  assert.deepEqual(markets[0]?.maintenance_opt_outs, ["hours"]);
});

test("a stale desk form does not undo the choice the owner just saved", () => {
  const every = optOutsForUpkeep("vendor", "manual");
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: every,
      loaded: { upkeep: "manual", sections: every },
      submitted: { upkeep: "marketregular", sections: [] },
      override: false,
    }),
    { write: [] },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: every,
      loaded: { upkeep: "marketregular", sections: [] },
      submitted: { upkeep: "marketregular", sections: [] },
      override: false,
    }),
    { keep: true },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: every,
      loaded: { upkeep: "marketregular", sections: [] },
      submitted: { upkeep: "manual", sections: [] },
      override: false,
    }),
    { reload: true },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: every,
      loaded: { upkeep: "marketregular", sections: [] },
      submitted: { upkeep: "marketregular", sections: [] },
      override: true,
    }),
    { write: [] },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: every,
      loaded: null,
      submitted: { upkeep: "marketregular", sections: [] },
      override: false,
    }),
    { keep: true },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: ["about"],
      loaded: { upkeep: "sections", sections: ["about"] },
      submitted: { upkeep: "sections", sections: ["menu"] },
      override: false,
    }),
    { write: ["menu"] },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: ["about"],
      loaded: { upkeep: "sections", sections: ["menu"] },
      submitted: { upkeep: "sections", sections: ["logo"] },
      override: false,
    }),
    { reload: true },
  );
  assert.deepEqual(
    nextUpkeep({
      kind: "vendor",
      current: ["about"],
      loaded: { upkeep: "sections", sections: ["menu"] },
      submitted: { upkeep: "sections", sections: every },
      override: true,
    }),
    { write: every },
  );
});
