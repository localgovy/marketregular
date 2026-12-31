-- Market product search uses the same word rules as the header.
-- A plural finds the singular, accents fold, and a query with no full match
-- falls back to items that match any word. Empty and stopword-only queries
-- still return the whole market.
-- Do not apply from the app deploy.

create or replace function public.header_query_patterns(q text) returns text[]
language sql immutable parallel safe set search_path = public as $fn$
  select coalesce(array_agg(w.token_pattern order by w.ord), '{}'::text[])
  from public.header_search_words(left(btrim(coalesce(q, '')), 80)) as w
$fn$;

revoke all on function public.header_query_patterns(text) from public, anon, authenticated;
grant execute on function public.header_query_patterns(text) to service_role;

create or replace function public.market_query_matches(p_query text, p_name text, p_vendor text) returns boolean
language sql immutable set search_path = '' as $fn$
  select coalesce(public.fold_search_text(coalesce(p_name, '') || ' ' || coalesce(p_vendor, ''))
    ~ all (public.header_query_patterns(p_query)), true)
$fn$;

revoke all on function public.market_query_matches(text, text, text) from public, anon, authenticated;
grant execute on function public.market_query_matches(text, text, text) to service_role;

drop function if exists public.list_market_products(text, text, text, text, boolean, boolean, boolean, text, text, integer);

create or replace function public.list_market_products(
  p_market_slug text,
  p_vendor_slug text default null,
  p_category text default null,
  p_q text default '',
  p_has_photo boolean default false,
  p_has_price boolean default false,
  p_pickup boolean default false,
  p_sort text default 'ranked',
  p_after text default null,
  p_lim integer default 24,
  p_day smallint default null
)
returns table (
  menu_id uuid,
  item_name text,
  product_category text,
  product_slug text,
  price_cents integer,
  vendor_id uuid,
  vendor_name text,
  vendor_slug text,
  stall text,
  days smallint[],
  image_url text,
  description text,
  dietary text[],
  can_buy boolean,
  contains_alcohol boolean,
  offer_pickup boolean,
  offer_preorder boolean,
  cursor text,
  total_count integer
)
language plpgsql
stable
set search_path = ''
as $$
declare
  lim_n integer := least(greatest(coalesce(p_lim, 24), 1), 48);
  sort_key text := case when p_sort in ('name', 'low', 'high', 'photo', 'ranked') then p_sort else 'ranked' end;
  patterns text[] := public.header_query_patterns(p_q);
  want_all boolean;
begin
  want_all := cardinality(patterns) = 0 or exists (
    select 1
    from public.markets m
    join public.market_vendors mv on mv.market_id = m.id
    join public.vendors v on v.id = mv.vendor_id and v.status = 'published'
    join public.vendor_menus vm on vm.vendor_id = v.id
    where m.slug = p_market_slug
      and m.status = 'published'
      and (p_vendor_slug is null or btrim(p_vendor_slug) = '' or v.slug = p_vendor_slug)
      and (p_day is null or p_day = any (mv.days))
      and (p_category is null or btrim(p_category) = '' or vm.product_category = p_category)
      and public.fold_search_text(vm.name || ' ' || v.name) ~ all (patterns)
  );
  return query
  with roster as (
    select
      m.id as market_id,
      mv.vendor_id,
      mv.stall,
      mv.days,
      v.name as vendor_name,
      v.slug as vendor_slug
    from public.markets m
    join public.market_vendors mv on mv.market_id = m.id
    join public.vendors v on v.id = mv.vendor_id and v.status = 'published'
    where m.slug = p_market_slug
      and m.status = 'published'
      and (p_vendor_slug is null or btrim(p_vendor_slug) = '' or v.slug = p_vendor_slug)
      and (p_day is null or p_day = any (mv.days))
  ),
  items as (
    select
      vm.id as menu_id,
      vm.name as item_name,
      vm.product_category,
      vm.product_slug,
      case
        when vm.product_category = 'alcohol' or coalesce(vm.contains_alcohol, false) then null
        else vm.price_cents
      end as price_cents,
      r.vendor_id,
      r.vendor_name,
      r.vendor_slug,
      r.stall,
      r.days,
      mip.image_url,
      vm.description,
      vm.dietary,
      coalesce(pm.can_buy, false) as can_buy,
      coalesce(vm.contains_alcohol, false) as contains_alcohol,
      coalesce(vm.offer_pickup, false) as offer_pickup,
      coalesce(vm.offer_preorder, false) as offer_preorder,
      vm.menu_section_order
    from roster r
    join public.vendor_menus vm on vm.vendor_id = r.vendor_id
    left join public.published_menus pm on pm.id = vm.id
    left join public.menu_item_photos mip on mip.menu_id = vm.id
    where btrim(vm.name) <> ''
      and (p_category is null or btrim(p_category) = '' or vm.product_category = p_category)
      and case
        when want_all then public.fold_search_text(vm.name || ' ' || r.vendor_name) ~ all (patterns)
        else public.fold_search_text(vm.name || ' ' || r.vendor_name) ~ any (patterns)
      end
      and (not p_has_photo or mip.image_url is not null)
      and (
        not p_has_price
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and coalesce(vm.contains_alcohol, false) = false
        )
      )
      and (not p_pickup or coalesce(pm.can_buy, false))
  ),
  ranked as (
    select
      items.*,
      row_number() over (
        partition by items.vendor_id
        order by
          items.can_buy desc,
          (items.image_url is not null) desc,
          items.price_cents nulls last,
          items.menu_section_order nulls last,
          items.item_name,
          items.menu_id
      ) as vendor_rank,
      case sort_key
        when 'low' then lpad(coalesce(items.price_cents, 2147483647)::text, 12, '0')
        when 'high' then lpad((2147483647 - coalesce(items.price_cents, 0))::text, 12, '0')
        when 'photo' then case when items.image_url is null then '1' else '0' end
        when 'ranked' then
          case when items.can_buy then '0' else '1' end
          || lpad(row_number() over (
            partition by items.vendor_id
            order by
              items.can_buy desc,
              (items.image_url is not null) desc,
              items.price_cents nulls last,
              items.menu_section_order nulls last,
              items.item_name,
              items.menu_id
          )::text, 6, '0')
          || case when items.image_url is null then '1' else '0' end
        else ''
      end
      || lower(items.item_name)
      || items.menu_id::text as sort_cursor,
      count(*) over () as total_count
    from items
  )
  select
    ranked.menu_id,
    ranked.item_name,
    ranked.product_category,
    ranked.product_slug,
    ranked.price_cents,
    ranked.vendor_id,
    ranked.vendor_name,
    ranked.vendor_slug,
    ranked.stall,
    ranked.days,
    ranked.image_url,
    ranked.description,
    ranked.dietary,
    ranked.can_buy,
    ranked.contains_alcohol,
    ranked.offer_pickup,
    ranked.offer_preorder,
    ranked.sort_cursor,
    ranked.total_count::integer
  from ranked
  where p_after is null or (ranked.sort_cursor collate "C") > (p_after collate "C")
  order by ranked.sort_cursor collate "C"
  limit lim_n;
