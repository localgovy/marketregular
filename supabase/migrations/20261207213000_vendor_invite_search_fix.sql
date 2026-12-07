-- Search has to rank before it cuts the list, or a scarce category never
-- reaches the page. Replies have to come back to the market. Word matching
-- runs as the function owner so a revoked helper still sees menus.

grant execute on function public.product_category_slugs() to authenticated;

create or replace function public.vendor_invite_word_hit(
  p_vendor_id uuid,
  p_name text,
  p_about text,
  p_word text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $hit$
  select strpos(lower(coalesce(p_name, '')), p_word) > 0
    or strpos(lower(coalesce(p_about, '')), p_word) > 0
    or exists (
      select 1
      from public.vendor_menus m
      where m.vendor_id = p_vendor_id
        and strpos(lower(m.name), p_word) > 0
    )
    or exists (
      select 1
      from public.vendor_menus m
      join public.vendor_menu_classifier_assignments a on a.menu_id = m.id
      join public.menu_classifiers c on c.slug = a.classifier_slug
      where m.vendor_id = p_vendor_id
        and c.facet in ('kind', 'origin')
        and (
          strpos(c.value, replace(p_word, ' ', '-')) > 0
          or strpos(lower(c.label), p_word) > 0
        )
    );
$hit$;

revoke all on function public.vendor_invite_word_hit(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.market_invite_desk(p_market_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  v_categories text[];
  v_message text;
begin
  if auth.uid() is null or not public.owns_market(p_market_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select categories, message_template
  into v_categories, v_message
  from public.market_invite_prefs
  where market_id = p_market_id;

  return jsonb_build_object(
    'categories', to_jsonb(coalesce(v_categories, '{}'::text[])),
    'message_template', coalesce(v_message, ''),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', row.id,
        'vendor_id', row.vendor_id,
        'vendor_name', row.vendor_name,
        'message', row.message,
        'days', row.days,
        'created_at', row.created_at
      ) order by row.created_at desc)
      from (
        select i.id, i.vendor_id, v.name as vendor_name, i.message, i.days, i.created_at
        from public.market_vendor_invites i
        join public.vendors v on v.id = i.vendor_id
        where i.market_id = p_market_id
          and i.status = 'pending'
        order by i.created_at desc
        limit 40
      ) row
    ), '[]'::jsonb),
    'replies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', row.id,
        'vendor_id', row.vendor_id,
        'vendor_name', row.vendor_name,
        'status', row.status,
        'vendor_note', row.vendor_note,
        'created_at', row.created_at
      ) order by row.responded_at desc nulls last)
      from (
        select i.id, i.vendor_id, v.name as vendor_name, i.status, i.vendor_note, i.created_at, i.responded_at
        from public.market_vendor_invites i
        join public.vendors v on v.id = i.vendor_id
        where i.market_id = p_market_id
          and i.status in ('accepted', 'declined')
        order by i.responded_at desc nulls last, i.created_at desc
        limit 20
      ) row
    ), '[]'::jsonb)
  );
end;
$fn$;

drop function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[]);

