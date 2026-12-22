-- Existing menu saves must carry the revision the editor loaded.
-- Another tab cannot overwrite an imported price with a stale form.
-- The previous 15-argument function is removed so an update cannot skip the check.

create schema if not exists import_private;
revoke all on schema import_private from public, anon, authenticated;

create or replace function import_private.menu_revision(
  p_id uuid,
  p_name text,
  p_price_cents integer,
  p_for_sale boolean,
  p_contains_alcohol boolean,
  p_product_category text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(
    lower(p_id::text) || E'\n' ||
    coalesce(p_name, '') || E'\n' ||
    coalesce(p_price_cents::text, '') || E'\n' ||
    case when coalesce(p_for_sale, false) then '1' else '0' end || E'\n' ||
    case when coalesce(p_contains_alcohol, false) then '1' else '0' end || E'\n' ||
    coalesce(p_product_category, '')
  );
$$;

revoke all on function import_private.menu_revision(uuid, text, integer, boolean, boolean, text) from public, anon, authenticated;

create or replace function import_private.fold_label(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(
    regexp_replace(
      lower(pg_catalog.normalize(coalesce(p_text, ''), 'NFKD')),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  );
$$;

revoke all on function import_private.fold_label(text) from public, anon, authenticated;

drop function if exists public.save_owned_menu_item(
  uuid, uuid, text, text, integer, text, text[], boolean, boolean, boolean, boolean, text, text, integer, boolean
);

create function public.save_owned_menu_item(
  p_vendor_id uuid,
  p_item_id uuid,
  p_name text,
  p_description text,
  p_price_cents integer,
  p_season text,
  p_dietary text[],
  p_for_sale boolean default false,
  p_offer_delivery boolean default false,
  p_offer_pickup boolean default false,
  p_offer_preorder boolean default false,
  p_offer_terms text default null,
  p_menu_section text default null,
  p_menu_section_order integer default null,
  p_contains_alcohol boolean default false,
  p_expected_revision text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_name text;
  v_description text;
  v_season text;
  v_dietary text[];
  v_section text;
  v_order smallint;
  v_terms text;
  v_for_sale boolean;
  v_pickup boolean;
  v_preorder boolean;
  v_alcohol boolean;
  v_id uuid;
  v_revision text;
begin
  if auth.uid() is null or public.password_change_pending() or not public.owns_vendor(p_vendor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from public.vendors where id = p_vendor_id for update;

  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) < 1 or char_length(v_name) > 160 then
    raise exception 'Add an item name' using errcode = 'P0001';
  end if;

  v_description := nullif(btrim(coalesce(p_description, '')), '');
  if v_description is not null and char_length(v_description) > 2000 then
    raise exception 'Keep the description shorter' using errcode = 'P0001';
  end if;

  if p_price_cents is not null and (p_price_cents < 0 or p_price_cents > 1000000) then
    raise exception 'That price is not allowed' using errcode = 'P0001';
  end if;

  v_season := nullif(btrim(coalesce(p_season, '')), '');
  if v_season is not null and char_length(v_season) > 120 then
    raise exception 'Keep the season shorter' using errcode = 'P0001';
  end if;

  v_dietary := public.portal_tags(p_dietary, 12);

  v_section := nullif(btrim(coalesce(p_menu_section, '')), '');
  if v_section is not null and char_length(v_section) > 40 then
    raise exception 'Keep the section name shorter' using errcode = 'P0001';
  end if;

  v_order := p_menu_section_order;
  if v_section is null then
    v_order := null;
  elsif v_order is not null and (v_order < 1 or v_order > 5) then
    raise exception 'Those sections are not allowed' using errcode = 'P0001';
  end if;

  v_terms := nullif(btrim(coalesce(p_offer_terms, '')), '');
  if v_terms is not null and char_length(v_terms) > 4000 then
    raise exception 'Keep the terms shorter' using errcode = 'P0001';
  end if;

  v_pickup := coalesce(p_offer_pickup, false);
  v_preorder := coalesce(p_offer_preorder, false);
  if coalesce(p_for_sale, false) and not (v_pickup or v_preorder) then
    raise exception 'Pick pickup or preorder' using errcode = 'P0001';
  end if;
  if coalesce(p_for_sale, false) and (p_price_cents is null or p_price_cents < 100) then
    raise exception 'A sale needs a price of at least $1.00' using errcode = 'P0001';
  end if;
  v_for_sale := coalesce(p_for_sale, false);
  v_alcohol := coalesce(p_contains_alcohol, false);

  if p_item_id is null then
    if (select count(*) from public.vendor_menus where vendor_id = p_vendor_id) >= 80 then
      raise exception 'Menu is full' using errcode = 'P0001';
    end if;
    insert into public.vendor_menus (
      vendor_id, name, description, price_cents, season, dietary,
      for_sale, offer_delivery, offer_pickup, offer_preorder, offer_terms,
      menu_section, menu_section_order, contains_alcohol
    )
    values (
      p_vendor_id, v_name, v_description, p_price_cents, v_season, v_dietary,
      v_for_sale, false, v_pickup, v_preorder, v_terms,
      v_section, v_order, v_alcohol
    )
    returning id into v_id;
    return v_id;
  end if;

  select import_private.menu_revision(id, name, price_cents, for_sale, contains_alcohol, product_category)
    into v_revision
  from public.vendor_menus
  where id = p_item_id and vendor_id = p_vendor_id
  for update;
  if v_revision is null then
    raise exception 'That item is missing' using errcode = 'P0001';
  end if;
  if p_expected_revision is distinct from v_revision then
    raise exception 'This item changed' using errcode = 'P0001';
  end if;

  update public.vendor_menus
  set
    name = v_name,
    description = v_description,
    price_cents = p_price_cents,
    season = v_season,
    dietary = v_dietary,
    for_sale = v_for_sale,
    offer_delivery = false,
    offer_pickup = v_pickup,
    offer_preorder = v_preorder,
    offer_terms = v_terms,
    menu_section = v_section,
    menu_section_order = v_order,
    contains_alcohol = v_alcohol
  where id = p_item_id
    and vendor_id = p_vendor_id
  returning id into v_id;

  if v_id is null then
    raise exception 'That item is missing' using errcode = 'P0001';
  end if;
  return v_id;
end;
$fn$;

revoke all on function public.save_owned_menu_item(
  uuid, uuid, text, text, integer, text, text[], boolean, boolean, boolean, boolean, text, text, integer, boolean, text
) from public, anon;
grant execute on function public.save_owned_menu_item(
  uuid, uuid, text, text, integer, text, text[], boolean, boolean, boolean, boolean, text, text, integer, boolean, text
) to authenticated;
