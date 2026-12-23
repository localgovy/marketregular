import assert from "node:assert/strict";
import test from "node:test";
import {
  APPROVAL_FROM_NAME,
  APPROVAL_REPLY_TO,
  approvalFromAddress,
  approvalMailerConfig,
  approvalSubject,
  cleanListingName,
} from "../src/lib/approval-mail.ts";
import { marketPortalLetter, sendMarketPortalMail } from "../src/lib/market-portal-mail.ts";
import { sellingReadyLetter, sendSellingReadyMail, sendVendorPortalMail, vendorPortalLetter } from "../src/lib/vendor-portal-mail.ts";
import { readFileSync } from "node:fs";

const VENDOR_ID = "11111111-1111-4111-8111-111111111111";
const MARKET_ID = "22222222-2222-4222-8222-222222222222";

test("standard vendor approval uses Design A copy, dashboard CTA, and preview text", () => {
  const letter = vendorPortalLetter(undefined, VENDOR_ID, {
    name: "Willow Creek Preserves",
    commerceEligible: true,
  });
  assert.equal(letter.subject, "Welcome to MarketRegular, Willow Creek Preserves!");
  assert.equal(letter.preview, "Your request has been approved. You can now manage your profile, products and markets.");
  assert.equal(letter.url, `https://www.marketregular.com/vendor/${VENDOR_ID}`);
  assert.equal(letter.text.includes("You can now manage Willow Creek Preserves on MarketRegular."), true);
  assert.equal(letter.text.includes("Welcome to MarketRegular! I'm glad to have you on board."), true);
  assert.equal(letter.text.includes("manage your products and pricing"), true);
  assert.equal(letter.text.includes("set up online pre-orders"), true);
  assert.equal(letter.text.includes("Open your dashboard"), true);
  assert.equal(letter.text.includes("I'd love to hear from you."), true);
  assert.equal(letter.html.includes("Your request has been approved"), true);
  assert.equal(letter.html.includes("<strong>Willow Creek Preserves</strong>"), true);
  assert.equal(letter.html.includes("Open your dashboard"), true);
  assert.equal(letter.html.includes("display:none"), true);
  assert.equal(letter.html.includes("https://www.marketregular.com/brand/marketregular-wordmark.png"), true);
  assert.equal(letter.html.includes("view=payments"), false);
  assert.equal(letter.html.includes("<script"), false);
});

test("standard market approval uses Design A copy and the market dashboard", () => {
  const letter = marketPortalLetter(undefined, MARKET_ID, { name: "Maplebrook Farmers' Market" });
  assert.equal(letter.subject, "Welcome to MarketRegular, Maplebrook Farmers' Market!");
  assert.equal(letter.preview, "Your request has been approved. You can now manage your market, schedule and vendor directory.");
  assert.equal(letter.url, `https://www.marketregular.com/market/${MARKET_ID}`);
  assert.equal(letter.text.includes("You can now manage Maplebrook Farmers' Market on MarketRegular."), true);
  assert.equal(letter.text.includes("vendor directory"), true);
  assert.equal(letter.text.includes("Open your dashboard"), true);
  assert.equal(letter.html.includes("<strong>Maplebrook Farmers&#39; Market</strong>") || letter.html.includes("<strong>Maplebrook Farmers' Market</strong>"), true);
  assert.equal(letter.text.includes("pre-order"), false);
});

test("admin assignment does not say a request was approved", () => {
  const stall = vendorPortalLetter(undefined, VENDOR_ID, {
    name: "Willow Creek Preserves",
    event: "assignment",
  });
  const market = marketPortalLetter(undefined, MARKET_ID, {
    name: "Maplebrook Farmers' Market",
    event: "assignment",
  });
  assert.equal(stall.text.includes("Management access has been granted"), true);
  assert.equal(market.text.includes("Management access has been granted"), true);
  assert.equal(stall.text.includes("Your request has been approved"), false);
  assert.equal(market.preview.includes("Your request has been approved"), false);
});

test("legacy password mail keeps credentials out of the subject and preview", () => {
  const password = `a<b>&"c`;
  const stall = vendorPortalLetter(password, VENDOR_ID, { name: "Willow Creek Preserves" });
  const market = marketPortalLetter(password, MARKET_ID, { name: "Maplebrook Farmers' Market" });
  assert.equal(stall.text.includes(`Password: ${password}`), true);
  assert.equal(stall.html.includes("a&lt;b&gt;&amp;&quot;c"), true);
  assert.equal(stall.html.includes(password), false);
  assert.equal(stall.subject.includes(password), false);
  assert.equal(stall.preview.includes(password), false);
  assert.equal(stall.text.includes("Sign in to get started"), true);
  assert.equal(new URL(stall.url).searchParams.get("next"), `/vendor/${VENDOR_ID}`);
  assert.equal(new URL(market.url).searchParams.get("next"), `/market/${MARKET_ID}`);
  assert.equal(market.html.includes(password), false);
});

