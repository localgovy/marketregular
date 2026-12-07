-- Market search and vendor invitations. A market can look through published
-- vendors and send one pending invitation. The vendor accepts before a roster
-- row is written. Direct table reads stay off the Data API.

create or replace function public.product_category_slugs()
returns text[]
language sql
immutable
set search_path = public
as $slugs$
  select array[
    'bread-and-bakery',
    'eggs',
    'honey',
    'cheese-and-dairy',
    'maple',
    'apples-and-fruit',
    'vegetables',
    'meat-and-turkey',
    'pies-and-sweets',
    'prepared-foods',
    'preserves-and-sauces',
    'coffee-and-tea',
    'plants-and-flowers',
    'alcohol',
    'seafood',
    'flour-and-grains',
    'nuts-and-snacks',
    'beverages',
    'body-care',
    'candles-and-crafts',
    'jewellery-and-accessories',
    'other',
    'pet-food',
    'clothing-and-accessories',
    'home-and-kitchen',
    'art-and-stationery',
    'toys-and-kids',
    'health-and-wellness',
    'services',
    'garden-and-outdoor',
    'spices-and-seasonings',
    'oils-and-vinegars',
    'baby',
    'gifts-and-sets'
  ]::text[];
$slugs$;

revoke all on function public.product_category_slugs() from public, anon, authenticated;

create or replace function public.portal_product_categories(p_categories text[])
returns text[]
language plpgsql
stable
set search_path = public
as $cats$
declare
  v_categories text[];
begin
  select coalesce(array_agg(distinct lower(btrim(c)) order by lower(btrim(c))), '{}'::text[])
  into v_categories
  from unnest(coalesce(p_categories, '{}'::text[])) as c
  where btrim(c) <> '';

  if cardinality(v_categories) > cardinality(public.product_category_slugs())
    or exists (
      select 1
      from unnest(v_categories) as c
      where not (c = any (public.product_category_slugs()))
    )
  then
    raise exception 'That category is not allowed' using errcode = 'P0001';
  end if;
  return v_categories;
end;
$cats$;

revoke all on function public.portal_product_categories(text[]) from public, anon, authenticated;

alter table public.vendors
  add column invites_open boolean not null default true;

comment on column public.vendors.invites_open is
  'When false, Find vendors still lists this vendor and the invite button stays off.';

create table public.market_invite_prefs (
  market_id uuid primary key references public.markets (id) on delete cascade,
  categories text[] not null default '{}',
  message_template text not null default '',
  updated_at timestamptz not null default now(),
  constraint market_invite_prefs_categories_ok check (
    categories <@ public.product_category_slugs()
  ),
  constraint market_invite_prefs_template_ok check (char_length(message_template) <= 2000)
);

comment on table public.market_invite_prefs is
  'What a market is looking for, and the invitation message they edit before sending.';

create table public.market_vendor_invites (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets (id) on delete cascade,
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  sent_by uuid not null references public.profiles (id),
  message text not null,
  days smallint[] not null,
  status text not null default 'pending',
  vendor_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint market_vendor_invites_message_ok check (
    char_length(btrim(message)) between 1 and 2000
    and char_length(message) <= 2000
  ),
  constraint market_vendor_invites_days_ok check (
    cardinality(days) >= 1
    and days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
  ),
  constraint market_vendor_invites_status_ok check (
    status in ('pending', 'accepted', 'declined', 'withdrawn')
  ),
  constraint market_vendor_invites_note_ok check (
    vendor_note is null
    or (
      char_length(btrim(vendor_note)) between 1 and 500
      and char_length(vendor_note) <= 500
    )
  )
);

comment on table public.market_vendor_invites is
  'One market asking one vendor to sell there. Accept writes the roster row. Pending is unique per pair.';

create unique index market_vendor_invites_one_pending_idx
  on public.market_vendor_invites (market_id, vendor_id)
  where status = 'pending';

create index market_vendor_invites_market_created_idx
  on public.market_vendor_invites (market_id, created_at desc);

create index market_vendor_invites_vendor_created_idx
  on public.market_vendor_invites (vendor_id, created_at desc);

create index market_vendor_invites_sent_by_idx
  on public.market_vendor_invites (sent_by);

create trigger market_invite_prefs_updated_at
  before update on public.market_invite_prefs
  for each row execute function public.set_updated_at();

