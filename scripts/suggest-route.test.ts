import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("suggestion routes cache a successful read and do not cache a failure", () => {
  for (const file of ["../src/app/api/suggest/route.ts", "../src/app/api/suggest/stalls/route.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /public, max-age=60, s-maxage=60, stale-while-revalidate=60/);
    assert.match(source, /cache-control": "no-store"/);
    assert.match(source, /status: 503/);
    assert.equal(source.includes("takeCatalogSlot"), false);
    assert.match(source, /takeBrowseSlot/);
    assert.equal(source.includes("takeMailSlot"), false);
  }
});

test("the feed search is one form, lists posts, and clears the address", () => {
  const feed = readFileSync(new URL("../src/components/feed-board.tsx", import.meta.url), "utf8");
  const box = readFileSync(new URL("../src/components/search-combobox.tsx", import.meta.url), "utf8");
  assert.equal(feed.includes("<form"), false);
  assert.equal(feed.includes("<li key={item.id} id={`feed-post-${item.id}`}>"), false);
  assert.match(feed, /<ReviewCard key=\{item.id\} id=\{`feed-post-\$\{item.id\}`\}/);
  assert.match(feed, /kind: "post"/);
  assert.match(feed, /onClear=\{\(\) => \{/);
  assert.match(feed, /go\(\{ \.\.\.query, q: "" \}\)/);
  assert.match(feed, /submitLabel="Find"/);
  assert.match(box, /onClear=\{onClear\}/);
  assert.match(box, /relative z-20 w-full min-w-0/);
  assert.match(box, /post: "Posts"/);
  assert.match(box, /if \(handlesPick \|\| href\.startsWith\("#"\)\) event\.preventDefault\(\)/);
});

test("suggestion reads skip the session refresh", () => {
  const proxy = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
  const suggestAt = proxy.indexOf('pathname === "/api/suggest"');
  const stallsAt = proxy.indexOf('pathname === "/api/suggest/stalls"');
  const sessionAt = proxy.indexOf("const session = await updateSession");
  assert.ok(suggestAt > 0 && suggestAt < sessionAt);
  assert.ok(stallsAt > 0 && stallsAt < sessionAt);
  const probeAt = proxy.indexOf("hasRequestProbe(request)");
  assert.ok(probeAt > 0 && probeAt < suggestAt);
});
