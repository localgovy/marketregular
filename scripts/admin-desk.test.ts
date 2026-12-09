import assert from "node:assert/strict";
import { test } from "node:test";
import { adminMenuPrice, rosterDayChoice, scheduleWeekday } from "../src/lib/admin-desk.ts";

test("roster days follow the hours the market is open", () => {
  assert.deepEqual(rosterDayChoice([], []), { error: "That market has no hours yet." });
  assert.deepEqual(rosterDayChoice([1], []), { error: "That market has no hours yet." });
  assert.deepEqual(rosterDayChoice([], [6]), { error: "Pick at least one day the market is open." });
  assert.deepEqual(rosterDayChoice([1, 9], [6]), { error: "Pick days the market is open." });
  assert.deepEqual(rosterDayChoice([6, 6, 0], [0, 6]), { days: [6, 0] });
});

test("admin menu prices are dollars with at most two decimal places", () => {
  assert.deepEqual(adminMenuPrice("8.50"), { cents: 850 });
  assert.deepEqual(adminMenuPrice(""), { cents: null });
  assert.deepEqual(adminMenuPrice("$8.50"), { error: "That price is not allowed." });
  assert.deepEqual(adminMenuPrice("-5"), { error: "That price is not allowed." });
  assert.deepEqual(adminMenuPrice("8.555"), { error: "That price is not allowed." });
});

test("a missing weekday is not Sunday", () => {
  assert.equal(scheduleWeekday(""), null);
  assert.equal(scheduleWeekday("7"), null);
  assert.equal(scheduleWeekday("0"), 0);
  assert.equal(scheduleWeekday("6"), 6);
});
