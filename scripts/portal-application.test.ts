import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { marketPortalLetter } from "../src/lib/market-portal-mail.ts";
import {
  clipOrganizationName,
  decodePortalOrgCookie,
  portalApplicationNext,
  portalAuthFinishPlan,
  portalHomePath,
  portalRequestAwaitingAssignment,
  portalRequestId,
  portalRequestFromPath,
  portalSignupDestination,
  portalSignupRecord,
  readPortalSignupIntent,
} from "../src/lib/portal-application.ts";
import { portalApplicationNotice, portalDeclineLetter } from "../src/lib/portal-application-mail.ts";
import { decidedApplicationHref, deliverPortalDecisionNotice, portalDecisionNotice } from "../src/lib/portal-decision-notice.ts";
import { savePortalApplication } from "../src/lib/save-portal-application.ts";
import { vendorPortalLetter } from "../src/lib/vendor-portal-mail.ts";

test("an owned listing is no longer waiting on assignment", () => {
  const market = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assert.equal(portalRequestAwaitingAssignment(null, [market]), true);
  assert.equal(portalRequestAwaitingAssignment(market, []), true);
  assert.equal(portalRequestAwaitingAssignment(market, [market]), false);
  assert.equal(portalRequestAwaitingAssignment("55555555-5555-4555-8555-555555555555", [market]), true);
});

test("a portal callback files an organization only when no listing was chosen", () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assert.deepEqual(portalAuthFinishPlan("/vendor", null, "River Fruit"), {
    markPassword: true,
    listing: null,
    signup: null,
    organization: { kind: "vendor", organizationName: "River Fruit" },
  });
  assert.deepEqual(portalAuthFinishPlan("/market/", null, "  Withrow  "), {
    markPassword: true,
    listing: null,
    signup: null,
    organization: { kind: "market", organizationName: "Withrow" },
  });
  const listing = portalAuthFinishPlan(`/market?request=${id}`, null, "River Fruit");
  assert.equal(listing.markPassword, true);
  assert.equal(listing.organization, null);
  assert.deepEqual(listing.listing, { kind: "market", requestId: id });
  const editor = portalAuthFinishPlan(`/vendor/${id}`, null, "River Fruit");
  assert.equal(editor.markPassword, true);
  assert.equal(editor.organization, null);
  assert.equal(editor.listing, null);
  const shopper = portalAuthFinishPlan("/account", null, "River Fruit");
  assert.equal(shopper.markPassword, false);
  assert.equal(shopper.organization, null);
  const stored = portalAuthFinishPlan(
    "/vendor",
    { portal_signup: portalSignupRecord("vendor", null, "Withrow") },
    "River Fruit",
  );
  assert.equal(stored.signup?.organizationName, "Withrow");
  assert.deepEqual(stored.organization, { kind: "vendor", organizationName: "River Fruit" });
});

test("portal paths keep a listing request and drop a bad id", () => {
  assert.equal(portalHomePath("vendor", null), "/vendor");
  assert.equal(
    portalHomePath("market", "55555555-5555-4555-8555-555555555555"),
    "/market?request=55555555-5555-4555-8555-555555555555",
  );
  assert.equal(portalHomePath("vendor", "not-an-id"), "/vendor");
  assert.equal(portalRequestId(" 44444444-4444-4444-8444-444444444444 "), "44444444-4444-4444-8444-444444444444");
  assert.equal(portalRequestId("../admin"), null);
});

test("the callback retry leads back to the same listing, not a second signup", () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const intent = portalRequestFromPath(`/vendor?request=${id.toUpperCase()}`);
  assert.deepEqual(intent, { kind: "vendor", requestId: id });
  assert.equal(portalSignupDestination(intent!, false), `/vendor?request=${id}`);
  assert.equal(portalSignupDestination(intent!, true), `/vendor?request=${id}&error=request#request`);
  assert.equal(portalSignupDestination({ kind: "market", requestId: null }, true), "/market?error=request#request");
});

test("an account only offers an editor link for current ownership", () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const app = { kind: "market", status: "approved", assigned_target_id: id } as const;
  assert.equal(portalApplicationNext(app, new Set([id])).href, `/market/${id}`);
  assert.deepEqual(portalApplicationNext(app, new Set()), {
    status: "Previously approved",
    href: "/market",
    label: "Manage listings",
  });
  assert.equal(portalApplicationNext({ ...app, status: "pending" }, new Set()).href, "/market#request");
  assert.equal(portalApplicationNext({ ...app, status: "rejected" }, new Set()).href, "/market#request");
});

test("organization names are trimmed and a cookie round-trips", () => {
  assert.equal(clipOrganizationName("  Peach   Stand \n"), "Peach Stand");
  assert.equal(clipOrganizationName("   "), null);
  assert.equal(clipOrganizationName("a".repeat(200))?.length, 120);
  const encoded = encodeURIComponent("Peach Stand");
  assert.equal(decodePortalOrgCookie(encoded), "Peach Stand");
  assert.equal(decodePortalOrgCookie("%"), null);
});

