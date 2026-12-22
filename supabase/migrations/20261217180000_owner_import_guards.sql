-- Confirm large price swings, record the cents that changed, and delete receipts after 14 days.
-- Spreadsheet text is not stored. Service role is the caller. Cron runs the purge as the function owner.

alter table public.import_receipts
  add column if not exists old_price_cents integer[] not null default '{}',
  add column if not exists new_price_cents integer[] not null default '{}';

create or replace function import_private.menu_price_locked(
  p_for_sale boolean,
  p_contains_alcohol boolean,
  p_product_category text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_for_sale, false)
    or coalesce(p_contains_alcohol, false)
    or import_private.fold_label(coalesce(p_product_category, '')) = 'alcohol';
$$;

revoke all on function import_private.menu_price_locked(boolean, boolean, text) from public, anon, authenticated;

create or replace function import_private.extreme_price(p_current integer, p_next integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_current is null
    or p_current < 1
    or p_next >= p_current * 10
    or p_next * 10 <= p_current;
$$;

revoke all on function import_private.extreme_price(integer, integer) from public, anon, authenticated;

create or replace function import_private.charge_owner_save(p_actor uuid, p_owner_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hour integer;
  v_day integer;
  v_expected text;
begin
  v_expected := encode(
    extensions.digest(convert_to('owner:' || p_actor::text, 'utf8'), 'sha256'),
    'hex'
  );
  if p_actor is null or p_owner_key is distinct from v_expected then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(881122, pg_catalog.hashtext('owner_save:' || p_owner_key));
  select count(*) into v_hour
  from public.mail_sends
  where kind = 'owner_save'
    and key_hash = p_owner_key
    and created_at >= pg_catalog.now() - interval '1 hour';
  if v_hour >= 30 then
    return false;
  end if;
  select count(*) into v_day
  from public.mail_sends
  where kind = 'owner_save'
    and key_hash = p_owner_key
    and created_at >= pg_catalog.now() - interval '24 hours';
  if v_day >= 150 then
    return false;
  end if;
  insert into public.mail_sends (kind, key_hash) values ('owner_save', p_owner_key);
  return true;
end;
$$;

revoke all on function import_private.charge_owner_save(uuid, text) from public, anon, authenticated;

create table if not exists import_private.import_requests (
  actor_id uuid not null,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists import_requests_actor_created
  on import_private.import_requests (actor_id, created_at desc);

revoke all on table import_private.import_requests from public, anon, authenticated;

create or replace function public.take_import_request(p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_recent integer;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_actor is null then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(881122, pg_catalog.hashtext('import-request:' || p_actor::text));
  delete from import_private.import_requests
  where actor_id = p_actor
    and created_at < pg_catalog.now() - interval '1 hour';
  select count(*)::integer into v_recent
  from import_private.import_requests
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '10 minutes';
  if v_recent >= 30 then
    return false;
  end if;
  insert into import_private.import_requests (actor_id) values (p_actor);
  return true;
end;
$fn$;

revoke all on function public.take_import_request(uuid) from public, anon, authenticated;
grant execute on function public.take_import_request(uuid) to service_role;

create or replace function import_private.priced_menu_items(p_vendor_id uuid, p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', menu.id,
      'priceCents', menu.price_cents,
      'revision', import_private.menu_revision(
        menu.id, menu.name, menu.price_cents, menu.for_sale, menu.contains_alcohol, menu.product_category
      )
    ) order by menu.id)
    from public.vendor_menus menu
    where menu.vendor_id = p_vendor_id
      and menu.id = any (p_ids)
  ), '[]'::jsonb);
$$;

revoke all on function import_private.priced_menu_items(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.commit_vendor_import_prices(
  p_actor uuid,
  p_vendor_id uuid,
  p_idempotency_key text,
  p_digest text,
  p_owner_key text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_existing public.import_receipts%rowtype;
  v_requested integer;
  v_checked integer;
  v_ids uuid[];
  v_requested_ids uuid[];
  v_old integer[];
  v_new integer[];
  v_updated integer;
  v_hour integer;
  v_day integer;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not import_private.actor_can_import(p_actor) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_idempotency_key is null
    or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,80}$'
    or p_digest is null
    or p_digest !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('import-receipt'),
    pg_catalog.hashtext(p_actor::text || ':' || p_vendor_id::text || ':' || p_idempotency_key)
  );

  if not exists (
    select 1 from public.vendors
    where id = p_vendor_id and claimed_by = p_actor
    for update
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_existing
  from public.import_receipts
  where actor_id = p_actor
    and vendor_id = p_vendor_id
    and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing.digest is distinct from p_digest then
      raise exception 'That import was already used' using errcode = 'P0001';
    end if;
    return jsonb_build_object(
      'replay', true,
      'changed', v_existing.changed_count,
      'ids', to_jsonb(v_existing.item_ids),
      'items', import_private.priced_menu_items(p_vendor_id, v_existing.item_ids)
    );
  end if;

  perform 1
  from public.vendor_menus
  where vendor_id = p_vendor_id
  order by id
  for update;

  v_requested := jsonb_array_length(p_items);
  if v_requested < 1 or v_requested > 80 then
    raise exception 'Choose 80 prices or fewer' using errcode = 'P0001';
  end if;
  if (
    select count(distinct elem->>'id')
    from jsonb_array_elements(p_items) elem
  ) is distinct from v_requested then
    raise exception 'Choose each item once' using errcode = 'P0001';
  end if;

  if exists (
    with folded as (
      select
        id,
        import_private.fold_label(name) as exact_name,
        import_private.fold_label(left(btrim(coalesce(name, '')), 120)) as saved_name
      from public.vendor_menus
      where vendor_id = p_vendor_id
    )
    select 1
    from folded target
    join folded other
      on other.id <> target.id
     and (
       (target.exact_name <> '' and other.exact_name = target.exact_name)
       or (target.saved_name <> '' and other.saved_name = target.saved_name)
     )
    where target.id in (
      select (elem->>'id')::uuid from jsonb_array_elements(p_items) elem
    )
  ) then
    raise exception 'That item is ambiguous' using errcode = 'P0001';
  end if;

  select count(*) into v_checked
  from jsonb_array_elements(p_items) elem
  join public.vendor_menus menu
    on menu.id = (elem->>'id')::uuid
   and menu.vendor_id = p_vendor_id
  where not import_private.menu_price_locked(menu.for_sale, menu.contains_alcohol, menu.product_category)
    and (elem->>'priceCents') ~ '^[0-9]+$'
    and (elem->>'priceCents')::integer between 1 and 1000000
    and elem->>'revision' = import_private.menu_revision(
      menu.id, menu.name, menu.price_cents, menu.for_sale, menu.contains_alcohol, menu.product_category
    );
  if v_checked is distinct from v_requested then
    raise exception 'Reload this menu and try again' using errcode = 'P0001';
  end if;

  select coalesce(array_agg((elem->>'id')::uuid), '{}')
    into v_requested_ids
  from jsonb_array_elements(p_items) elem;

  if exists (
    select 1
    from jsonb_array_elements(p_items) elem
    join public.vendor_menus menu
      on menu.id = (elem->>'id')::uuid
     and menu.vendor_id = p_vendor_id
    where import_private.extreme_price(menu.price_cents, (elem->>'priceCents')::integer)
      and coalesce(elem->>'confirmExtreme', '') is distinct from 'true'
  ) then
    raise exception 'Confirm this price change' using errcode = 'P0001';
  end if;

  select
    coalesce(array_agg(menu.id order by menu.id), '{}'),
    coalesce(array_agg(menu.price_cents order by menu.id), '{}'),
    coalesce(array_agg((elem->>'priceCents')::integer order by menu.id), '{}')
  into v_ids, v_old, v_new
  from jsonb_array_elements(p_items) elem
  join public.vendor_menus menu
    on menu.id = (elem->>'id')::uuid
   and menu.vendor_id = p_vendor_id
  where menu.price_cents is distinct from (elem->>'priceCents')::integer;

  if coalesce(cardinality(v_ids), 0) = 0 then
    return jsonb_build_object(
      'replay', false,
      'changed', 0,
      'ids', '[]'::jsonb,
      'items', import_private.priced_menu_items(p_vendor_id, v_requested_ids)
    );
  end if;

  select count(*) into v_hour
  from public.import_receipts
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '1 hour';
  select count(*) into v_day
  from public.import_receipts
  where actor_id = p_actor
    and created_at >= pg_catalog.now() - interval '24 hours';
  if v_hour >= 500 or v_day >= 2000 then
    raise exception 'Wait a bit, then try again' using errcode = 'P0001';
  end if;

  if not import_private.charge_owner_save(p_actor, p_owner_key) then
    raise exception 'Wait a bit, then try again' using errcode = 'P0001';
  end if;

  with requested as (
    select (elem->>'id')::uuid as id, (elem->>'priceCents')::integer as price_cents
    from jsonb_array_elements(p_items) elem
  ),
  updated as (
    update public.vendor_menus menu
    set price_cents = requested.price_cents
    from requested
    where menu.id = requested.id
      and menu.vendor_id = p_vendor_id
      and not import_private.menu_price_locked(menu.for_sale, menu.contains_alcohol, menu.product_category)
      and menu.price_cents is distinct from requested.price_cents
      and requested.price_cents between 1 and 1000000
    returning menu.id
  )
  select count(*) into v_updated from updated;

  if v_updated is distinct from cardinality(v_ids)
    or cardinality(v_old) is distinct from cardinality(v_ids)
    or cardinality(v_new) is distinct from cardinality(v_ids) then
    raise exception 'Reload this menu and try again' using errcode = 'P0001';
  end if;

  insert into public.import_receipts (
    actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, expires_at,
    old_price_cents, new_price_cents
  )
  values (
    p_actor, p_vendor_id, p_idempotency_key, p_digest, v_ids, v_updated, pg_catalog.now() + interval '14 days',
    v_old, v_new
  );

  return jsonb_build_object(
    'replay', false,
    'changed', v_updated,
    'ids', to_jsonb(v_ids),
    'items', import_private.priced_menu_items(p_vendor_id, v_requested_ids)
  );
end;
$fn$;

revoke all on function public.commit_vendor_import_prices(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.commit_vendor_import_prices(uuid, uuid, text, text, text, jsonb) to service_role;

create or replace function public.purge_import_receipts()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_deleted integer;
begin
  delete from public.import_receipts
  where expires_at <= pg_catalog.now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$fn$;

revoke all on function public.purge_import_receipts() from public, anon, authenticated;
grant execute on function public.purge_import_receipts() to service_role;

do $cron$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule(
      'import-receipt-purge-daily',
      '20 5 * * *',
      $job$select public.purge_import_receipts()$job$
    );
  end if;
end
$cron$;
