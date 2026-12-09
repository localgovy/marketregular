-- Shoppers open maps from a market street. The vendor scorecard needs that address.

do $$
declare
  definition text;
  replaced text;
begin
  select pg_get_functiondef('public.my_vendor_portal()'::regprocedure) into definition;
  if position('''market_address'', mk.address' in definition) > 0 then
    return;
  end if;
  replaced := replace(
    definition,
    '''market_status'', mk.status,',
    '''market_status'', mk.status,' || E'\n            ''market_address'', mk.address,'
  );
  if replaced = definition or position('''market_address'', mk.address' in replaced) = 0 then
    raise exception 'vendor portal market address was not added';
  end if;
  execute replaced;
end $$;

notify pgrst, 'reload schema';