test("email confirmation can rebuild the portal request without granting access", () => {
  const record = portalSignupRecord("vendor", "44444444-4444-4444-8444-444444444444", null);
  assert.deepEqual(readPortalSignupIntent({ portal_signup: record, role: "user" }), {
    kind: "vendor",
    requestId: "44444444-4444-4444-8444-444444444444",
    organizationName: null,
  });
  assert.deepEqual(readPortalSignupIntent({ portal_signup: portalSignupRecord("market", null, "Withrow") }), {
    kind: "market",
    requestId: null,
    organizationName: "Withrow",
  });
  assert.equal(readPortalSignupIntent({ portal_signup: { kind: "vendor" } }), null);
  assert.equal(readPortalSignupIntent({ portal_signup: null, role: "user" }), null);
  assert.equal(readPortalSignupIntent(null), null);
});

const organizationRequest = {
  userId: "11111111-1111-4111-8111-111111111111",
  kind: "vendor",
  requestId: null,
  organizationName: 'Peach & "Rye", Foods',
} as const;
const listingRequest = {
  ...organizationRequest,
  requestId: "44444444-4444-4444-8444-444444444444",
  organizationName: null,
};

type RequestRow = {
  id: string;
  user_id: string;
  kind: string;
  requested_target_id: string | null;
  organization_name: string | null;
  status: "pending" | "approved" | "rejected";
  updated_at: string;
};

function applicationStore(...rows: RequestRow[]) {
  let writes = 0;
  const supabase = createClient("https://portal.test", "key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname === "/rest/v1/rpc/insert_portal_application") {
          assert.equal(request.method, "POST");
          const args = await request.json() as {
            p_kind: string;
            p_request_id: string | null;
            p_organization_name: string | null;
            p_automatic: boolean;
          };
          const fields = {
            user_id: organizationRequest.userId,
            kind: args.p_kind,
            requested_target_id: args.p_request_id,
            organization_name: args.p_organization_name,
          };
          const sameKind = rows.filter((row) => row.user_id === fields.user_id && row.kind === fields.kind);
          const pending = sameKind.some((row) => row.status === "pending");
          if (args.p_automatic && (pending || sameKind.some((row) =>
            row.requested_target_id === fields.requested_target_id &&
            row.organization_name === fields.organization_name,
          ))) return Response.json(null);
          if (pending) {
            return Response.json({ code: "23505", message: "one pending request" }, { status: 409 });
          }
          const row = { ...fields, id: `row-${rows.length + 1}`, status: "pending" as const, updated_at: String(++writes) };
          rows.push(row);
          return Response.json(row.id);
        }
        assert.equal(url.pathname, "/rest/v1/portal_applications");
        const filters = [...url.searchParams].filter(([key]) => key !== "select" && key !== "limit");
        const matches = (row: RequestRow) =>
          filters.every(([key, filter]) => {
            const value = row[key as keyof RequestRow];
            if (filter === "is.null") return value === null;
            assert.ok(filter.startsWith("eq."));
            return value === filter.slice(3);
          });
        if (request.method === "GET") {
          const found = rows.filter(matches);
          return Response.json(url.searchParams.has("limit") ? found.slice(0, 1) : found);
        }
        const fields = await request.json() as RequestRow;
        assert.equal(request.method, "PATCH");
        assert.equal(url.searchParams.get("status"), "eq.pending");
        const candidates = rows.filter(matches);
        for (const row of candidates) Object.assign(row, fields, { updated_at: String(++writes) });
        return Response.json(candidates.map(({ id }) => ({ id })));
      },
    },
  });
  return { rows, supabase, writes: () => writes };
}

function existingRequest(status: RequestRow["status"]): RequestRow {
  return {
    id: "row-1",
    user_id: organizationRequest.userId,
    kind: organizationRequest.kind,
    requested_target_id: null,
    organization_name: organizationRequest.organizationName,
    status,
    updated_at: "0",
  };
}

function raceWrites(count: number) {
  const ready = Promise.withResolvers<void>();
  return async () => {
    if (--count === 0) ready.resolve();
    await ready.promise;
    return null;
  };
}

test("racing confirm, PKCE and form inserts elect only one notice sender", async () => {
  const store = applicationStore();
  const prepare = raceWrites(3);
  const results = await Promise.all(
    [true, true, false].map((automatic) =>
      savePortalApplication(store.supabase, { ...listingRequest, automatic }, prepare),
    ),
  );
  assert.deepEqual(results.map(({ error }) => error), [null, null, null]);
  assert.equal(results.filter(({ changed }) => changed).length, 1);
  assert.equal(store.rows.length, 1);
  assert.equal(store.rows[0].requested_target_id, listingRequest.requestId);
  assert.equal(store.writes(), 1);
});

test("a callback does not replace a pending form request; racing explicit replacements change it once", async () => {
  const existing = existingRequest("pending");
  const store = applicationStore(existing);
  const callback = await savePortalApplication(store.supabase, { ...listingRequest, automatic: true }, async () => {
    assert.fail("a callback must not prepare a write over an existing request");
  });
  assert.deepEqual(callback, { changed: false, error: null });
  const prepare = raceWrites(2);
  const request = { ...listingRequest, automatic: false };
  const results = await Promise.all([
    savePortalApplication(store.supabase, request, prepare),
    savePortalApplication(store.supabase, request, prepare),
  ]);
  assert.deepEqual(results.map(({ error }) => error), [null, null]);
  assert.equal(results.filter(({ changed }) => changed).length, 1);
  assert.equal(store.rows.length, 1);
  assert.equal(existing.requested_target_id, listingRequest.requestId);
  assert.equal(existing.organization_name, null);
  assert.equal(store.writes(), 1);
});

