-- A won dispute starts a new 24 hours to confirm.
-- Open orders stay in the vendor list ahead of refunded and cancelled rows.

alter table public.orders
  add column if not exists confirm_after timestamptz;

do $$
declare
  definition text;
  replaced text;
begin
  select pg_get_functiondef('public.my_vendor_portal()'::regprocedure) into definition;
  replaced := replace(
    definition,
    'order by o.paid_at desc nulls last',
    'order by case when o.status in (''paid'', ''partially_refunded'', ''reserved'', ''refund_pending'') and o.picked_up_at is null then 0 else 1 end, o.paid_at desc nulls last'
  );
  if replaced = definition or position('o.picked_up_at is null' in replaced) = 0 then
    raise exception 'vendor portal order list was not updated';
  end if;
  execute replaced;
end $$;

notify pgrst, 'reload schema';
