-- The public terms keep 4% of the item subtotal and no flat fee.
-- The seeded stall override was 3.5% plus 25 cents while its intro window was open.

update public.vendor_fee_overrides
set intro_bps = 400,
    standard_bps = 400,
    flat_cents = 0
where intro_bps = 350
  and standard_bps = 400
  and flat_cents = 25;
