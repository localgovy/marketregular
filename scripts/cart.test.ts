import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addCartLine,
  applyQuotedPrices,
  attemptFor,
  cartTotals,
  emptyCart,
  groupCart,
  lineKey,
  mergeLiveOffers,
  newerCart,
  parseCart,
  readCartJson,
  readStoredCart,
  removeCartLine,
  removeOrderedLines,
  restoreCartLine,
  setCartQuantity,
  type CartLine,
} from "../src/lib/cart.ts";
import { serviceFeeCents } from "../src/lib/selling.ts";

const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    itemId: ITEM,
    vendorSlug: "kind-bakery",
    vendorName: "Kind Bakery",
    marketSlug: "evergreen-brick-works-saturday-farmers-market",
    marketName: "Evergreen Brick Works",
    date: "2026-12-26",
    kind: "pickup",
    quantity: 1,
    name: "Sourdough",
    priceCents: 800,
    reserve: false,
    startsAt: "2026-12-26T13:00:00.000Z",
    endsAt: "2026-12-26T19:00:00.000Z",
    orderBy: "2026-12-26T18:25:00.000Z",
    ...overrides,
  };
}

function add(state: ReturnType<typeof emptyCart>, incoming: CartLine) {
  return addCartLine(state, incoming).state;
}

test("the same item on the same date merges, and a different date does not", () => {
  const once = add(emptyCart(), line());
  const twice = add(once, line({ quantity: 2 }));
  assert.equal(twice.lines.length, 1);
  assert.equal(twice.lines[0]?.quantity, 3);
  const otherDay = add(twice, line({ date: "2027-01-02", kind: "preorder" }));
  assert.equal(otherDay.lines.length, 2);
});

test("pickup and preorder on the same date stay separate", () => {
  const cart = add(add(emptyCart(), line()), line({ kind: "preorder" }));
  assert.equal(cart.lines.length, 2);
  assert.notEqual(lineKey(cart.lines[0]!), lineKey(cart.lines[1]!));
});

test("quantity stays between 1 and 20, and undo restores a removed line", () => {
  const added = add(emptyCart(), line({ quantity: 20 }));
  assert.equal(setCartQuantity(added, lineKey(line()), 21), added);
  const capped = addCartLine(added, line({ quantity: 1 }));
  assert.equal(capped.result, "max_quantity");
  assert.equal(capped.state.lines[0]?.quantity, 20);
  const removed = removeCartLine(capped.state, lineKey(line()));
  assert.equal(removed.state.lines.length, 0);
  const undone = restoreCartLine(removed.state, removed.removed!);
  assert.equal(undone.lines[0]?.quantity, 20);
});

test("a damaged saved cart becomes an empty cart", () => {
  assert.deepEqual(readCartJson("{"), emptyCart());
  assert.deepEqual(parseCart({ lines: [{ itemId: "nope" }] }).lines, []);
  assert.deepEqual(readStoredCart({ getItem() { throw new Error("blocked"); } }), emptyCart());
});

test("two tabs keep the newer revision", () => {
  const local = add(emptyCart(), line());
  const remote = add(local, line({ itemId: OTHER, name: "Jam" }));
  assert.equal(newerCart(local, remote).lines.length, 2);
  assert.equal(newerCart(remote, local).lines.length, 2);
});

test("two tabs that each add from the latest stored cart keep both items", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem(key: string) { return store.get(key) ?? null; },
    setItem(key: string, value: string) { store.set(key, value); },
  };
  const first = addCartLine(readStoredCart(storage), line());
  storage.setItem("mr-cart-v2", JSON.stringify(first.state));
  const second = addCartLine(readStoredCart(storage), line({ itemId: OTHER, name: "Jam" }));
  storage.setItem("mr-cart-v2", JSON.stringify(second.state));
  assert.equal(readStoredCart(storage).lines.length, 2);
});

test("a live offer updates the price and marks a missing date without deleting the line", () => {
  const cart = add(add(emptyCart(), line()), line({ itemId: OTHER, name: "Jam", priceCents: 600 }));
  const next = mergeLiveOffers(cart, new Map([
    [ITEM, {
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
        key: "evergreen-brick-works-saturday-farmers-market|2026-12-26|pickup",
        marketSlug: "evergreen-brick-works-saturday-farmers-market",
        marketName: "Evergreen Brick Works",
        date: "2026-12-26",
        kind: "pickup",
        startsAt: line().startsAt,
        endsAt: line().endsAt,
        orderBy: line().orderBy,
      }],
    }],
    [OTHER, null],
  ]));
  assert.equal(next.lines.length, 2);
  assert.equal(next.lines[0]?.priceCents, 800);
  assert.equal(next.lines[0]?.newPriceCents, 900);
  assert.equal(next.lines[1]?.unavailable, true);
});

test("ordered lines leave, and a later add stays", () => {
  const cart = add(add(emptyCart(), line()), line({ itemId: OTHER, name: "Jam" }));
  const left = removeOrderedLines(cart, [line()]);
  assert.equal(left.lines.length, 1);
  assert.equal(left.lines[0]?.itemId, OTHER);
});

test("the same checkout payload reuses the attempt", () => {
  const first = attemptFor(null, "{\"a\":1}");
  const again = attemptFor(first, "{\"a\":1}");
  const changed = attemptFor(first, "{\"a\":2}");
  assert.equal(again.id, first.id);
  assert.notEqual(changed.id, first.id);
});

test("service fees follow the stall subtotal", () => {
  assert.equal(serviceFeeCents(1499), 50);
  assert.equal(serviceFeeCents(1500), 99);
  const cart = add(emptyCart(), line({ priceCents: 1499 }));
  assert.equal(cartTotals(cart).serviceFeeCents, 50);
  const groups = groupCart(add(cart, line({ date: "2027-01-02", kind: "preorder", priceCents: 1500 })));
  assert.equal(groups.length, 2);
  assert.equal(groups[1]?.serviceFeeCents, 99);
});

test("quoted prices still update a line", () => {
  const cart = add(emptyCart(), line());
  const next = applyQuotedPrices(cart, [{ itemId: ITEM, priceCents: 850, available: true }]);
  assert.equal(next.lines[0]?.priceCents, 800);
  assert.equal(next.lines[0]?.newPriceCents, 850);
});
