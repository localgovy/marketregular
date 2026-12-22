export const SHOP_MARKET_PRIORITY = [
  "toronto-botanical-garden-holiday-ecomarket",
  "evergreen-brick-works-saturday-farmers-market",
  "st-lawrence-market",
  "leslieville-farmers-market-east-end-food-hub",
  "the-stops-farmers-market",
  "allan-gardens-farmers-market",
  "distillery-winter-village",
  "frostbite-lane-harbourfront-centre",
] as const;

type CategoryDetails = {
  intro: string;
  related: string[];
  kinds: Array<[string, string]>;
};

const CATEGORY_DETAILS: Record<string, CategoryDetails> = {
  honey: {
    intro: "Compare jars, creamed honey, honeycomb and tasting kits from stalls around Toronto and the GTA.",
    related: ["bread-and-bakery", "cheese-and-dairy", "gifts-and-sets", "maple"],
    kinds: [
      ["Raw honey", "raw"],
      ["Creamed honey", "creamed"],
      ["Honeycomb", "comb"],
      ["Tasting kits", "tasting"],
    ],
  },
  "candles-and-crafts": {
    intro: "Browse candles and craft goods from Toronto-area market stalls.",
    related: ["jewellery-and-accessories", "body-care", "gifts-and-sets", "home-and-kitchen"],
    kinds: [
      ["Candles", "candle"],
      ["Ornaments", "ornament"],
      ["Beeswax", "beeswax"],
    ],
  },
  "bread-and-bakery": {
    intro: "Find loaves, croissants and other baked goods at Toronto-area market stalls.",
    related: ["pies-and-sweets", "honey", "cheese-and-dairy"],
    kinds: [
      ["Sourdough", "sourdough"],
      ["Croissants", "croissant"],
      ["Biscuits and rolls", "biscuit"],
    ],
  },
  "gifts-and-sets": {
    intro: "Find tasting kits, gift boxes and seasonal sets from Toronto-area market vendors.",
    related: ["jewellery-and-accessories", "candles-and-crafts", "body-care", "honey"],
    kinds: [
      ["Gift boxes", "box"],
      ["Gift baskets", "basket"],
      ["Sets and bundles", "set"],
    ],
  },
};

export function categoryIntro(id: string, name: string) {
  return CATEGORY_DETAILS[id]?.intro ?? `Browse ${name.toLowerCase()} from Toronto and GTA market stalls.`;
}

export function categoryKinds(id: string) {
  return (CATEGORY_DETAILS[id]?.kinds ?? []).map(([label, term]) => ({ label, term }));
}

export function relatedCategoryIds(id: string) {
  const listed = CATEGORY_DETAILS[id]?.related ?? ["honey", "bread-and-bakery", "jewellery-and-accessories"];
  return listed.filter((related) => related !== id);
}
