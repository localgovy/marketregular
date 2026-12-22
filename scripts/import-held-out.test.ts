import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewGrid } from "../src/lib/imports/diff.ts";
import { presentGrid } from "../src/lib/imports/regions.ts";
import { parseDelimited } from "../src/lib/imports/sources/delimited.ts";
import { suggestedPriceBatch } from "../src/lib/imports/state.ts";
import { heldOutCraft, heldOutHoneySizes, heldOutProduce, heldOutSquare } from "./fixtures/import-held-out.ts";

test("held-out sheets keep wrong matches at zero", () => {
  const counts = {
    suggestions: 0,
    correctMatches: 0,
    wrongMatches: 0,
    missedMatches: 0,
    heldRows: 0,
    excludedRows: 0,
    bulkEligible: 0,
  };
  for (const sheet of [heldOutHoneySizes, heldOutSquare, heldOutProduce, heldOutCraft]) {
    const parsed = parseDelimited(sheet.raw);
    assert.equal(parsed.ok, true, sheet.label);
    if (!parsed.ok) continue;
    const { grid, suggestion } = presentGrid(parsed.grid);
    assert.equal(suggestion.ok, true, sheet.label);
    if (!suggestion.ok) continue;
    const review = reviewGrid({
      purpose: "menu",
      grid,
      range: suggestion.range,
      locale: "en-CA",
      menu: sheet.menu,
    });
    counts.bulkEligible += Object.keys(suggestedPriceBatch(review.rows)).length;
    for (const expected of sheet.expected) {
      const [sheetRow, outcome, targetId] = expected;
      const row = review.rows.find((entry) => entry.sourceRow + 1 === sheetRow);
      assert.ok(row, `${sheet.label} row ${sheetRow}`);
      if (row?.suggestedRecordId) counts.suggestions += 1;
      if (outcome === "match") {
        if (row?.suggestedRecordId === targetId) counts.correctMatches += 1;
        else if (row?.suggestedRecordId) {
          counts.wrongMatches += 1;
          assert.equal(row.suggestedRecordId, targetId, `${sheet.label} row ${sheetRow}`);
        } else counts.missedMatches += 1;
      } else if (outcome === "held") {
        counts.heldRows += 1;
        assert.equal(row?.state, "held", sheet.label);
        assert.equal(row?.suggestedRecordId, null);
      } else if (outcome === "unmatched") {
        assert.equal(row?.suggestedRecordId, null, sheet.label);
      }
      if (row?.state === "excluded") counts.excludedRows += 1;
    }
  }
  assert.equal(counts.wrongMatches, 0);
  assert.equal(counts.missedMatches, 0);
  assert.ok(counts.correctMatches >= 8);
});
