import assert from "node:assert/strict";
import { test } from "node:test";
import { pickupDatesFor, torontoDateOffset, type PickupDateInput } from "../src/lib/pickup-dates.ts";
import { torontoDate, torontoInstant } from "../src/lib/selling.ts";

const saturday = {
  weekday: 6,
  opensAt: "08:00",
  closesAt: "14:00",
  seasonStart: "01-01",
  seasonEnd: "12-31",
};

function input(overrides: Partial<PickupDateInput> = {}): PickupDateInput {
  return {
    now: new Date(torontoInstant("2026-12-26", "13:24")!),
    pickup: true,
    preorder: true,
    reserve: false,
    vendorDays: [6],
    schedules: [saturday],
    overrides: [],
    ...overrides,
  };
}

test("same-day pickup stays open at 36 and 35 minutes and closes at 34", () => {
  const at = (hm: string) => pickupDatesFor(input({ now: new Date(torontoInstant("2026-12-26", hm)!), preorder: false }));
  assert.equal(at("13:24").some((row) => row.kind === "pickup"), true);
  assert.equal(at("13:25").some((row) => row.kind === "pickup"), true);
  assert.equal(at("13:26").some((row) => row.kind === "pickup"), false);
});

test("preorder ends at midnight the night before", () => {
  const before = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-25", "23:59")!),
    pickup: false,
  }));
  assert.equal(before[0]?.date, "2026-12-26");
  const after = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "00:00")!),
    pickup: false,
  }));
  assert.equal(after.some((row) => row.date === "2026-12-26"), false);
});

test("daylight saving changes still use Toronto wall time", () => {
  const spring = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-03-07", "10:00")!),
    pickup: false,
    vendorDays: [0],
    schedules: [{ ...saturday, weekday: 0 }],
  }));
  assert.equal(spring[0]?.date, "2026-03-08");
  assert.equal(spring[0]?.startsAt, torontoInstant("2026-03-08", "08:00"));

  const fall = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-10-31", "10:00")!),
    pickup: false,
    vendorDays: [0],
    schedules: [{ ...saturday, weekday: 0 }],
  }));
  assert.equal(fall[0]?.date, "2026-11-01");
  assert.equal(fall[0]?.startsAt, torontoInstant("2026-11-01", "08:00"));
});

test("New Year and a season that crosses the year stay on the right dates", () => {
  const winter = {
    weekday: 6,
    opensAt: "09:00",
    closesAt: "13:00",
    seasonStart: "11-01",
    seasonEnd: "03-31",
  };
  const dates = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-30", "10:00")!),
    pickup: false,
    schedules: [winter],
  }));
  assert.deepEqual(dates.map((row) => row.date), ["2027-01-02", "2027-01-09"]);
});

test("a closed date and a day the vendor is absent are skipped", () => {
  const closed = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-30", "10:00")!),
    pickup: false,
    overrides: [{ date: "2027-01-02", closed: true, opensAt: null, closesAt: null }],
  }));
  assert.equal(closed.some((row) => row.date === "2027-01-02"), false);
  assert.equal(closed[0]?.date, "2027-01-09");

  const absent = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "10:00")!),
    vendorDays: [0],
  }));
  assert.equal(absent.length, 0);
});

test("a market with two sessions uses the session that still has time", () => {
  const dates = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "12:30")!),
    preorder: false,
    schedules: [
      { ...saturday, opensAt: "08:00", closesAt: "12:00" },
      { ...saturday, opensAt: "13:00", closesAt: "17:00" },
    ],
  }));
  assert.equal(dates[0]?.startsAt, torontoInstant("2026-12-26", "13:00"));
  assert.equal(dates[0]?.endsAt, torontoInstant("2026-12-26", "17:00"));
});

test("no valid date means the item cannot be added", () => {
  const dates = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "13:40")!),
    preorder: false,
  }));
  assert.equal(dates.length, 0);
});

test("9 PM on 30 December is still 30 December in Toronto", () => {
  const now = new Date("2026-12-31T02:00:00.000Z");
  assert.equal(torontoDate(now), "2026-12-30");
  assert.equal(torontoDateOffset(now, 1), "2026-12-31");
  const dates = pickupDatesFor(input({
    now,
    pickup: false,
    vendorDays: [4],
    schedules: [{ ...saturday, weekday: 4, opensAt: "08:00", closesAt: "16:00" }],
  }));
  assert.equal(dates[0]?.date, "2026-12-31");
});

test("special hours and a closed day replace the weekly session", () => {
  const eve = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-31", "10:00")!),
    vendorDays: [4],
    schedules: [{ ...saturday, weekday: 4, opensAt: "09:00", closesAt: "19:00" }],
    overrides: [{ date: "2026-12-31", closed: false, opensAt: "08:00", closesAt: "16:00" }],
    preorder: false,
  }));
  assert.equal(eve[0]?.startsAt, torontoInstant("2026-12-31", "08:00"));
  assert.equal(eve[0]?.endsAt, torontoInstant("2026-12-31", "16:00"));

  const closed = pickupDatesFor(input({
    now: new Date(torontoInstant("2027-01-01", "10:00")!),
    vendorDays: [5],
    schedules: [{ ...saturday, weekday: 5 }],
    overrides: [{ date: "2027-01-01", closed: true, opensAt: null, closesAt: null }],
    preorder: false,
  }));
  assert.equal(closed.length, 0);
});

test("reserve pickup stays open when card checkout would close", () => {
  const card = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "13:26")!),
    preorder: false,
    reserve: false,
  }));
  const reserve = pickupDatesFor(input({
    now: new Date(torontoInstant("2026-12-26", "13:26")!),
    preorder: false,
    reserve: true,
  }));
  assert.equal(card.length, 0);
  assert.equal(reserve.some((row) => row.kind === "pickup"), true);
});