create trigger market_vendor_invites_updated_at
  before update on public.market_vendor_invites
  for each row execute function public.set_updated_at();

alter table public.market_invite_prefs enable row level security;
alter table public.market_vendor_invites enable row level security;

revoke all on table public.market_invite_prefs from public, anon, authenticated;
revoke all on table public.market_vendor_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.market_invite_prefs to service_role;
grant select, insert, update, delete on table public.market_vendor_invites to service_role;

create or replace function public.vendor_invite_word_hit(
  p_vendor_id uuid,
  p_name text,
  p_about text,
  p_word text
)
returns boolean
language sql
stable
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

create or replace function public.save_market_invite_prefs(
  p_market_id uuid,
  p_categories text[],
  p_message text
)
returns void
language plpgsql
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

  v_categories := public.portal_product_categories(p_categories);
  v_message := btrim(coalesce(p_message, ''));
  if char_length(v_message) > 2000 then
    raise exception 'Keep the invitation shorter' using errcode = 'P0001';
  end if;

  insert into public.market_invite_prefs (market_id, categories, message_template)
  values (p_market_id, v_categories, v_message)
  on conflict (market_id) do update
  set categories = excluded.categories,
      message_template = excluded.message_template;
end;
$fn$;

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
    ), '[]'::jsonb)
  );
end;
$fn$;

