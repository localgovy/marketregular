-- Homepage featured photos and hero plates.
-- The app caches the result for the Toronto day and drops it with the directory tag.
-- The photo sample is materialized before the published-menu join so can_buy
-- is computed for the sample, not for every menu item.

create or replace function public.home_featured_photos(vendor_ids uuid[], seed text)
returns table (
  vendor_id uuid,
  id uuid,
  name text,
  price_cents integer,
  image_url text,
  product_category text,
  contains_alcohol boolean,
  can_buy boolean
)
language sql
stable
security invoker
set search_path = public
set statement_timeout = '8s'
as $$
  select
    pick.vendor_id,
    pick.id,
    pick.name,
    pick.price_cents,
    pick.image_url,
    pick.product_category,
    pick.contains_alcohol,
    pick.can_buy
  from (
    select requested.vendor_id
    from unnest(coalesce(vendor_ids, array[]::uuid[])) with ordinality as requested(vendor_id, ord)
    where requested.ord <= 24
  ) requested
  cross join lateral (
    select
      menu.vendor_id,
      menu.id,
      menu.name,
      menu.price_cents,
      menu.image_url,
      menu.product_category,
      menu.contains_alcohol,
      menu.can_buy
    from (
      select item.id
      from public.vendor_menus item
      join public.menu_item_photos photo
        on photo.menu_id = item.id
      where item.vendor_id = requested.vendor_id
        and photo.image_url is not null
        and length(btrim(photo.image_url)) > 0
      order by md5(convert_to(item.id::text || coalesce(seed, ''), 'UTF8'))
      limit 8
      offset 0
    ) sampled
    join public.published_menus menu
      on menu.id = sampled.id
    where menu.image_url is not null
      and length(btrim(menu.image_url)) > 0
    order by md5(convert_to(menu.id::text || coalesce(seed, ''), 'UTF8'))
    limit 2
  ) pick;
$$;

revoke all on function public.home_featured_photos(uuid[], text) from public, anon, authenticated;
grant execute on function public.home_featured_photos(uuid[], text) to service_role;

create or replace function public.home_hero_plates(seed text, take integer)
returns table (
  menu_id uuid,
  image_url text,
  vendor_id uuid,
  vendor_slug text,
  vendor_name text,
  name text,
  price_cents integer,
  product_category text,
  contains_alcohol boolean,
  can_buy boolean
)
language sql
stable
security invoker
set search_path = public
set statement_timeout = '8s'
as $$
  with sampled as materialized (
    select photo.menu_id, photo.image_url
    from public.menu_item_photos photo
    where photo.image_url is not null
      and length(btrim(photo.image_url)) > 0
    order by md5(convert_to(photo.menu_id::text || coalesce(seed, ''), 'UTF8'))
    limit least(greatest(coalesce(take, 24), 1), 24) * 2
  )
  select
    sampled.menu_id,
    sampled.image_url,
    menu.vendor_id,
    vendor.slug,
    vendor.name,
    menu.name,
    menu.price_cents,
    menu.product_category,
    menu.contains_alcohol,
    menu.can_buy
  from sampled
  join public.published_menus menu
    on menu.id = sampled.menu_id
  join public.vendors vendor
    on vendor.id = menu.vendor_id
   and vendor.status = 'published'
  where menu.name is not null
    and length(btrim(menu.name)) > 0
  order by md5(convert_to(sampled.menu_id::text || coalesce(seed, ''), 'UTF8'))
  limit least(greatest(coalesce(take, 24), 1), 24);
$$;

revoke all on function public.home_hero_plates(text, integer) from public, anon, authenticated;
grant execute on function public.home_hero_plates(text, integer) to service_role;

notify pgrst, 'reload schema';