end;
$$;

revoke all on function public.list_market_products(text, text, text, text, boolean, boolean, boolean, text, text, integer, smallint)
  from public, anon, authenticated;
grant execute on function public.list_market_products(text, text, text, text, boolean, boolean, boolean, text, text, integer, smallint)
  to service_role;

create or replace function public.search_market_vendors(
  p_market_slug text,
  p_q text default '',
  p_category text default null,
  p_day smallint default null
)
returns table (
  vendor_slug text,
  match_count integer,
  item_id uuid,
  item_name text,
  price_cents integer,
  image_url text,
  can_buy boolean
)
language plpgsql
stable
set search_path = ''
as $$
declare
  patterns text[] := public.header_query_patterns(p_q);
  want_all boolean;
begin
  want_all := cardinality(patterns) = 0 or exists (
    select 1
    from public.markets m
    join public.market_vendors mv on mv.market_id = m.id
    join public.vendors v on v.id = mv.vendor_id and v.status = 'published'
    join public.vendor_menus vm on vm.vendor_id = v.id
    where m.slug = p_market_slug
      and m.status = 'published'
      and (p_day is null or p_day = any (mv.days))
      and (p_category is null or btrim(p_category) = '' or vm.product_category = p_category)
      and public.fold_search_text(vm.name || ' ' || v.name) ~ all (patterns)
  );
  return query
  with roster as (
    select mv.vendor_id, v.slug as vendor_slug, v.name as vendor_name, mv.days
    from public.markets m
    join public.market_vendors mv on mv.market_id = m.id
    join public.vendors v on v.id = mv.vendor_id and v.status = 'published'
    where m.slug = p_market_slug
      and m.status = 'published'
      and (p_day is null or p_day = any (mv.days))
  ),
  matched as (
    select
      r.vendor_slug,
      vm.id as item_id,
      vm.name as item_name,
      case
        when vm.product_category = 'alcohol' or coalesce(vm.contains_alcohol, false) then null
        else vm.price_cents
      end as price_cents,
      mip.image_url,
      coalesce(pm.can_buy, false) as can_buy,
      count(*) over (partition by r.vendor_id) as match_count,
      row_number() over (
        partition by r.vendor_id
        order by coalesce(pm.can_buy, false) desc, (mip.image_url is not null) desc, vm.name, vm.id
      ) as item_rank
    from roster r
    join public.vendor_menus vm on vm.vendor_id = r.vendor_id
    left join public.published_menus pm on pm.id = vm.id
    left join public.menu_item_photos mip on mip.menu_id = vm.id
    where btrim(vm.name) <> ''
      and (p_category is null or btrim(p_category) = '' or vm.product_category = p_category)
      and case
        when want_all then public.fold_search_text(vm.name || ' ' || r.vendor_name) ~ all (patterns)
        else public.fold_search_text(vm.name || ' ' || r.vendor_name) ~ any (patterns)
      end
  )
  select
    matched.vendor_slug,
    matched.match_count::integer,
    matched.item_id,
    matched.item_name,
    matched.price_cents,
    matched.image_url,
    matched.can_buy
  from matched
  where matched.item_rank <= 3
  order by matched.vendor_slug, matched.item_rank;
end;
$$;

revoke all on function public.search_market_vendors(text, text, text, smallint)
  from public, anon, authenticated;
grant execute on function public.search_market_vendors(text, text, text, smallint)
  to service_role;

notify pgrst, 'reload schema';