create or replace function public.send_market_vendor_invite(
  p_market_id uuid,
  p_vendor_id uuid,
  p_message text,
  p_days smallint[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_message text;
  v_days smallint[];
  v_id uuid;
  v_vendor public.vendors%rowtype;
begin
  if auth.uid() is null or not public.owns_market(p_market_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_message := btrim(coalesce(p_message, ''));
  if char_length(v_message) < 1 then
    raise exception 'Write an invitation' using errcode = 'P0001';
  end if;
  if char_length(v_message) > 2000 then
    raise exception 'Keep the invitation shorter' using errcode = 'P0001';
  end if;

  v_days := public.portal_open_days(p_market_id, p_days);

  perform pg_advisory_xact_lock(
    hashtext('market-vendor-invite'),
    hashtext(p_market_id::text || ':' || p_vendor_id::text)
  );

  select * into v_vendor
  from public.vendors
  where id = p_vendor_id
  for update;

  if not found or v_vendor.status <> 'published' then
    raise exception 'That vendor is missing' using errcode = 'P0001';
  end if;
  if not v_vendor.invites_open then
    raise exception 'That vendor is not taking invitations' using errcode = 'P0001';
  end if;
  if v_vendor.claimed_by is null and nullif(btrim(coalesce(v_vendor.email, '')), '') is null then
    raise exception 'There is no way to reach this vendor' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.market_vendors
    where market_id = p_market_id
      and vendor_id = p_vendor_id
  ) then
    raise exception 'That vendor is already at this market' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.market_vendor_invites
    where market_id = p_market_id
      and vendor_id = p_vendor_id
      and status = 'pending'
  ) then
    raise exception 'You already invited this vendor' using errcode = 'P0001';
  end if;

  insert into public.market_vendor_invites (market_id, vendor_id, sent_by, message, days, status)
  values (p_market_id, p_vendor_id, auth.uid(), v_message, v_days, 'pending')
  returning id into v_id;

  return v_id;
end;
$fn$;

create or replace function public.withdraw_market_vendor_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_row public.market_vendor_invites%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_row
  from public.market_vendor_invites
  where id = p_invite_id
  for update;

  if not found then
    raise exception 'That invitation is missing' using errcode = 'P0001';
  end if;
  if not public.owns_market(v_row.market_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'That invitation is already decided' using errcode = 'P0001';
  end if;

  update public.market_vendor_invites
  set status = 'withdrawn',
      responded_at = now()
  where id = v_row.id;
end;
$fn$;

create or replace function public.respond_market_vendor_invite(
  p_invite_id uuid,
  p_accept boolean,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_row public.market_vendor_invites%rowtype;
  v_note text;
  v_days smallint[];
  v_market_slug text;
  v_vendor_slug text;
begin
  if auth.uid() is null or p_accept is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_row
  from public.market_vendor_invites
  where id = p_invite_id
  for update;

  if not found then
    raise exception 'That invitation is missing' using errcode = 'P0001';
  end if;
  if not public.owns_vendor(v_row.vendor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'That invitation is already decided' using errcode = 'P0001';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the invitation note shorter' using errcode = 'P0001';
  end if;

  if p_accept then
    perform pg_advisory_xact_lock(hashtext('owned-market'), hashtext(v_row.market_id::text));
    perform pg_advisory_xact_lock(hashtext('owned-vendor'), hashtext(v_row.vendor_id::text));
    v_days := public.portal_open_days(v_row.market_id, v_row.days);
    if not exists (
      select 1
      from public.market_vendors
      where market_id = v_row.market_id
        and vendor_id = v_row.vendor_id
    ) then
      if (select count(*) from public.market_vendors where market_id = v_row.market_id) >= 200 then
        raise exception 'Vendor list is full' using errcode = 'P0001';
      end if;
      insert into public.market_vendors (market_id, vendor_id, stall, days)
      values (v_row.market_id, v_row.vendor_id, null, v_days);
    end if;
    update public.market_vendor_invites
    set status = 'accepted',
        vendor_note = v_note,
        responded_at = now()
    where id = v_row.id;
  else
    update public.market_vendor_invites
    set status = 'declined',
        vendor_note = v_note,
        responded_at = now()
    where id = v_row.id;
  end if;

  select slug into v_market_slug from public.markets where id = v_row.market_id;
  select slug into v_vendor_slug from public.vendors where id = v_row.vendor_id;
  return jsonb_build_object(
    'market_id', v_row.market_id,
    'vendor_id', v_row.vendor_id,
    'market_slug', v_market_slug,
    'vendor_slug', v_vendor_slug
  );
end;
$fn$;

create or replace function public.set_vendor_invites_open(p_vendor_id uuid, p_open boolean)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if auth.uid() is null or p_open is null or not public.owns_vendor(p_vendor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update public.vendors
  set invites_open = p_open
  where id = p_vendor_id
    and claimed_by = auth.uid();

  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$fn$;

create or replace function public.vendor_invite_inbox(p_vendor_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  v_open boolean;
begin
  if auth.uid() is null or not public.owns_vendor(p_vendor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select invites_open into v_open
  from public.vendors
  where id = p_vendor_id;

  return jsonb_build_object(
    'invites_open', coalesce(v_open, true),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', row.id,
        'market_id', row.market_id,
        'market_name', row.market_name,
        'market_slug', row.market_slug,
        'market_city', row.market_city,
        'message', row.message,
        'days', row.days,
        'status', row.status,
        'vendor_note', row.vendor_note,
        'created_at', row.created_at,
        'hours', row.hours
      ) order by row.pending_first desc, row.created_at desc)
      from (
        select
          i.id,
          i.market_id,
          m.name as market_name,
          m.slug as market_slug,
          m.city as market_city,
          i.message,
          i.days,
          i.status,
          i.vendor_note,
          i.created_at,
          (i.status = 'pending') as pending_first,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'weekday', s.weekday,
              'opens_at', to_char(s.opens_at, 'HH24:MI'),
              'closes_at', to_char(s.closes_at, 'HH24:MI')
            ) order by s.weekday, s.opens_at)
            from public.market_schedules s
            where s.market_id = i.market_id
          ), '[]'::jsonb) as hours
        from public.market_vendor_invites i
        join public.markets m on m.id = i.market_id
        where i.vendor_id = p_vendor_id
        order by (i.status = 'pending') desc, i.created_at desc
        limit 50
      ) row
    ), '[]'::jsonb)
  );
end;
$fn$;

