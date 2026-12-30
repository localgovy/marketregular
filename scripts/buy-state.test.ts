import assert from "node:assert/strict";
import { after, test } from "node:test";
import { buyLabel, buyState } from "../src/lib/buy-state.ts";
import { acceptNewPrice, addCartLine, emptyCart, mergeLiveOffers, replaceCartLine, type CartLine } from "../src/lib/cart.ts";
import { clockDate, clockInstant, restoreTestClock, startTestClock } from "./helpers/test-clock.ts";

startTestClock();
after(() => restoreTestClock());

const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function line(partial: Partial<CartLine> = {}): CartLine {
  return {
    itemId: ITEM,
    vendorSlug: "kind-bakery",
    vendorName: "Kind Bakery",
    marketSlug: "st-lawrence-market",
    marketName: "St. Lawrence Market",
    date: clockDate(0),
    kind: "pickup",
    quantity: 1,
    name: "Sourdough",
    priceCents: 800,
    reserve: false,
    startsAt: clockInstant(clockDate(0), "09:00"),
    endsAt: clockInstant(clockDate(0), "19:00"),
    orderBy: clockInstant(clockDate(0), "18:00"),
    ...partial,
  };
}

const offer = {
  itemId: ITEM,
  name: "Sourdough",
  vendorSlug: "kind-bakery",
  vendorName: "Kind Bakery",
  imageUrl: null,
  priceCents: 900,
  reserve: false,
  cart: true,
  phoneListed: true,
  options: [{
    key: `st-lawrence-market|${clockDate(0)}|pickup`,
    marketSlug: "st-lawrence-market",
    marketName: "St. Lawrence Market",
    date: clockDate(0),
    kind: "pickup" as const,
    startsAt: line().startsAt,
    endsAt: line().endsAt,
    orderBy: line().orderBy,
  }],
};

test("buy state covers link, missing, stepper, add and choose", () => {
  assert.equal(buyState({ mounted: false, offerState: "ready", offer, lines: [] }).kind, "link");
  assert.equal(buyState({ mounted: true, offerState: "missing", offer: null, lines: [] }).kind, "missing");
  assert.equal(buyState({ mounted: true, offerState: "ready", offer, lines: [line()] }).kind, "stepper");
  assert.equal(buyState({ mounted: true, offerState: "ready", offer, lines: [] }).kind, "add");
  assert.equal(buyState({
    mounted: true,
    offerState: "ready",
    offer: { ...offer, options: [...offer.options, { ...offer.options[0]!, key: "other", date: clockDate(1) }] },
    lines: [],
  }).kind, "choose");
  assert.equal(buyLabel({ kind: "add", optionIndex: 0 }, "Sourdough", false), "Add Sourdough");
  assert.equal(buyLabel({ kind: "choose" }, "Cider", true), "Reserve Cider, choose pickup");
});

test("a price change stays until it is accepted, and a refresh after an add keeps the new line", () => {
  const added = addCartLine(emptyCart(), line());
  const refreshed = mergeLiveOffers(added.state, new Map([[ITEM, offer]]));
  assert.equal(refreshed.lines[0]?.priceCents, 800);
  assert.equal(refreshed.lines[0]?.newPriceCents, 900);
  const accepted = acceptNewPrice(refreshed, `${ITEM}|kind-bakery|st-lawrence-market|${clockDate(0)}|pickup`);
  assert.equal(accepted.lines[0]?.priceCents, 900);
  assert.equal(accepted.lines[0]?.newPriceCents, null);
  const later = addCartLine(accepted, line({ itemId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Jam" }));
  const again = mergeLiveOffers(later.state, new Map([[ITEM, { ...offer, priceCents: 900 }]]));
  assert.equal(again.lines.length, 2);
});

test("a bad line is invalid, and a new date replaces the old line", () => {
  assert.equal(addCartLine(emptyCart(), { ...line(), quantity: 0 }).result, "invalid");
  const cart = addCartLine(emptyCart(), line()).state;
  const replaced = replaceCartLine(cart, `${ITEM}|kind-bakery|st-lawrence-market|${clockDate(0)}|pickup`, line({ date: clockDate(1) }));
  assert.equal(replaced.state.lines[0]?.date, clockDate(1));
  assert.equal(replaced.state.lines.length, 1);
});
