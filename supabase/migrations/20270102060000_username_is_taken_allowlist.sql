-- Handle checks run as the signed-in user. Allow username_is_taken through
-- the Data API gate without changing any other grants or gate rules.

do $migration$
declare
  current_definition text := pg_catalog.pg_get_functiondef('public.reject_postgis_data_api()'::regprocedure);
  anchor constant text := '''product_search_report''';
  entry constant text := '''product_search_report'',
        ''username_is_taken''';
begin
  if strpos(current_definition, '''username_is_taken''') > 0 then
    return;
  end if;
  if strpos(current_definition, anchor) = 0
    or length(current_definition) - length(replace(current_definition, anchor, '')) <> length(anchor) then
    raise exception 'Unexpected Data API gate; review the authenticated RPC allowlist before upgrading';
  end if;
  execute replace(current_definition, anchor, entry);
end;
$migration$;

notify pgrst, 'reload schema';
