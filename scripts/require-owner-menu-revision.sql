-- Release step: do not run on the live database until the revision-aware
-- editor is deployed and older callers have been retired. Promote this SQL
-- to a timestamped migration at that point. Keep import writes off until then.
do $migration$
declare
  v_function regprocedure :=
    'public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean,text)'::regprocedure;
  v_compatible constant text :=
    'if p_expected_revision is not null and p_expected_revision is distinct from v_revision then';
  v_strict constant text := 'if p_expected_revision is distinct from v_revision then';
  v_definition text := pg_catalog.pg_get_functiondef(v_function);
begin
  if strpos(v_definition, v_strict) > 0 then
    return;
  end if;
  if length(v_definition) - length(replace(v_definition, v_compatible, '')) <> length(v_compatible) then
    raise exception 'Unexpected save_owned_menu_item guard; strict revision has not been restored';
  end if;
  execute replace(v_definition, v_compatible, v_strict);
end
$migration$;
