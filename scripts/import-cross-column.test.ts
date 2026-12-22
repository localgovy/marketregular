import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { presentGrid, suggestRange } from "../src/lib/imports/regions.ts";
import { emptyDesk, reviewDesk, selectedPriceItems, suggestedPriceBatch, withGrid } from "../src/lib/imports/state.ts";

function item(id: string, name: string, priceCents = 700) {
  return { id, name, priceCents, revision: "a".repeat(32), forSale: false, containsAlcohol: false, productCategory: null };
}

function snapshot(menu: ReturnType<typeof item>[]) {
  return { kind: "vendor" as const, listingId: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1", listingName: "Honey Co", menu };
}

function review(grid: string[][], menu: ReturnType<typeof item>[], selections?: Record<number, string>) {
  const suggested = suggestRange(grid);
  const range = suggested.ok
    ? suggested.range
    : { headerRow: 0, firstRow: 1, lastRow: grid.length - 1, firstColumn: 0, lastColumn: (grid[0]?.length ?? 1) - 1 };
  const result = reviewGrid({
    purpose: "menu",
    grid,
    range,
    locale: "en-CA",
    menu,
    selections: selections ? new Map(Object.entries(selections).map(([row, id]) => [Number(row), id])) : undefined,
  });
  const desk = withGrid(emptyDesk(snapshot(menu)), grid);
  desk.locale = "en-CA";
  desk.range = range;
  if (selections) desk.selections = selections;
  return { suggested, result, batch: suggestedPriceBatch(result.rows), selected: selectedPriceItems(desk, reviewDesk(desk)) };
}

test("foreign currency, wholesale, per-weight, flavour, status, and Shopify options do not become ordinary prices", () => {
  const honey = [item("honey", "Honey")];
  const honey250 = [item("honey250", "Honey 250 g")];
  const jam = [item("honey", "Honey"), item("jam", "Jam", 1100)];

  const currency = review(
    [
      ["Item Name", "Retail Price", "Currency"],
      ["Honey", "7.50", "USD"],
      ["Jam", "12.50", "CAD"],
    ],
    jam,
  );
  assert.equal(currency.suggested.ok, true, "CAD in a Currency column must not look like a second header");
  assert.equal(currency.result.rows[0]?.includeInBatch, false);
  assert.equal(currency.batch[1], undefined);
  assert.equal(currency.result.rows[1]?.includeInBatch, true);
  const usdSelected = review(
    [
      ["Item Name", "Retail Price", "Currency"],
      ["Honey", "7.50", "USD"],
      ["Jam", "12.50", "CAD"],
    ],
    jam,
    { 1: "honey" },
  );
  assert.equal(usdSelected.result.rows[0]?.state === "ready", false);
  assert.equal(usdSelected.selected.some((entry) => entry.id === "honey"), false);

  for (const grid of [
    [["Item Name", "Retail Price", "Price Type"], ["Honey", "7.50", "Wholesale"]],
    [["Item Name", "Retail Price", "Price Unit"], ["Honey", "7.50", "per lb"]],
    [["Item Name", "Retail Price", "Flavour"], ["Honey", "7.50", "Vanilla"]],
    [["Item Name", "Retail Price", "Status"], ["Honey", "7.50", "Inactive"]],
    [["Item Name", "Retail Price", "Devise"], ["Honey", "7.50", "USD"]],
    [["Item Name", "Retail Price", "Monnaie"], ["Honey", "7.50", "EUR"]],
    [["Item Name", "Retail Price", "Type de prix"], ["Honey", "7.50", "Gros"]],
    [["Item Name", "Retail Price", "Unité"], ["Honey", "7.50", "au lb"]],
    [["Item Name", "Retail Price", "Saveur"], ["Honey", "7.50", "Vanille"]],
    [["Item Name", "Retail Price", "Statut"], ["Honey", "7.50", "Inactif"]],
  ] as string[][][]) {
    const blocked = review(grid, honey);
    assert.equal(blocked.result.rows[0]?.includeInBatch, false, grid[0]?.[2]);
    assert.deepEqual(blocked.batch, {}, grid[0]?.[2]);
    const manual = review(grid, honey, { 1: "honey" });
    assert.equal(manual.selected.length, 0, `${grid[0]?.[2]} manual`);
  }

  const optionFlavour = review(
    [
      ["Item Name", "Retail Price", "Option1 Value", "Option2 Value"],
      ["Honey 250 g", "7.50", "250 g", "Chocolate"],
    ],
    honey250,
  );
  assert.equal(optionFlavour.result.rows[0]?.includeInBatch, false);
  const optionReversed = review(
    [
      ["Item Name", "Retail Price", "Option1 Value", "Option2 Value"],
      ["Honey 250 g", "7.50", "Chocolate", "250 g"],
    ],
    honey250,
  );
  assert.equal(optionReversed.result.rows[0]?.includeInBatch, false);
  const option3 = review(
    [
      ["Item Name", "Retail Price", "Option1 Value", "Option2 Value", "Option3 Value"],
      ["Honey 250 g", "7.50", "250 g", "Jar", "Chocolate"],
    ],
    honey250,
  );
  assert.equal(option3.result.rows[0]?.includeInBatch, false);

  const clean = review([["Item Name", "Retail Price"], ["Honey", "$7.50"]], honey);
  assert.equal(clean.result.rows[0]?.suggestedRecordId, "honey");
  assert.equal(clean.result.rows[0]?.includeInBatch, true);
  assert.deepEqual(clean.batch, { 1: "honey" });

  const cad = review(
    [
      ["Item Name", "Retail Price", "Currency"],
      ["Honey", "7.50", "CAD"],
    ],
    honey,
  );
  assert.equal(cad.result.rows[0]?.includeInBatch, true);

  const retail = review(
    [
      ["Item Name", "Retail Price", "Price Type"],
      ["Honey", "7.50", "Retail"],
    ],
    honey,
  );
  assert.equal(retail.result.rows[0]?.includeInBatch, true);

  const matchingFlavour = review(
    [
      ["Item Name", "Retail Price", "Flavour"],
      ["Honey Vanilla", "7.50", "Vanilla"],
    ],
    [item("vanilla", "Honey Vanilla")],
  );
  assert.equal(matchingFlavour.result.rows[0]?.suggestedRecordId, "vanilla");
  assert.equal(matchingFlavour.result.rows[0]?.includeInBatch, true);
});

test("presentGrid still reads a clean Honey sheet", () => {
  const presented = presentGrid([
    ["Item Name", "Retail Price"],
    ["Honey", "$7.50"],
  ]);
  assert.equal(presented.suggestion.ok, true);
});
