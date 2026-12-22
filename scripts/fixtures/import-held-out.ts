import type { MenuSnapshotItem } from "../../src/lib/imports/diff.ts";

function item(id: string, name: string, priceCents = 800): MenuSnapshotItem {
  return { id, name, priceCents, revision: "a".repeat(32), forSale: false, containsAlcohol: false, productCategory: null };
}

// Held-out sheets. Do not use these rows to tune aliases or size rules.
export const heldOutHoneySizes = {
  label: "Honey sizes with leading decimals and fractions",
  raw: [
    "Product name,Retail price CAD",
    "Honey .5 kg,$12.00",
    "\"Honey ,5 kg\",$12.00",
    "\"Honey 0,5 kg\",$12.00",
    "Honey 1/2 kg,$12.00",
    "Honey 5 kg,$18.00",
  ].join("\n"),
  menu: [
    item("half", "Honey 500 g", 1000),
    item("five", "Honey 5 kg", 1800),
  ],
  expected: [
    [2, "match", "half"],
    [3, "match", "half"],
    [4, "match", "half"],
    [5, "match", "half"],
    [6, "match", "five"],
  ] as const,
};

export const heldOutSquare = {
  label: "Square-style item export",
  raw: [
    "Item Name,SKU,Variation Name,Price",
    "Honey,H1,250 g,$7.50",
    "Honey,H1,500 g,$12.00",
  ].join("\n"),
  menu: [
    item("sq-250", "Honey 250 g", 700),
    item("sq-500", "Honey 500 g", 1100),
  ],
  expected: [
    [2, "match", "sq-250"],
    [3, "match", "sq-500"],
  ] as const,
};

export const heldOutProduce = {
  label: "Produce per-weight prices stay unread",
  raw: [
    "Product name,Retail price CAD",
    "Tomatoes,$4.50/lb",
    "Carrots,$3.00",
  ].join("\n"),
  menu: [
    item("tomatoes", "Tomatoes", 400),
    item("carrots", "Carrots", 250),
  ],
  expected: [
    [2, "held"],
    [3, "match", "carrots"],
  ] as const,
};

export const heldOutCraft = {
  label: "Craft dimensions stay distinct",
  raw: [
    "Product name,Retail price CAD",
    "Print 8x10,$20.00",
    "Print 8 x 10,$22.00",
  ].join("\n"),
  menu: [item("print", "Print 8 x 10", 2000)],
  expected: [
    [2, "unmatched"],
    [3, "match", "print"],
  ] as const,
};
