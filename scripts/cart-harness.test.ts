import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { loadCartModules, openHarness, seedPaidCatalog } from "./helpers/cart-harness.ts";

test("a purchase paid through recordStallCartCheckout is paid and sends one paid email", async (t) => {
  const harness = await openHarness();
  t.after(() => harness.close());
  const modules = await loadCartModules();
  const catalog = await seedPaidCatalog(harness);
  const created = await harness.db.query<{ out_purchase_id: string }>(
    "select * from public.create_web_purchase($1::jsonb, $2::jsonb)",
    [
      JSON.stringify({
        buyer_id: null,
        guest_email: "guest@example.test",
        pickup_name: "Sam",
        attempt_id: randomUUID(),
        request_hash: "hash-smoke",
      }),
      JSON.stringify([{
        vendor_id: catalog.vendor,
        seller_user_id: catalog.seller,
        market_id: catalog.market,
        market_name: "St. Lawrence Market",
        pickup_on: "2026-12-30",
        pickup_starts_at: "2026-12-30T14:00:00.000Z",
        pickup_ends_at: "2026-12-30T23:00:00.000Z",
        order_by: "2026-12-30T22:00:00.000Z",
        pickup_code: "AB12CD",
        pickup_group_id: randomUUID(),
        fulfillment: "pickup",
        fulfillment_note: null,
        status: "pending",
        subtotal_cents: 800,
        service_fee_cents: 50,
        commission_cents: 57,
        commission_bps: 400,
        flat_fee_cents: 25,
        stripe_account_id: "acct_test",
        lines: [{
          menu_item_id: catalog.item,
          item_name: "Sourdough",
          unit_price_cents: 800,
          quantity: 1,
          charge_cents: 800,
          terms_snapshot: null,
        }],
      }]),
    ],
  );
  const purchaseId = created.rows[0]!.out_purchase_id;
  const charge = await harness.db.query<{ id: string }>(
    "select id from public.vendor_charges where purchase_id = $1",
    [purchaseId],
  );
  const chargeId = charge.rows[0]!.id;
  const session = await harness.stripe.client.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        { quantity: 1, price_data: { currency: "cad", unit_amount: 800, product_data: { name: "Sourdough" } } },
        { quantity: 1, price_data: { currency: "cad", unit_amount: 50, product_data: { name: "Service fee" } } },
      ],
      metadata: { kind: "stall_cart_charge", vendor_charge_id: chargeId, vendor_id: catalog.vendor },
    },
    { stripeAccount: "acct_test", idempotencyKey: `smoke-${chargeId}` },
  );
  await harness.db.query(
    "update public.vendor_charges set stripe_checkout_session_id = $2, payment_attempt = 1 where id = $1",
    [chargeId, session.id],
  );
  const paid = harness.stripe.pay(session.id, 107);
  await modules.cartPayments.recordStallCartCheckout(paid, "acct_test");
  const row = await harness.db.query<{ status: string }>("select status from public.vendor_charges where id = $1", [chargeId]);
  assert.equal(row.rows[0]?.status, "paid");
  assert.equal(harness.mail.filter((item) => item.kind === "paid").length, 1);
});
