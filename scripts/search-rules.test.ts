import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterByHeader,
  headerNameScore,
  headerNeedles,
  textListsName,
} from "../src/lib/header-match.ts";

const pairs: Array<[string, string]> = [
  ["cookie", "cookies"],
  ["brownie", "brownies"],
  ["smoothie", "smoothies"],
  ["veggie", "veggies"],
  ["cheese", "cheeses"],
  ["quiche", "quiches"],
  ["rose", "roses"],
  ["pizza", "pizzas"],
  ["samosa", "samosas"],
  ["empanada", "empanadas"],
  ["banana", "bananas"],
  ["tortilla", "tortillas"],
  ["menu", "menus"],
  ["kiwi", "kiwis"],
  ["avocado", "avocados"],
  ["loaf", "loaves"],
  ["leaf", "leaves"],
  ["berry", "berries"],
  ["tomato", "tomatoes"],
  ["peach", "peaches"],
  ["pie", "pies"],
];

test("singular and plural match in both directions", () => {
  for (const [one, many] of pairs) {
    const singular = one[0]!.toUpperCase() + one.slice(1);
    const plural = many[0]!.toUpperCase() + many.slice(1);
    assert.equal(headerNameScore(singular, many).rank, 1, `${many} should find ${one}`);
    assert.equal(headerNameScore(plural, one).rank, 1, `${one} should find ${many}`);
  }
});

test("a query word does not match inside another word", () => {
  for (const [name, query] of [
    ["Carrot", "car"],
    ["Card", "car"],
    ["Strawberry", "berry"],
    ["Honey", "hon"],
    ["Tea", "te"],
  ] as const) {
    assert.equal(headerNameScore(name, query).rank, 3, `${query} should not find ${name}`);
  }
  assert.equal(headerNameScore("Cheesecake", "cheese").rank, 2);
  assert.equal(headerNameScore("Glass", "glas").rank, 2);
});

test("accents, possessives, and unspaced names follow the header rules", () => {
  assert.equal(headerNameScore("Crème Brûlée", "creme").rank, 1);
  assert.equal(headerNameScore("Jalapeño Jelly", "jalapeno").rank, 1);
  assert.equal(textListsName("moms", "Mom's Pantry"), true);
  assert.equal(textListsName("mom's", "Mom's Pantry"), true);
  assert.equal(textListsName("bee's", "Queen's stall"), false);
  assert.equal(textListsName("餃子", "手工餃子"), true);
});

test("short and stopword-only filters keep every item", () => {
  const items = ["Honey", "Bread", "Pie"];
  assert.deepEqual(filterByHeader(items, "t", (item) => [item]), items);
  assert.deepEqual(filterByHeader(items, "the", (item) => [item]), items);
  assert.deepEqual(filterByHeader(items, "and of", (item) => [item]), items);
});

test("every-word matches win, and a miss falls back to the closest partial", () => {
  const items = [
    { name: "Apple pie" },
    { name: "Apple tart" },
    { name: "Meat pie" },
    { name: "Honey" },
  ];
  assert.deepEqual(
    filterByHeader(items, "apple pie", (item) => [item.name]).map((item) => item.name),
    ["Apple pie"],
  );
  assert.deepEqual(
    filterByHeader(items, "apple zzz", (item) => [item.name]).map((item) => item.name),
    ["Apple pie", "Apple tart"],
  );
});

test("needles keep a shared stem for plurals", () => {
  assert.deepEqual(headerNeedles("pies"), ["pie"]);
  assert.deepEqual(headerNeedles("loaves"), ["loa"]);
  assert.deepEqual(headerNeedles("cookies"), ["cook"]);
});