test("settled callbacks are no-ops, but a rejected applicant can explicitly apply again", async () => {
  for (const status of ["approved", "rejected"] as const) {
    const existing = existingRequest(status);
    const store = applicationStore(existing);
    const result = await savePortalApplication(store.supabase, { ...organizationRequest, automatic: true }, async () => {
      assert.fail("a settled callback must not prepare a write");
    });
    assert.deepEqual(result, { changed: false, error: null });
    assert.equal(store.writes(), 0);
    if (status === "rejected") {
      const request = { ...organizationRequest, automatic: false };
      assert.deepEqual(await savePortalApplication(store.supabase, request, async () => null), { changed: true, error: null });
      assert.deepEqual(await savePortalApplication(store.supabase, request, async () => {
        assert.fail("a duplicate pending request must not prepare a write");
      }), { changed: false, error: null });
      assert.equal(store.rows[1].status, "pending");
    }
    assert.deepEqual(existing, existingRequest(status));
  }
});

test("a callback does not reopen a request filed and decided while it was preparing to write", async () => {
  const store = applicationStore();
  const result = await savePortalApplication(store.supabase, { ...organizationRequest, automatic: true }, async () => {
    store.rows.push(existingRequest("rejected"));
    return null;
  });
  assert.deepEqual(result, { changed: false, error: null });
  assert.deepEqual(store.rows, [existingRequest("rejected")]);
  assert.equal(store.writes(), 0);
});

test("a decision during form preparation cannot resurrect the decided request", async () => {
  const existing = existingRequest("pending");
  const store = applicationStore(existing);
  const result = await savePortalApplication(store.supabase, { ...listingRequest, automatic: false }, async () => {
    existing.status = "rejected";
    return null;
  });
  assert.equal(result.error, "That request is already decided.");
  assert.equal(result.changed, false);
  assert.deepEqual(store.rows, [existingRequest("rejected")]);
  assert.equal(store.writes(), 0);
});

test("assignment mail does not talk about a claim or replace the password", () => {
  const stall = vendorPortalLetter();
  const market = marketPortalLetter();
  assert.equal(stall.text.includes("Your request has been approved"), true);
  assert.equal(market.text.includes("Your request has been approved"), true);
  assert.equal(stall.subject, "Welcome to MarketRegular!");
  assert.equal(market.subject, "Welcome to MarketRegular!");
  assert.equal(stall.text.toLowerCase().includes("claim"), false);
  assert.equal(market.text.toLowerCase().includes("claim"), false);
  assert.equal(stall.text.includes("Password:"), false);
  assert.equal(market.text.includes("Password:"), false);
});

test("a turned-down request tells them they can ask again", () => {
  const stall = portalDeclineLetter("vendor");
  const market = portalDeclineLetter("market");
  assert.equal(stall.text.includes("couldn't assign a vendor"), true);
  assert.equal(market.text.includes("couldn't assign a market"), true);
  assert.equal(stall.text.includes("send another request"), true);
  assert.equal(stall.text.toLowerCase().includes("claim"), false);
  assert.equal(stall.html.includes("<"), true);
  const notice = portalApplicationNotice({
    kind: "vendor",
    name: "Ada <script>",
    email: "ada@example.com",
    organizationName: null,
    listingName: "Peach & Rye",
    listingUrl: "https://www.marketregular.com/vendors/peach",
  });
  assert.equal(notice.html.includes("Ada &lt;script&gt;"), true);
  assert.equal(notice.html.includes("<script>"), false);
  assert.equal(notice.subject.includes("Peach & Rye"), true);
  assert.match(notice.html, /\/admin\/applications/);
});

test("approval and decline are still recorded when mail fails or gets retried", async () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const recipient = async () => "applicant@example.test";
  const failure = await deliverPortalDecisionNotice(recipient, async () => { throw new Error("mail down"); });
  assert.equal(failure, "failed");
  assert.match(decidedApplicationHref(id, failure), /\?application=.*&notice=failed$/);
  assert.match(portalDecisionNotice("market", "approved", failure).decision, /^Approved\./);
  assert.equal(portalDecisionNotice("vendor", "rejected", failure).decision, "Request turned down.");
  assert.equal(await deliverPortalDecisionNotice(async () => null, async () => {
    assert.fail("skip delivery without a recipient");
  }), "failed");
  assert.equal(await deliverPortalDecisionNotice(recipient, async (email) => {
    assert.equal(email, "applicant@example.test");
    return { sent: true };
  }), "sent");
  assert.match(marketPortalLetter(undefined, id).url, new RegExp(`/market/${id}$`));
  assert.match(marketPortalLetter("one-time password", id).url, /\/login\?next=/);
});
