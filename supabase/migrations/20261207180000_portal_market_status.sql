-- The stall editor can only promise a Buy or Reserve button for a market that is
-- already on the site. Draft markets stay in the list, with their status.

do $$
declare
  definition text;
  replaced text;
begin
  select pg_get_functiondef('public.my_vendor_portal()'::regprocedure) into definition;
  if position('''market_status'', mk.status' in definition) > 0 then
    return;
  end if;
  replaced := replace(
    definition,
    '''market_city'', mk.city,',
    '''market_city'', mk.city,' || E'\n            ''market_status'', mk.status,'
  );
  if replaced = definition or position('''market_status'', mk.status' in replaced) = 0 then
    raise exception 'vendor portal market status was not added';
  end if;
  execute replaced;
end $$;

notify pgrst, 'reload schema';
