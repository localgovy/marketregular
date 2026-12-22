-- Price-only import for an owned vendor menu.
-- Service role is the caller. The function still checks the named actor, password flag,
-- and current owner. It is not added to the authenticated Data API allowlist.
-- Receipts keep ids and a digest for 14 days. They do not keep names or old prices.

create table if not exists public.import_receipts (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  vendor_id uuid not null,
  idempotency_key text not null,
  digest text not null,
  item_ids uuid[] not null,
  changed_count integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (actor_id, vendor_id, idempotency_key)
);

alter table public.import_receipts enable row level security;
revoke all on table public.import_receipts from public, anon, authenticated, service_role;
grant select, insert on table public.import_receipts to service_role;

create index if not exists import_receipts_actor_created
  on public.import_receipts (actor_id, created_at desc);
create index if not exists import_receipts_expires
  on public.import_receipts (expires_at);

create or replace function import_private.actor_can_import(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users
    where id = p_actor
      and deleted_at is null
      and email_confirmed_at is not null
      and (banned_until is null or banned_until <= pg_catalog.now())
      and coalesce(raw_app_meta_data ->> 'must_set_password', '') is distinct from 'true'
  );
$$;

revoke all on function import_private.actor_can_import(uuid) from public, anon, authenticated;

create or replace function import_private.charge_owner_save(p_actor uuid, p_owner_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hour integer;
  v_day integer;
begin
  if p_owner_key is null or p_owner_key !~ '^[0-9a-f]{64}$' then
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
    return jsonb_build_object('replay', true, 'changed', v_existing.changed_count, 'ids', to_jsonb(v_existing.item_ids));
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
  where menu.for_sale = false
    and menu.contains_alcohol = false
    and coalesce(menu.product_category, '') is distinct from 'alcohol'
    and (elem->>'priceCents') ~ '^[0-9]+$'
    and (elem->>'priceCents')::integer between 1 and 1000000
    and elem->>'revision' = import_private.menu_revision(
      menu.id, menu.name, menu.price_cents, menu.for_sale, menu.contains_alcohol, menu.product_category
    );
  if v_checked is distinct from v_requested then
    raise exception 'Reload this menu and try again' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(menu.id order by menu.id), '{}')
    into v_ids
  from jsonb_array_elements(p_items) elem
  join public.vendor_menus menu
    on menu.id = (elem->>'id')::uuid
   and menu.vendor_id = p_vendor_id
  where menu.price_cents is distinct from (elem->>'priceCents')::integer;

  if coalesce(cardinality(v_ids), 0) = 0 then
    return jsonb_build_object('replay', false, 'changed', 0, 'ids', '[]'::jsonb);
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
      and menu.for_sale = false
      and menu.contains_alcohol = false
      and coalesce(menu.product_category, '') is distinct from 'alcohol'
      and menu.price_cents is distinct from requested.price_cents
      and requested.price_cents between 1 and 1000000
    returning menu.id
  )
  select count(*) into v_updated from updated;

  if v_updated is distinct from cardinality(v_ids) then
    raise exception 'Reload this menu and try again' using errcode = 'P0001';
  end if;

  insert into public.import_receipts (
    actor_id, vendor_id, idempotency_key, digest, item_ids, changed_count, expires_at
  )
  values (
    p_actor, p_vendor_id, p_idempotency_key, p_digest, v_ids, v_updated, pg_catalog.now() + interval '14 days'
  );

  return jsonb_build_object('replay', false, 'changed', v_updated, 'ids', to_jsonb(v_ids));
end;
$fn$;

revoke all on function public.commit_vendor_import_prices(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.commit_vendor_import_prices(uuid, uuid, text, text, text, jsonb) to service_role;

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
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not import_private.actor_can_import(p_actor) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.vendors
    where id = p_vendor_id and claimed_by = p_actor
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select item_ids into v_ids
  from public.import_receipts
  where actor_id = p_actor
    and vendor_id = p_vendor_id
    and idempotency_key = p_idempotency_key
    and expires_at > pg_catalog.now();
  if v_ids is null then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', menu.id,
        'priceCents', menu.price_cents,
        'revision', import_private.menu_revision(
          menu.id, menu.name, menu.price_cents, menu.for_sale, menu.contains_alcohol, menu.product_category
        )
      ) order by menu.id)
      from public.vendor_menus menu
      where menu.vendor_id = p_vendor_id
        and menu.id = any (v_ids)
    ), '[]'::jsonb)
  );
end;
$fn$;

revoke all on function public.owner_import_receipt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.owner_import_receipt(uuid, uuid, text) to service_role;
