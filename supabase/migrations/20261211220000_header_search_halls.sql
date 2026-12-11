-- Header typeahead. The stall list travels with the name lookup, so a
-- letter does not make a second request for halls. The rows, prices, and
-- order stay the ones the previous functions returned.
-- Do not apply from the app deploy.

alter function public.header_menu_hits(text) rename to header_menu_hits_core;
alter function public.header_vendor_hits(text) rename to header_vendor_hits_core;

create or replace function public.header_menu_hits(q text)
returns table (
  item_name text,
  price_cents integer,
  product_slug text,
  product_category text,
  contains_alcohol boolean,
  vendor_name text,
  vendor_slug text,
  vendor_id uuid,
  logo_url text,
  menu_id uuid,
  can_buy boolean,
  sale_price_cents integer,
  sale_product_category text,
  sale_contains_alcohol boolean,
  halls jsonb
)
language sql
stable
security invoker
set search_path = public
set statement_timeout = '3s'
as $fn$
  select
    hit.item_name,
    hit.price_cents,
    hit.product_slug,
    hit.product_category,
    hit.contains_alcohol,
    hit.vendor_name,
    hit.vendor_slug,
    hit.vendor_id,
    hit.logo_url,
    hit.menu_id,
    hit.can_buy,
    hit.sale_price_cents,
    hit.sale_product_category,
    hit.sale_contains_alcohol,
    coalesce(stall_halls.halls, '[]'::jsonb) as halls
  from public.header_menu_hits_core(q) with ordinality as hit
  left join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'market_id', mv.market_id,
          'days', coalesce(to_jsonb(mv.days), '[]'::jsonb)
        )
        order by mv.market_id
      ),
      '[]'::jsonb
    ) as halls
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    where mv.vendor_id = hit.vendor_id
  ) stall_halls on true
  order by hit.ordinality;
$fn$;

create or replace function public.header_vendor_hits(q text)
returns table (
  id uuid,
  slug text,
  name text,
  logo_url text,
  halls jsonb
)
language sql
stable
security invoker
set search_path = public
set statement_timeout = '3s'
as $fn$
  select
    hit.id,
    hit.slug,
    hit.name,
    hit.logo_url,
    coalesce(stall_halls.halls, '[]'::jsonb) as halls
  from public.header_vendor_hits_core(q) with ordinality as hit
  left join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'market_id', mv.market_id,
          'days', coalesce(to_jsonb(mv.days), '[]'::jsonb)
        )
        order by mv.market_id
      ),
      '[]'::jsonb
    ) as halls
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    where mv.vendor_id = hit.id
  ) stall_halls on true
  order by hit.ordinality;
$fn$;

revoke all on function public.header_menu_hits(text) from public, anon, authenticated;
revoke all on function public.header_vendor_hits(text) from public, anon, authenticated;
grant execute on function public.header_menu_hits(text) to service_role;
grant execute on function public.header_vendor_hits(text) to service_role;

do $check$
declare
  probe text;
  old_rows jsonb;
  new_rows jsonb;
begin
  foreach probe in array array['bread', 'pies', 'egg', 'honey', 'br', 'eg', 'apple pie', 'crème']
  loop
    select coalesce(
      jsonb_agg(jsonb_build_array(s.item_name, s.vendor_id, s.price_cents) order by s.ord),
      '[]'::jsonb
    )
    into old_rows
    from (
      select item_name, vendor_id, price_cents, row_number() over () as ord
      from public.header_menu_hits_core(probe)
    ) s;

    select coalesce(
      jsonb_agg(jsonb_build_array(s.item_name, s.vendor_id, s.price_cents) order by s.ord),
      '[]'::jsonb
    )
    into new_rows
    from (
      select item_name, vendor_id, price_cents, row_number() over () as ord
      from public.header_menu_hits(probe)
    ) s;

    if old_rows is distinct from new_rows then
      raise exception 'header menu hits changed for "%"', probe;
    end if;

    if exists (
      select 1
      from public.header_menu_hits(probe) as hit
      where hit.halls is null or jsonb_typeof(hit.halls) <> 'array'
    ) then
      raise exception 'header menu halls were not a list for "%"', probe;
    end if;

    select coalesce(
      jsonb_agg(jsonb_build_array(s.id, s.name) order by s.ord),
      '[]'::jsonb
    )
    into old_rows
    from (
      select id, name, row_number() over () as ord
      from public.header_vendor_hits_core(probe)
    ) s;

    select coalesce(
      jsonb_agg(jsonb_build_array(s.id, s.name) order by s.ord),
      '[]'::jsonb
    )
    into new_rows
    from (
      select id, name, row_number() over () as ord
      from public.header_vendor_hits(probe)
    ) s;

    if old_rows is distinct from new_rows then
      raise exception 'header vendor hits changed for "%"', probe;
    end if;

    if exists (
      select 1
      from public.header_vendor_hits(probe) as hit
      where hit.halls is null or jsonb_typeof(hit.halls) <> 'array'
    ) then
      raise exception 'header vendor halls were not a list for "%"', probe;
    end if;
  end loop;
end
$check$;

notify pgrst, 'reload schema';
