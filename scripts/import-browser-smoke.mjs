/**
 * Synthetic-only production-build smoke. Start the loopback fixture and Next
 * first, then pass a Playwright Core path.
 */
import assert from "node:assert/strict";

const origin = new URL(process.env.IMPORT_SMOKE_ORIGIN ?? "http://127.0.0.1:3468");
const fixtureOrigin = new URL(process.env.IMPORT_SMOKE_FIXTURE ?? "http://127.0.0.1:54329");
function loopback(url) {
  return ["localhost", "127.0.0.1"].includes(url.hostname) && url.protocol === "http:";
}
assert.ok(loopback(origin) && loopback(fixtureOrigin), "The importer smoke only runs on local HTTP.");
const fixtureResponse = await fetch(new URL("/__fixture", fixtureOrigin), { redirect: "error" });
assert.ok(fixtureResponse.ok, "Start the synthetic browser fixture before the smoke test");
const fixture = await fixtureResponse.json();
assert.equal(fixture.appOrigin, origin.origin);
assert.ok(Array.isArray(fixture.cookie) && fixture.cookie.every(({ url }) => url === origin.origin));
const reset = await fetch(new URL("/__fixture/reset", fixtureOrigin), { method: "POST", redirect: "error" });
assert.ok(reset.ok, "Could not reset the local synthetic fixture");
const playwright = process.env.IMPORT_SMOKE_PLAYWRIGHT;
assert.ok(playwright, "Set IMPORT_SMOKE_PLAYWRIGHT to the Playwright Core module path.");
const { chromium } = await import(playwright);
const itemName = "Honey 250 g";
const marker = "import-smoke-private@example.test";
const browser = await chromium.launch({
  headless: false, // Production proxy deliberately refuses HeadlessChrome.
  ...(process.env.IMPORT_SMOKE_CHROME ? { executablePath: process.env.IMPORT_SMOKE_CHROME } : {}),
});

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies(fixture.cookie);
  // Capture before blocking. Keep the synthetic browser isolated from all
  // third parties, including telemetry.
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const history = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => history.push({ url: request.url(), body: request.postData() }));

  assert.equal(new URL(fixture.vendorUrl).origin, origin.origin);
  assert.equal((await page.goto(fixture.vendorUrl))?.status(), 200);
  const vendorButton = page.getByRole("button", { name: "Update prices from a spreadsheet" });
  await vendorButton.click();
  const frame = page.frameLocator('iframe[src^="/owner-import"]');
  const textbox = frame.getByRole("textbox", { name: "Paste the cells" });
  await textbox.waitFor();
  assert.deepEqual((await frame.locator('meta[name="robots"]').getAttribute("content")).split(/,\s*/), ["noindex", "nofollow"]);
  assert.equal(await frame.locator("header, footer").count(), 0);

  async function checkPrice(amount) {
    await textbox.focus();
    await textbox.evaluate((target, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      target.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, `Product Name\tRetail Price CAD\tContact Email\n${itemName}\t$${amount}\t${marker}`);
    await frame.getByRole("button", { name: `Use ${itemName}`, exact: true }).click();
    await frame.getByRole("button", { name: "Check 1 price", exact: true }).click();
    await frame.getByRole("button", { name: "Update 1 price", exact: true }).waitFor();
  }

  await checkPrice("7.50");
  await frame.getByRole("button", { name: "Update 1 price", exact: true }).click();
  await frame.getByText("1 price saved.", { exact: true }).waitFor();
  await frame.getByRole("button", { name: "Paste again", exact: true }).click();
  await checkPrice("8.25");
  let dropped = false;
  await page.route("**/api/owner-import/commit", async (route) => {
    if (dropped) return route.fallback();
    dropped = true;
    const result = await route.fetch();
    assert.ok(result.ok(), `Synthetic commit returned ${result.status()}`);
    await route.abort();
  });
  await frame.getByRole("button", { name: "Update 1 price", exact: true }).click();
  await frame.getByText("That import was already saved.", { exact: true }).waitFor();
  assert.ok(dropped);
  await frame.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await vendorButton.evaluate((element) => element === document.activeElement), true);

  const writes = history.filter(({ url }) => url.includes("/api/owner-import/"));
  const paths = writes.map(({ url }) => new URL(url).pathname.split("/").at(-1));
  assert.deepEqual(paths, ["preview", "commit", "preview", "commit", "receipt"]);
  const parsed = writes.map(({ body }) => JSON.parse(body));
  for (const [index, path] of paths.entries()) {
    const body = parsed[index];
    assert.deepEqual(Object.keys(body).sort(), (
      path === "receipt" ? ["requestKey", "vendorId"]
        : ["items", ...(path === "commit" ? ["proof"] : []), "requestKey", "vendorId"]
    ).sort());
    if (body.items) for (const item of body.items) {
      assert.deepEqual(Object.keys(item).sort(), ["confirmExtreme", "id", "priceCents", "revision"]);
    }
  }
  assert.equal(parsed[0].requestKey, parsed[1].requestKey);
  assert.equal(parsed[2].requestKey, parsed[3].requestKey);
  assert.equal(parsed[3].requestKey, parsed[4].requestKey);
  assert.notEqual(parsed[0].requestKey, parsed[2].requestKey);
  const stateResponse = await fetch(new URL("/__fixture/state", fixtureOrigin), { redirect: "error" });
  assert.ok(stateResponse.ok);
  const state = await stateResponse.json();
  assert.equal(state.menu.find((item) => item.name === itemName)?.price_cents, 825);
  assert.equal(state.commits.length, 2);

  await page.setViewportSize({ width: 390, height: 844 });
  async function tabTo(locator, limit = 70) {
    await locator.waitFor();
    for (let i = 0; i < limit; i += 1) {
      if (await locator.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    assert.fail(`Not reachable with Tab: ${locator}`);
  }
  async function enterOn(locator) {
    await tabTo(locator);
    await page.keyboard.press("Enter");
  }

  await enterOn(vendorButton);
  await tabTo(textbox);
  await page.keyboard.insertText(`Product Name\tRetail Price CAD\tContact Email\n${itemName}\t$9.00\t${marker}`);
  await enterOn(frame.getByRole("button", { name: "Read the cells", exact: true }));
  await enterOn(frame.getByRole("button", { name: `Use ${itemName}`, exact: true }));
  await enterOn(frame.getByRole("button", { name: "Check 1 price", exact: true }));
  await enterOn(frame.getByRole("button", { name: "Update 1 price", exact: true }));
  await frame.getByText("1 price saved.", { exact: true }).waitFor();
  await enterOn(frame.getByRole("button", { name: "Done", exact: true }));
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await vendorButton.evaluate((element) => element === document.activeElement), true);
  const vendorRequestCount = history.filter(({ url }) => url.includes("/api/owner-import/")).length;
  assert.equal(vendorRequestCount, writes.length + 2);

  assert.equal(new URL(fixture.marketUrl).origin, origin.origin);
  assert.equal((await page.goto(fixture.marketUrl))?.status(), 200);
  const marketButton = page.getByRole("button", { name: "Check a vendor list" });
  await enterOn(marketButton);
  const csv = frame.locator('input[type="file"]');
  await tabTo(csv);
  assert.equal(await csv.evaluate((element) => parseFloat(getComputedStyle(element.parentElement).outlineWidth) >= 2), true);
  await csv.setInputFiles({
    name: "vendors.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Vendor Name,Decision,Stall,Confirmed Weekdays,Contact Email\nCedar Orchard,Confirmed,A1,Saturday,${marker}\nLake Bakery,Waitlisted,B2,Saturday,${marker}\n`),
  });
  await frame.getByText("Cedar Orchard", { exact: true }).first().waitFor();
  assert.equal(await frame.getByRole("button", { name: /update.*price/i }).count(), 0);
  assert.equal(await frame.locator("html").evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  await tabTo(frame.getByRole("button", { name: "Paste again", exact: true }));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await marketButton.evaluate((element) => element === document.activeElement), true);
  assert.equal(history.filter(({ url }) => url.includes("/api/owner-import/")).length, vendorRequestCount);
  assert.ok(history.every(({ url, body }) => !url.includes(marker) && !body?.includes(marker)));
  assert.ok(history.every(({ url }) => !/google-analytics|googletagmanager|vercel-scripts|\/_vercel\/insights/.test(url)));
  assert.deepEqual(errors, []);
  console.log("Browser smoke passed: signed check, save, lost-response receipt, fresh key, 390px CSV, keyboard, and request privacy.");
} finally {
  await browser.close();
}
