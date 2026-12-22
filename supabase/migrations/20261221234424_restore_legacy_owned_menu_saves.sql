-- Restore edits from the deployed app, which omits p_expected_revision.
-- Leave supplied revisions guarded. Do not enable import writes until the
-- legacy call path is retired and revisions are required again.
do $migration$
declare
  v_function regprocedure :=
    'public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean,text)'::regprocedure;
  v_strict constant text := 'if p_expected_revision is distinct from v_revision then';
  v_compatible constant text :=
    'if p_expected_revision is not null and p_expected_revision is distinct from v_revision then';
  v_definition text := pg_catalog.pg_get_functiondef(v_function);
begin
  -- Replace one known clause only; retain the signature, ownership check,
  -- validators, locks and existing execution grants.
  if strpos(v_definition, v_compatible) > 0 then
    return;
  end if;
  if length(v_definition) - length(replace(v_definition, v_strict, '')) <> length(v_strict) then
    raise exception 'Unexpected save_owned_menu_item guard; compatibility migration not applied';
  end if;
  execute replace(v_definition, v_strict, v_compatible);
end
$migration$;