create or replace function public.search_vendors_for_market(
  p_market_id uuid,
  p_words text[],
  p_category text,
  p_hide_roster boolean,
  p_hide_pending boolean,
  p_near boolean,
  p_weekday boolean,
  p_reachable_only boolean,
  p_looking text[],
  p_sort text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  v_city text;
  v_lat double precision;
  v_lng double precision;
  v_open smallint[];
  v_looking text[];
  v_words text[];
  v_category text;
  v_sort text;
  v_result jsonb;
begin
  if auth.uid() is null or not public.owns_market(p_market_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_category is not null and btrim(p_category) <> '' then
    v_category := lower(btrim(p_category));
    if not (v_category = any (public.product_category_slugs())) then
      raise exception 'That category is not allowed' using errcode = 'P0001';
    end if;
  end if;

  v_looking := public.portal_product_categories(p_looking);
  v_sort := case when p_sort in ('name', 'nearest', 'fit') then p_sort else 'fit' end;

  select coalesce(array_agg(distinct lower(btrim(word))), '{}'::text[])
  into v_words
  from unnest(coalesce(p_words, '{}'::text[])) as word
  where char_length(lower(btrim(word))) between 2 and 40
    and lower(btrim(word)) ~ '^[a-z0-9][a-z0-9''-]*$';

  select city, lat, lng
  into v_city, v_lat, v_lng
  from public.markets
  where id = p_market_id;

  select coalesce(array_agg(distinct weekday), '{}'::smallint[])
  into v_open
  from public.market_schedules
  where market_id = p_market_id;

  with roster as (
    select vendor_id
    from public.market_vendors
    where market_id = p_market_id
  ),
  roster_counts as (
    select m.product_category as category, count(distinct m.vendor_id)::int as n
    from public.vendor_menus m
    join roster r on r.vendor_id = m.vendor_id
    where m.product_category is not null
    group by m.product_category
  ),
  menu_flags as (
    select
      m.vendor_id,
      coalesce(
        array_agg(distinct m.product_category) filter (where m.product_category is not null),
        '{}'::text[]
      ) as cats
    from public.vendor_menus m
    group by m.vendor_id
  ),
  places as (
    select
      mv.vendor_id,
      bool_or(
        m.id <> p_market_id
        and m.status = 'published'
        and btrim(coalesce(v_city, '')) <> ''
        and lower(btrim(m.city)) = lower(btrim(v_city))
      ) as same_city,
      bool_or(
        m.id <> p_market_id
        and m.status = 'published'
        and mv.days && v_open
      ) as weekday_overlap,
      min(
        case
          when m.id <> p_market_id
            and m.status = 'published'
            and v_lat is not null
            and v_lng is not null
            and m.lat is not null
            and m.lng is not null
          then round((
            6371 * acos(least(1::float8, greatest(-1::float8,
              cos(radians(v_lat)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians(v_lng))
              + sin(radians(v_lat)) * sin(radians(m.lat))
            )))
          )::numeric, 1)
        end
      ) as distance_km
    from public.market_vendors mv
    join public.markets m on m.id = mv.market_id
    group by mv.vendor_id
  ),
  latest as (
    select distinct on (vendor_id)
      vendor_id,
      id,
      status,
      vendor_note
    from public.market_vendor_invites
    where market_id = p_market_id
    order by vendor_id, created_at desc
  ),
  scored as (
    select
      v.id,
      v.slug,
      v.name,
      nullif(left(coalesce(v.about, ''), 600), '') as about,
      v.logo_url,
      coalesce(mf.cats, '{}'::text[]) as categories,
      coalesce(pl.same_city, false) as same_city,
      coalesce(pl.weekday_overlap, false) as weekday_overlap,
      (mf.vendor_id is not null) as has_menu,
      pl.distance_km,
      case
        when v.claimed_by is not null then 'inbox'
        when nullif(btrim(coalesce(v.email, '')), '') is not null then 'email'
        else 'none'
      end as reachable,
      v.invites_open,
      exists (select 1 from roster r where r.vendor_id = v.id) as on_roster,
      lt.id as invite_id,
      lt.status as invite_status,
      lt.vendor_note as invite_note,
      (
        select coalesce(max(
          case
            when cat = any (v_looking) then 1000
            when coalesce(rc.n, 0) = 0 then 400
            else greatest(0, 200 - coalesce(rc.n, 0) * 20)
          end
        ), 0)
        from unnest(coalesce(mf.cats, '{}'::text[])) as cat
        left join roster_counts rc on rc.category = cat
      ) as category_score
    from public.vendors v
    left join menu_flags mf on mf.vendor_id = v.id
    left join places pl on pl.vendor_id = v.id
    left join latest lt on lt.vendor_id = v.id
    where v.status = 'published'
      and (
        not coalesce(p_hide_roster, false)
        or not exists (select 1 from roster r where r.vendor_id = v.id)
      )
      and (
        not coalesce(p_hide_pending, false)
        or coalesce(lt.status, '') <> 'pending'
      )
      and (
        v_category is null
        or v_category = any (coalesce(mf.cats, '{}'::text[]))
      )
      and (
        cardinality(v_words) = 0
        or not exists (
          select 1
          from unnest(v_words) as word
          where not public.vendor_invite_word_hit(v.id, v.name, v.about, word)
        )
      )
      and (
        not coalesce(p_near, false)
        or coalesce(pl.same_city, false)
        or pl.distance_km <= 25
      )
      and (
        not coalesce(p_weekday, false)
        or coalesce(pl.weekday_overlap, false)
      )
      and (
        not coalesce(p_reachable_only, false)
        or v.claimed_by is not null
        or nullif(btrim(coalesce(v.email, '')), '') is not null
      )
  ),
  ranked as (
    select *
    from (
      select
        row_number() over (
          order by
            case when v_sort = 'fit' then category_score end desc nulls last,
            case when v_sort = 'fit' then (same_city)::int end desc nulls last,
            case when v_sort = 'fit' then (weekday_overlap)::int end desc nulls last,
            case when v_sort = 'fit' then (has_menu)::int end desc nulls last,
            case when v_sort = 'fit' then case when reachable = 'none' then 1 else 0 end end asc nulls last,
            case when v_sort = 'fit' then distance_km end asc nulls last,
            case when v_sort = 'nearest' then distance_km end asc nulls last,
            name asc,
            id asc
        ) as ord,
        id,
        slug,
        name,
        about,
        logo_url,
        categories,
        same_city,
        weekday_overlap,
        has_menu,
        distance_km,
        reachable,
        invites_open,
        on_roster,
        invite_id,
        invite_status,
        invite_note
      from scored
    ) numbered
    where ord <= 200
  )
  select jsonb_build_object(
    'looking_for', to_jsonb(v_looking),
    'roster_counts', coalesce((
      select jsonb_object_agg(category, n) from roster_counts
    ), '{}'::jsonb),
    'vendors', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', row.id,
          'slug', row.slug,
          'name', row.name,
          'about', row.about,
          'logo_url', row.logo_url,
          'categories', row.categories,
          'products', row.products,
          'halls', row.halls,
          'same_city', row.same_city,
          'weekday_overlap', row.weekday_overlap,
          'has_menu', row.has_menu,
          'distance_km', row.distance_km,
          'reachable', row.reachable,
          'invites_open', row.invites_open,
          'on_roster', row.on_roster,
          'invite_id', row.invite_id,
          'invite_status', row.invite_status,
          'invite_note', row.invite_note
        )
        order by row.ord
      )
      from (
        select
          r.*,
          coalesce((
            select jsonb_agg(jsonb_build_object('name', item.name, 'price_cents', item.price_cents) order by item.name)
            from (
              select m.name, m.price_cents
              from public.vendor_menus m
              where m.vendor_id = r.id
              order by m.name
              limit 3
            ) item
          ), '[]'::jsonb) as products,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'name', hall.name,
              'slug', hall.slug,
              'city', hall.city,
              'days', hall.days
            ) order by hall.name)
            from (
              select m.name, m.slug, m.city, mv.days
              from public.market_vendors mv
              join public.markets m on m.id = mv.market_id
              where mv.vendor_id = r.id
                and m.id <> p_market_id
                and m.status = 'published'
              order by m.name
              limit 8
            ) hall
          ), '[]'::jsonb) as halls
        from ranked r
      ) row
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$fn$;

comment on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[], text) is
  'Published vendors for one owned market. The sort cuts the list after ranking. Never returns email, phone, or the owner id.';

revoke all on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[], text) from public, anon;
grant execute on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[], text) to authenticated;

notify pgrst, 'reload schema';
