import assert from "node:assert/strict";
import { test } from "node:test";
import { formatStallPlace, stallPlaceWord } from "../src/lib/stall-place.ts";

test("a show uses Booth and a farmers' market uses Stall", () => {
  assert.equal(stallPlaceWord("One of a Kind Christmas Show"), "Booth");
  assert.equal(stallPlaceWord("One of a Kind"), "Booth");
  assert.equal(stallPlaceWord("Christmas in Ancaster Craft Show"), "Booth");
  assert.equal(stallPlaceWord("Merchants Flea Market"), "Booth");
  assert.equal(stallPlaceWord("Swedish Christmas Fair"), "Booth");
  assert.equal(stallPlaceWord("St. Lawrence Farmers' Market"), "Stall");
  assert.equal(stallPlaceWord("St. Lawrence Farmers’ Market"), "Stall");
  assert.equal(stallPlaceWord("Hamilton Farmers' Market"), "Stall");
  assert.equal(stallPlaceWord("Aurora Farmers' Market and Artisan Fair"), "Stall");
  assert.equal(stallPlaceWord("St. Lawrence Market"), "Stall");
  assert.equal(stallPlaceWord("The Oshawa Markets"), "Stall");
});

test("a booth or stall number is labeled, and a blank value is not", () => {
  assert.deepEqual(formatStallPlace("J-25", "Booth"), { label: "Booth", code: "J-25" });
  assert.deepEqual(formatStallPlace("X-35", "Booth"), { label: "Booth", code: "X-35" });
  assert.deepEqual(formatStallPlace("R-49 · First half", "Booth"), {
    label: "Booth",
    code: "R-49 · First half",
  });
  assert.deepEqual(formatStallPlace("O-44 · Second half", "Booth"), {
    label: "Booth",
    code: "O-44 · Second half",
  });
  assert.deepEqual(formatStallPlace("12", "Stall"), { label: "Stall", code: "12" });
  assert.deepEqual(formatStallPlace("19A", "Stall"), { label: "Stall", code: "19A" });
  assert.deepEqual(formatStallPlace("17/28", "Stall"), { label: "Stall", code: "17/28" });
  assert.deepEqual(formatStallPlace("B10", "Stall"), { label: "Stall", code: "B10" });
  assert.deepEqual(formatStallPlace("B12/B15", "Stall"), { label: "Stall", code: "B12/B15" });
  assert.deepEqual(formatStallPlace("B36/37", "Stall"), { label: "Stall", code: "B36/37" });
  assert.deepEqual(formatStallPlace("B7A", "Stall"), { label: "Stall", code: "B7A" });
  assert.deepEqual(formatStallPlace("F-15", "Stall"), { label: "Stall", code: "F-15" });
  assert.deepEqual(formatStallPlace("A10/A11", "Stall"), { label: "Stall", code: "A10/A11" });
  assert.deepEqual(formatStallPlace("A108/A109/A4/A5", "Stall"), {
    label: "Stall",
    code: "A108/A109/A4/A5",
  });
  assert.deepEqual(formatStallPlace("A 11-14", "Stall"), { label: "Stall", code: "A 11-14" });
  assert.deepEqual(formatStallPlace("A 29, 30, 45, 46", "Stall"), {
    label: "Stall",
    code: "A 29, 30, 45, 46",
  });
  assert.deepEqual(formatStallPlace("B 117-119", "Stall"), { label: "Stall", code: "B 117-119" });
  assert.deepEqual(formatStallPlace("B114-116", "Stall"), { label: "Stall", code: "B114-116" });
  assert.deepEqual(formatStallPlace("A37-39, A15-16", "Stall"), {
    label: "Stall",
    code: "A37-39, A15-16",
  });
  assert.deepEqual(formatStallPlace("A54-56, 73-75", "Stall"), {
    label: "Stall",
    code: "A54-56, 73-75",
  });
  assert.deepEqual(formatStallPlace("12 (Upper Level)", "Stall"), {
    label: "Stall",
    code: "12 (Upper Level)",
  });
  assert.deepEqual(formatStallPlace("39 Lower Level", "Stall"), {
    label: "Stall",
    code: "39 Lower Level",
  });
  assert.deepEqual(formatStallPlace("  87  ", "Stall"), { label: "Stall", code: "87" });
  assert.equal(formatStallPlace(null, "Stall"), null);
  assert.equal(formatStallPlace("", "Booth"), null);
  assert.equal(formatStallPlace("   ", "Booth"), null);
});

test("a value that already says Booth or Stall is not labeled twice", () => {
  assert.deepEqual(formatStallPlace("Booth 010", "Stall"), { label: "Booth", code: "010" });
  assert.deepEqual(formatStallPlace("booth 801", "Stall"), { label: "Booth", code: "801" });
  assert.deepEqual(formatStallPlace("Booths 011, 012", "Booth"), {
    label: "Booths",
    code: "011, 012",
  });
  assert.deepEqual(formatStallPlace("Stall 13, Upper Level", "Booth"), {
    label: "Stall",
    code: "13, Upper Level",
  });
});

test("a schedule note stays unlabeled", () => {
  for (const note of [
    "Bi-weekly",
    "Part-time",
    "Pop-up",
    "Weekend 1",
    "Both weekends",
    "Sunday, December 20",
    "December 12 and 13",
    "Saturday, November 28",
    "every 3rd week",
    "4-week vendor",
    "Oct 25 only",
    "Every 2nd Fri/Sat",
    "Every other Wednesday (weekly from Oct 14)",
    "Nov 7–8 weekend",
    "Nov 1, 8, 15 and Dec 13",
    "Pop-up (up to 3 dates)",
    "Food truck (Jun 11)",
    "Lower Level",
    "North Market",
    "Select Saturdays",
    "Opening and festival days",
  ]) {
    assert.equal(formatStallPlace(note, "Stall"), null, note);
    assert.equal(formatStallPlace(note, "Booth"), null, note);
  }
});
