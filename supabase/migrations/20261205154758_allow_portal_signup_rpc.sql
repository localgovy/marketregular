-- The signup RPC runs as the signed-in user and checks Auth identity and RLS.
-- Allow it through PostgREST without changing any other grants or gate rules.
do $migration$
declare
  current_definition text := pg_catalog.pg_get_functiondef('public.reject_postgis_data_api()'::regprocedure);
  anchor constant text := '''stamp_onboarded_at'',';
  entry constant text := '''insert_portal_application'',';
begin
  if strpos(current_definition, entry) > 0 then
    return;
  end if;
  if strpos(current_definition, anchor) = 0 or
     length(current_definition) - length(replace(current_definition, anchor, '')) <> length(anchor) then
    raise exception 'Unexpected Data API gate; review the authenticated RPC allowlist before upgrading';
  end if;
  execute replace(current_definition, anchor, anchor || E'\n        ' || entry);
end;
$migration$;