test("missing, long, and special-character names stay well formed", () => {
  const missing = vendorPortalLetter();
  assert.equal(missing.subject, "Welcome to MarketRegular!");
  assert.equal(missing.text.includes("You can now manage your vendor profile on MarketRegular."), true);
  assert.equal(missing.subject.includes("{"), false);

  const marketMissing = marketPortalLetter();
  assert.equal(marketMissing.text.includes("You can now manage your market on MarketRegular."), true);

  const special = vendorPortalLetter(undefined, VENDOR_ID, { name: "Émilie's Bread & Butter Co." });
  assert.equal(special.subject, "Welcome to MarketRegular, Émilie's Bread & Butter Co.!");
  assert.equal(special.html.includes("Émilie's Bread &amp; Butter Co."), true);
  assert.equal(special.html.includes("<script"), false);

  const injected = vendorPortalLetter(undefined, VENDOR_ID, { name: `Ada <script>alert(1)</script>` });
  assert.equal(injected.html.includes("<script>"), false);
  assert.equal(injected.html.includes("&lt;script&gt;"), true);

  const longName = "The Northern Ontario Artisan Bread & Small Batch Preserves Company";
  const long = vendorPortalLetter(undefined, VENDOR_ID, { name: longName });
  assert.equal(long.subject.includes("Northern Ontario"), true);
  assert.equal(long.html.includes("Small Batch Preserves Company"), true);
  assert.equal(cleanListingName("   "), null);
  assert.equal(approvalSubject(null), "Welcome to MarketRegular!");
});

test("commerce copy appears only when the vendor is eligible", () => {
  const eligible = vendorPortalLetter(undefined, VENDOR_ID, {
    name: "Willow Creek Preserves",
    commerceEligible: true,
  });
  const closed = vendorPortalLetter(undefined, VENDOR_ID, {
    name: "Willow Creek Preserves",
    commerceEligible: false,
  });
  assert.equal(eligible.text.includes("set up online pre-orders"), true);
  assert.equal(closed.text.includes("set up online pre-orders"), false);
  assert.equal(closed.html.includes("Stripe"), false);
  assert.equal(eligible.html.includes("Stripe"), false);
});

test("approval sender and reply-to stay scoped to portal approval mail", () => {
  assert.equal(APPROVAL_FROM_NAME, "Noah from MarketRegular");
  assert.equal(APPROVAL_REPLY_TO, "noah@marketregular.com");
  assert.equal(
    approvalFromAddress("MarketRegular <hello@marketregular.com>"),
    "Noah from MarketRegular <hello@marketregular.com>",
  );
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.RESEND_FROM;
  process.env.RESEND_API_KEY = "re_test";
  process.env.RESEND_FROM = "MarketRegular <hello@marketregular.com>";
  try {
    assert.deepEqual(approvalMailerConfig(), {
      key: "re_test",
      from: "Noah from MarketRegular <hello@marketregular.com>",
      replyTo: "noah@marketregular.com",
    });
  } finally {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.RESEND_FROM;
    else process.env.RESEND_FROM = previousFrom;
  }

  const vendorMail = readFileSync(new URL("../src/lib/vendor-portal-mail.ts", import.meta.url), "utf8");
  const marketMail = readFileSync(new URL("../src/lib/market-portal-mail.ts", import.meta.url), "utf8");
  const orderMail = readFileSync(new URL("../src/lib/order-mail.ts", import.meta.url), "utf8");
  const declineMail = readFileSync(new URL("../src/lib/portal-application-mail.ts", import.meta.url), "utf8");
  assert.equal(vendorMail.includes("approvalMailerConfig"), true);
  assert.equal(marketMail.includes("approvalMailerConfig"), true);
  assert.equal(vendorMail.includes("replyTo: config.replyTo"), true);
  assert.equal(orderMail.includes("Noah from MarketRegular"), false);
  assert.equal(declineMail.includes("Noah from MarketRegular"), false);
  assert.equal(vendorMail.includes("sendSellingReadyMail"), true);
});

test("selling ready mail is unchanged and still points at payments", () => {
  const selling = sellingReadyLetter(VENDOR_ID);
  assert.equal(selling.subject, "Selling is on for your vendor");
  assert.equal(new URL(selling.url).searchParams.get("view"), "payments");
  assert.equal(selling.text.includes("Stripe, not MarketRegular"), true);
  assert.equal(selling.text.includes("A buyer can pay only then."), true);
});

test("approval senders still refuse to send without Resend configuration", async () => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.RESEND_FROM;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  try {
    assert.deepEqual(await sendVendorPortalMail("stall@example.com"), { sent: false });
    assert.deepEqual(await sendMarketPortalMail("market@example.com"), { sent: false });
    assert.deepEqual(await sendSellingReadyMail("stall@example.com", VENDOR_ID), { sent: false });
  } finally {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.RESEND_FROM;
    else process.env.RESEND_FROM = previousFrom;
  }
});

test("approval delivery callers still send after the database change", () => {
  const admin = readFileSync(new URL("../src/app/actions/admin.ts", import.meta.url), "utf8");
  const claim = readFileSync(new URL("../src/lib/claim-approval.ts", import.meta.url), "utf8");
  assert.equal(admin.includes('sendVendorPortalMail(email, undefined, vendorId, "assignment")'), true);
  assert.equal(admin.includes('sendMarketPortalMail(email, undefined, marketId, "assignment")'), true);
  assert.equal(admin.includes("sendVendorPortalMail(email, undefined, targetId)"), true);
  assert.equal(admin.includes("sendMarketPortalMail(email, undefined, targetId)"), true);
  assert.equal(claim.includes("sendMail(prepared.email, prepared.password ?? undefined, kind, claim.target_id)"), true);
  assert.equal(admin.includes("existingVendorRetry"), true);
});
