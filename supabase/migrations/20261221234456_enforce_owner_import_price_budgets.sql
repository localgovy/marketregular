-- Count changed menu rows, not receipts. Keep the existing per-actor lock
-- immediately before this query, so imports on different listings serialize.
do $migration$
declare
  v_function regprocedure :=
    'public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)'::regprocedure;
  v_old constant text := $old$
  select count(*) into v_hour
  from public.import_receipts
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '1 hour';
  select count(*) into v_day
  from public.import_receipts
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '24 hours';
  if v_hour >= 500 or v_day >= 2000 then
$old$;
  v_new constant text := $new$
  select coalesce(sum(changed_count) filter (
    where created_at >= pg_catalog.now() - interval '1 hour'
  ), 0), coalesce(sum(changed_count), 0)
    into v_hour, v_day
  from public.import_receipts
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '24 hours';
  if v_hour + cardinality(v_ids) > 500 or v_day + cardinality(v_ids) > 2000 then
$new$;
  v_definition text := pg_catalog.pg_get_functiondef(v_function);
begin
  if strpos(v_definition, v_new) > 0 then
    return;
  end if;
  if strpos(v_definition, 'pg_advisory_xact_lock(881124, pg_catalog.hashtext(p_actor::text))') = 0
    or length(v_definition) - length(replace(v_definition, v_old, '')) <> length(v_old) then
    raise exception 'Unexpected owner import commit definition; price budgets not changed';
  end if;
  execute replace(v_definition, v_old, v_new);
end
$migration$;

-- A receipt retains only the original count and IDs. Recovery displays
-- current menu rows and still succeeds if a changed item was later removed.
create or replace function public.owner_import_receipt(
  p_actor uuid,
  p_vendor_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_ids uuid[];
  v_changed integer;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role'
    or not import_private.actor_can_import(p_actor) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.vendors where id = p_vendor_id and claimed_by = p_actor
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select item_ids, changed_count into v_ids, v_changed
  from public.import_receipts
  where actor_id = p_actor
    and vendor_id = p_vendor_id
    and idempotency_key = p_idempotency_key
    and expires_at > pg_catalog.now();
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'changed', v_changed,
    'items', import_private.priced_menu_items(p_vendor_id, v_ids)
  );
end
$fn$;

revoke all on function public.owner_import_receipt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.owner_import_receipt(uuid, uuid, text) to service_role;
