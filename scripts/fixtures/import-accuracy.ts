import type { MenuSnapshotItem, RosterSnapshotItem } from "../../src/lib/imports/diff.ts";

type ExpectedRow =
  | readonly [sheetRow: number, outcome: "match" | "miss", targetId: string]
  | readonly [sheetRow: number, outcome: "unmatched" | "ambiguous" | "held" | "excluded"];

function item(id: string, name: string, priceCents = 800): MenuSnapshotItem {
  return { id, name, priceCents, revision: "a".repeat(32), forSale: false, containsAlcohol: false, productCategory: null };
}

// Hand-labelled synthetic exports, separate from the examples that informed the alias rules.
export const englishMenuSheet = {
  label: "English bakery and prepared foods CSV",
  raw: [
    "Saturday pop-up prices — east location",
    "Product name,Size,Retail price CAD,Item description,Internal notes",
    "Prepared foods,,,,",
    "Gluten-free brownie,each,$4.50,Buckwheat and cocoa,do not share costing",
    "Chicken stock,500ml,$9.50,Simmered with herbs,",
    "Alcohol-free cider,750 mL,$12.75,Tart Ontario apples,",
    "Miso Caramel,L,$8.50,Gift pouch,",
    "Product name,Size,Retail price CAD,Item description,Internal notes",
    "",
    '"Rosemary focaccia, half slab",,$8.75,"Olive oil, herbs, and sea salt",',
    "Pear & Ginger Hand Pie,,$5.50,Seasonal special,",
    "Parsnip soup,,3 for $10,Bundle,",
    "Orchard jelly,,$8.00,Two old listings,",
    "Rhubarb soda,,$6.50,Call orderdesk@example.invalid,",
    "Total,,,",
    "Sourdough,,9.00,,",
  ].join("\r\n"),
  menu: [
    item("brownie", "Gluten-free brownie", 400),
    item("stock", "Chicken stock 500 mL"),
    item("cider", "Alcohol-free cider 750 ml", 1100),
    item("caramel-base", "Miso Caramel"),
    item("caramel-large", "Miso Caramel L"),
    item("focaccia", "Rosemary focaccia, half slab"),
    item("other-pie", "Pear & Cardamom Hand Pie"),
    item("soup", "Parsnip soup"),
    item("jelly-1", "Orchard jelly"),
    item("jelly-2", "Orchard jelly"),
    item("soda", "Rhubarb soda"),
    item("sourdough", "Sourdough"),
  ],
  expected: [
    [3, "held"],
    [4, "match", "brownie"],
    [5, "match", "stock"],
    [6, "match", "cider"],
    [7, "match", "caramel-large"],
    [10, "match", "focaccia"],
    [11, "unmatched"],
    [12, "held"],
    [13, "ambiguous"],
    [14, "excluded"],
  ] satisfies ExpectedRow[],
};

export const frenchMenuSheet = {
  label: "French menu with bilingual headers and a blank spacer",
  raw: [
    "Tarifs au marché — semaine du 23 mai",
    ";Product name / Nom du produit;Size / Format;Retail price CAD / Prix de détail CAD;Stock",
    ";Confiture de camerise;250 g;9,50 $;4",
    ";Pâté au canard;;13,75 $;8",
    "",
    ";Brioche à l'érable;;6,25 $;12",
    ";Tourtière aux champignons;;16,50 $;2",
    ";Total;;;26",
  ].join("\n"),
  menu: [
    item("haskap", "Confiture de camerise 250g"),
    item("duck", "Pâté au canard", 1200),
    item("brioche", "Brioche à l’érable", 600),
    item("tourtiere", "Tourtière forestière", 1500),
  ],
  expected: [
    [3, "match", "haskap"],
    [4, "match", "duck"],
    [6, "match", "brioche"],
    [7, "miss", "tourtiere"], // Same product, but the menu uses a different name.
  ] satisfies ExpectedRow[],
};

export const applicationsSheet = {
  label: "Bilingual vendor applications TSV",
  raw: [
    "Liste des commerçants — June intake",
    "Business name / Nom du commerce\tApplication status / Statut\tConfirmed weekdays / Jours confirmés\tBooth / Kiosque\tPayment status",
    "Bank Street Bakery\tConfirmed\tSaturday\t07\tPaid",
    "Piments du rang\tConfirmé\tSamedi\t03\tPaid",
    "Verger des Pins\tAccepted - paid\tSamedi\t04\tPaid",
    "North Point Mushrooms\tNot confirmed\tSaturday\t08\t",
    "Les Jardins du Canal\tEn attente\tSamedi\t09\t",
    "Willow Fen Farm\tConfirmed\t2027-06-05\t12\t",
    "Copper Kettle Preserves\tAccepted\tSaturday\t18\t",
  ].join("\n"),
  roster: [
    { id: "bank", name: "Bank Street Bakery", stall: "07", days: [6] },
    { id: "piments", name: "Piments du rang", stall: "03", days: [6] },
    { id: "verger", name: "Verger des Pins", stall: "04", days: [6] },
    { id: "mushrooms", name: "North Point Mushrooms", stall: "08", days: [6] },
    { id: "fen", name: "Willow Fen Farm", stall: "12", days: [6] },
  ] satisfies RosterSnapshotItem[],
  expected: [
    [3, "match", "bank"],
    [4, "match", "piments"],
    [5, "held"],
    [6, "held"],
    [7, "excluded"],
    [8, "held"],
    [9, "unmatched"],
  ] satisfies ExpectedRow[],
};

export const plainMenuSheet = {
  label: "Plain Name and Price columns",
  raw: ["Name,Price", "Honey 250 g,$7.50", "Honey 500 g,$12.00"].join("\n"),
  menu: [
    item("plain-250", "Honey 250 g", 700),
    item("plain-500", "Honey 500 g", 1100),
  ],
  expected: [
    [2, "match", "plain-250"],
    [3, "match", "plain-500"],
  ] satisfies ExpectedRow[],
};

export const frenchPlainMenuSheet = {
  label: "Plain Nom and Prix columns",
  raw: ["Nom,Prix", "Miel 250 g,\"7,50 $\"", "Miel 500 g,\"12,00 $\""].join("\n"),
  menu: [
    item("miel-250", "Miel 250 g", 700),
    item("miel-500", "Miel 500 g", 1100),
  ],
  expected: [
    [2, "match", "miel-250"],
    [3, "match", "miel-500"],
  ] satisfies ExpectedRow[],
};

export const shopifyMenuSheet = {
  label: "Shopify variants with a blank continuation title",
  raw: [
    "Handle,Title,Option1 Value,Option2 Value,Variant Price",
    "honey,Honey,Wildflower,250 g,$7.50",
    "honey,,Wildflower,500 g,$12.00",
  ].join("\n"),
  menu: [
    item("honey-250", "Honey 250 g", 700),
    item("honey-500", "Honey 500 g", 1100),
    item("wildflower", "Honey Wildflower", 900),
  ],
  expected: [
    [2, "match", "honey-250"],
    [3, "match", "honey-500"],
  ] satisfies ExpectedRow[],
};

export const abstentionSheets = [
  {
    label: "Market menu and vendor roster side by side",
    raw: [
      "Product name\tRetail price CAD\t\tBusiness name\tBooth",
      "Cultured butter\t7.50\t\tOld Mill Dairy\tB07",
    ].join("\n"),
    reason: /two blocks side by side/,
  },
  {
    label: "Vendor export with ambiguous column separators",
    raw: ["Product name,Selling price", "Nom du produit;Prix de vente", "Olive sourdough;9,50"].join("\n"),
    reason: /mixes commas and semicolons/,
  },
];
