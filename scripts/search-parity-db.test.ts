import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { headerNameScore, headerQueryWords } from "../src/lib/header-match.ts";

const MIGRATION = "supabase/migrations/20261231000000_search_word_rules.sql";

const names = [
  "Cookie",
  "Cookies",
  "Brownies",
  "Cheese",
  "Cheesecake",
  "Pizza",
  "Pizzas",
  "Samosas",
  "Veggies",
  "Quiche",
  "Loaf",
  "Loaves",
  "Maple Leaf",
  "Leaves",
  "Apple Pie",
  "Pies & sweets",
  "Pierogies",
  "Cherries",
  "Asparagus",
  "Hummus",
  "Honey",
  "Honeycomb",
  "Strawberry",
  "Carrot",
  "Car",
  "Crème Brûlée",
  "Jalapeños",
  "Mom's Pantry",
  "Bee's Knees",
  "Queen Bees",
  "Gluten-Free Bread",
  "Mac & Cheese",
  "St. Lawrence Market",
  "Dish/Spoon",
  "100% Rye",
  "Tea",
  "Glass",
  "Gin",
  "Ox Tail",
  "手工餃子",
  "Kimchi 김치",
  "La Vie en Rose",
  "Caraway Rye",
];

const queries = [
  "cookie",
  "cookies",
  "brownie",
  "brownies",
  "cheese",
  "cheeses",
  "pizza",
  "pizzas",
  "samosa",
  "samosas",
  "veggie",
  "veggies",
  "quiche",
  "quiches",
  "loaf",
  "loaves",
  "leaf",
  "leaves",
  "pie",
  "pies",
  "apple pie",
  "apple pies",
  "pierogi",
  "pierogies",
  "perogy",
  "tomato",
  "cherry",
  "cherries",
  "asparagus",
  "hummus",
  "hon",
  "hone",
  "berry",
  "car",
  "creme",
  "crème",
  "moms",
  "mom's",
  "bee's",
  "bees",
  "gluten free",
  "mac and cheese",
  "st lawrence",
  "spoon",
  "100%",
  "te",
  "gas",
  "glas",
  "ox",
  "餃子",
  "김치",
  "asparagu",
];

test("SQL search words match the TypeScript header rules", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create function public.fold_search_text(input text)
      returns text language sql immutable strict as $$
        select replace(translate(lower(input),
          'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÝŸýÿÑñÇçø’',
          'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuYYyyNnCco'''), '/', ' ')
      $$;
    `);
    const sql = (await readFile(new URL(`../${MIGRATION}`, import.meta.url), "utf8"))
      .replaceAll("notify pgrst, 'reload schema';", "");
    await db.exec(sql);

    for (const query of queries) {
      const patterns = await db.query<{ token_pattern: string }>(
        "select token_pattern from public.header_search_words($1) order by ord",
        [query],
      );
      const words = headerQueryWords(query);
      assert.equal(patterns.rows.length > 0, words.length > 0, `${query} word count`);
      for (const name of names) {
        const ts = words.length > 0 && headerNameScore(name, query).matched === words.length;
        let sqlHit = false;
        if (patterns.rows.length > 0) {
          const folded = await db.query<{ hit: boolean }>(
            `select public.fold_search_text($1) ~ all ($2::text[]) as hit`,
            [name, patterns.rows.map((row) => row.token_pattern)],
          );
          sqlHit = folded.rows[0]?.hit === true;
        }
        assert.equal(sqlHit, ts, `${JSON.stringify(query)} vs ${JSON.stringify(name)}`);
      }
    }
  } finally {
    await db.close();
  }
});