create or replace function public.search_vendors_for_market(
  p_market_id uuid,
  p_words text[],
  p_category text,
  p_hide_roster boolean,
  p_hide_pending boolean,
  p_near boolean,
  p_weekday boolean,
  p_reachable_only boolean,
  p_looking text[]
)
returns jsonb
language plpgsql
stable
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
  latest as (
    select distinct on (vendor_id) vendor_id, id, status
    from public.market_vendor_invites
    where market_id = p_market_id
    order by vendor_id, created_at desc
  )
  select jsonb_build_object(
    'looking_for', to_jsonb(v_looking),
    'roster_counts', coalesce((
      select jsonb_object_agg(category, n) from roster_counts
    ), '{}'::jsonb),
    'vendors', coalesce((
      select jsonb_agg((to_jsonb(picked) - 'fit_rank') order by picked.fit_rank)
      from (
        select
          row_number() over (
            order by
              (cats && v_looking) desc,
              same_city desc,
              weekday_overlap desc,
              has_menu desc,
              (reachable = 'none') asc,
              v.name asc
          ) as fit_rank,
          v.id,
          v.slug,
          v.name,
          nullif(left(coalesce(v.about, ''), 600), '') as about,
          v.logo_url,
          cats as categories,
          coalesce((
            select jsonb_agg(jsonb_build_object('name', item.name, 'price_cents', item.price_cents) order by item.name)
            from (
              select m.name, m.price_cents
              from public.vendor_menus m
              where m.vendor_id = v.id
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
              where mv.vendor_id = v.id
                and m.id <> p_market_id
                and m.status = 'published'
              order by m.name
              limit 8
            ) hall
          ), '[]'::jsonb) as halls,
          same_city,
          weekday_overlap,
          has_menu,
          (
            select round(min(
              6371 * acos(least(1::float8, greatest(-1::float8,
                cos(radians(v_lat)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians(v_lng))
                + sin(radians(v_lat)) * sin(radians(m.lat))
              )))
            )::numeric, 1)
            from public.market_vendors mv
            join public.markets m on m.id = mv.market_id
            where mv.vendor_id = v.id
              and m.id <> p_market_id
              and m.status = 'published'
              and v_lat is not null
              and v_lng is not null
              and m.lat is not null
              and m.lng is not null
          ) as distance_km,
          reachable,
          v.invites_open,
          exists (select 1 from roster r where r.vendor_id = v.id) as on_roster,
          latest.id as invite_id,
          latest.status as invite_status
        from public.vendors v
        left join latest on latest.vendor_id = v.id
        cross join lateral (
          select coalesce((
            select array_agg(distinct m.product_category order by m.product_category)
            from public.vendor_menus m
            where m.vendor_id = v.id
              and m.product_category is not null
          ), '{}'::text[]) as cats,
          exists (
            select 1
            from public.market_vendors mv
            join public.markets m on m.id = mv.market_id
            where mv.vendor_id = v.id
              and m.id <> p_market_id
              and m.status = 'published'
              and btrim(coalesce(v_city, '')) <> ''
              and lower(btrim(m.city)) = lower(btrim(v_city))
          ) as same_city,
          exists (
            select 1
            from public.market_vendors mv
            where mv.vendor_id = v.id
              and mv.market_id <> p_market_id
              and mv.days && v_open
          ) as weekday_overlap,
          exists (
            select 1 from public.vendor_menus m where m.vendor_id = v.id
          ) as has_menu,
          case
            when v.claimed_by is not null then 'inbox'
            when nullif(btrim(coalesce(v.email, '')), '') is not null then 'email'
            else 'none'
          end as reachable
        ) flags
        where v.status = 'published'
          and (not coalesce(p_hide_roster, false) or not exists (
            select 1 from roster r where r.vendor_id = v.id
          ))
          and (not coalesce(p_hide_pending, false) or coalesce(latest.status, '') <> 'pending')
          and (
            v_category is null
            or exists (
              select 1
              from public.vendor_menus m
              where m.vendor_id = v.id
                and m.product_category = v_category
            )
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
            or same_city
            or (
              select min(
                6371 * acos(least(1::float8, greatest(-1::float8,
                  cos(radians(v_lat)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians(v_lng))
                  + sin(radians(v_lat)) * sin(radians(m.lat))
                )))
              )
              from public.market_vendors mv
              join public.markets m on m.id = mv.market_id
              where mv.vendor_id = v.id
                and m.id <> p_market_id
                and m.status = 'published'
                and v_lat is not null
                and v_lng is not null
                and m.lat is not null
                and m.lng is not null
            ) <= 25
          )
          and (not coalesce(p_weekday, false) or weekday_overlap)
          and (
            not coalesce(p_reachable_only, false)
            or reachable <> 'none'
          )
        order by
          (cats && v_looking) desc,
          same_city desc,
          weekday_overlap desc,
          has_menu desc,
          (reachable = 'none') asc,
          v.name asc
        limit 200
      ) picked
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$fn$;

comment on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[]) is
  'Published vendors for one owned market. Never returns email, phone, or the owner id.';

revoke all on function public.save_market_invite_prefs(uuid, text[], text) from public, anon;
revoke all on function public.market_invite_desk(uuid) from public, anon;
revoke all on function public.send_market_vendor_invite(uuid, uuid, text, smallint[]) from public, anon;
revoke all on function public.withdraw_market_vendor_invite(uuid) from public, anon;
revoke all on function public.respond_market_vendor_invite(uuid, boolean, text) from public, anon;
revoke all on function public.set_vendor_invites_open(uuid, boolean) from public, anon;
revoke all on function public.vendor_invite_inbox(uuid) from public, anon;
revoke all on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[]) from public, anon;

grant execute on function public.save_market_invite_prefs(uuid, text[], text) to authenticated;
grant execute on function public.market_invite_desk(uuid) to authenticated;
grant execute on function public.send_market_vendor_invite(uuid, uuid, text, smallint[]) to authenticated;
grant execute on function public.withdraw_market_vendor_invite(uuid) to authenticated;
grant execute on function public.respond_market_vendor_invite(uuid, boolean, text) to authenticated;
grant execute on function public.set_vendor_invites_open(uuid, boolean) to authenticated;
grant execute on function public.vendor_invite_inbox(uuid) to authenticated;
grant execute on function public.search_vendors_for_market(uuid, text[], text, boolean, boolean, boolean, boolean, boolean, text[]) to authenticated;

alter table public.mail_sends drop constraint mail_sends_kind_check;

alter table public.mail_sends add constraint mail_sends_kind_check
  check (kind = any (array[
    'claim'::text,
    'claim_ip'::text,
    'visit'::text,
    'catalog'::text,
    'signin'::text,
    'signin_ip'::text,
    'mail_site'::text,
    'reset'::text,
    'owner_save'::text,
    'invite'::text
  ]));

create or replace function public.take_mail_slot(
  p_kind text,
  p_keys text[],
  p_hour_limit integer,
  p_day_limit integer
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  k text;
  hour_count integer;
  day_count integer;
  keys text[];
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind not in (
    'claim', 'claim_ip', 'visit', 'catalog', 'signin', 'signin_ip',
    'mail_site', 'reset', 'owner_save', 'invite'
  ) then
    return false;
  end if;
  if p_keys is null or cardinality(p_keys) = 0 then
    return false;
  end if;
  if p_hour_limit < 1 or p_day_limit < 1 then
    return false;
  end if;

  delete from public.mail_sends
  where created_at < now() - interval '48 hours';

  keys := p_keys;
  if p_kind = 'claim_ip' and not ('claim-site' = any (keys)) then
    keys := keys || array['claim-site'];
  end if;

  for k in
    select x from unnest(keys) as x order by 1
  loop
    perform pg_advisory_xact_lock(881122, hashtext(p_kind || ':' || k));
    select count(*) into hour_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '1 hour';
    if hour_count >= p_hour_limit then
      return false;
    end if;
    select count(*) into day_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '24 hours';
    if day_count >= p_day_limit then
      return false;
    end if;
  end loop;

  insert into public.mail_sends (kind, key_hash)
  select p_kind, unnest(keys);
  return true;
end;
$fn$;

do $migration$
declare
  current_definition text := pg_catalog.pg_get_functiondef('public.reject_postgis_data_api()'::regprocedure);
  anchor constant text := '''save_market_vendor_profile''';
  entry constant text := '''save_market_vendor_profile'',
        ''save_market_invite_prefs'',
        ''market_invite_desk'',
        ''search_vendors_for_market'',
        ''send_market_vendor_invite'',
        ''withdraw_market_vendor_invite'',
        ''vendor_invite_inbox'',
        ''respond_market_vendor_invite'',
        ''set_vendor_invites_open''';
begin
  if strpos(current_definition, '''search_vendors_for_market''') > 0 then
    return;
  end if;
  if strpos(current_definition, anchor) = 0
    or length(current_definition) - length(replace(current_definition, anchor, '')) <> length(anchor) then
    raise exception 'Unexpected Data API gate; review the authenticated RPC allowlist before upgrading';
  end if;
  execute replace(current_definition, anchor, entry);
end;
$migration$;

notify pgrst, 'reload schema';
