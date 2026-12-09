-- Hero plates only show a menu photo when that vendor still has a market
-- date. The window is today through the next 60 Toronto days, using the same
-- month-day season test as inSeason(): a missing or invalid bound is year-round,
-- and a season that wraps past New Year still matches. Stall weekdays only.
-- Today still counts after that session has closed. A season that resumes in
-- the spring does not. Keep this window aligned with HERO_UPCOMING_DAYS.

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
  with clock as (
    select
      (timezone('America/Toronto', now()))::date as today,
      extract(dow from (timezone('America/Toronto', now()))::date)::integer as dow
  ),
  days as (
    select
      series.day_offset,
      (clock.dow + series.day_offset) % 7 as weekday,
      to_char(clock.today + series.day_offset, 'MM-DD') as md
    from clock
    cross join lateral generate_series(0, 60) as series(day_offset)
  ),
  eligible as materialized (
    select distinct mv.vendor_id
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    join public.vendors v
      on v.id = mv.vendor_id
     and v.status = 'published'
    join public.market_schedules ms
      on ms.market_id = mv.market_id
     and ms.weekday::integer = any (mv.days::integer[])
    join days
      on days.weekday = ms.weekday::integer
    where coalesce(cardinality(mv.days), 0) > 0
      and (
        ms.season_start is null
        or ms.season_end is null
        or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
        or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
        or (
          ms.season_start <= ms.season_end
          and days.md between ms.season_start and ms.season_end
        )
        or (
          ms.season_start > ms.season_end
          and (days.md >= ms.season_start or days.md <= ms.season_end)
        )
      )
  ),
  sampled as materialized (
    select photo.menu_id, photo.image_url
    from public.menu_item_photos photo
    join public.vendor_menus item
      on item.id = photo.menu_id
    join eligible
      on eligible.vendor_id = item.vendor_id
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
