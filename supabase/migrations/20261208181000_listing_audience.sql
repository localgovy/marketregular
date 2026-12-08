-- Daily totals for a public market or vendor page.
-- Page views and outbound clicks land here. Saves stay in public.saves
-- and are summed by listing_audience_report.
-- No IP address, account, or raw visitor id is stored. A repeat from the
-- same browser within 30 minutes increments nothing.
-- listing_audience_report is the shape a later weekly owner email should call.

create table public.listing_traffic_daily (
  listing_kind text not null,
  listing_id uuid not null,
  day date not null,
  metric text not null,
  count integer not null default 0,
  primary key (listing_kind, listing_id, day, metric),
  constraint listing_traffic_daily_kind_ok check (listing_kind in ('market', 'vendor')),
  constraint listing_traffic_daily_metric_ok check (
    metric in ('page_view', 'website', 'instagram', 'directions', 'apply', 'phone', 'email')
  ),
  constraint listing_traffic_daily_count_ok check (count >= 0)
);

comment on table public.listing_traffic_daily is
  'One row per listing, Toronto calendar day, and event. Count only. No visitor identity.';

create table public.listing_traffic_seen (
  visitor_hash text not null,
  listing_kind text not null,
  listing_id uuid not null,
  metric text not null,
  seen_at timestamptz not null,
  primary key (visitor_hash, listing_kind, listing_id, metric),
  constraint listing_traffic_seen_hash_ok check (visitor_hash ~ '^[0-9a-f]{64}$'),
  constraint listing_traffic_seen_kind_ok check (listing_kind in ('market', 'vendor')),
  constraint listing_traffic_seen_metric_ok check (
    metric in ('page_view', 'website', 'instagram', 'directions', 'apply', 'phone', 'email')
  )
);

comment on table public.listing_traffic_seen is
  'Short dedupe memory. visitor_hash is a sha256 of a random cookie. Rows older than 2 days are deleted in small batches. Not readable by owners.';

create index listing_traffic_seen_seen_at_idx
  on public.listing_traffic_seen (seen_at);

create index if not exists saves_kind_slug_created_idx
  on public.saves (kind, slug, created_at);

create or replace function public.record_listing_traffic(
  p_kind text,
  p_listing_id uuid,
  p_metric text,
  p_visitor_hash text,
  p_at timestamptz default now()
)
returns boolean
language plpgsql
volatile
security definer
set search_path to 'public'
as $fn$
declare
  v_counted boolean := false;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    return false;
  end if;
  if p_kind not in ('market', 'vendor')
    or p_metric not in ('page_view', 'website', 'instagram', 'directions', 'apply', 'phone', 'email')
    or p_listing_id is null
    or p_visitor_hash is null
    or p_visitor_hash !~ '^[0-9a-f]{64}$'
    or p_at is null
  then
    return false;
  end if;

  if p_kind = 'market' then
    if not exists (
      select 1
      from public.markets
      where id = p_listing_id
        and status = 'published'
    ) then
      return false;
    end if;
  elsif not exists (
    select 1
    from public.vendors
    where id = p_listing_id
      and status = 'published'
  ) then
    return false;
  end if;

  with attempt as (
    insert into public.listing_traffic_seen as seen (
      visitor_hash, listing_kind, listing_id, metric, seen_at
    )
    values (p_visitor_hash, p_kind, p_listing_id, p_metric, p_at)
    on conflict (visitor_hash, listing_kind, listing_id, metric)
    do update set seen_at = excluded.seen_at
    where seen.seen_at <= excluded.seen_at - interval '30 minutes'
    returning 1
  ),
  rolled as (
    insert into public.listing_traffic_daily as daily (
      listing_kind, listing_id, day, metric, count
    )
    select
      p_kind,
      p_listing_id,
      (timezone('America/Toronto', p_at))::date,
      p_metric,
      1
    from attempt
    on conflict (listing_kind, listing_id, day, metric)
    do update set count = daily.count + 1
    returning 1
  )
  select exists (select 1 from rolled) into v_counted;

  if p_visitor_hash like '00%' then
    delete from public.listing_traffic_seen
    where (visitor_hash, listing_kind, listing_id, metric) in (
      select visitor_hash, listing_kind, listing_id, metric
      from public.listing_traffic_seen
      where seen_at < p_at - interval '2 days'
      limit 200
    );
  end if;

  return v_counted;
end;
$fn$;

comment on function public.record_listing_traffic(text, uuid, text, text, timestamptz) is
  'Service role only. Counts one published-listing event per visitor hash per 30 minutes. The day is America/Toronto.';

revoke all on function public.record_listing_traffic(text, uuid, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_listing_traffic(text, uuid, text, text, timestamptz)
  to service_role;

create or replace function public.listing_audience_report(
  p_kind text,
  p_listing_id uuid,
  p_as_of date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $fn$
declare
  v_as_of date := coalesce(p_as_of, (timezone('America/Toronto', now()))::date);
  v_slug text;
  v_from timestamptz;
  v_to timestamptz;
  v_save_last7 bigint := 0;
  v_save_prev7 bigint := 0;
  v_save_last30 bigint := 0;
  v_metrics jsonb;
begin
  if p_kind not in ('market', 'vendor') or p_listing_id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') is distinct from 'service_role' then
    if auth.uid() is null
      or not (
        public.is_admin()
        or (p_kind = 'market' and public.owns_market(p_listing_id))
        or (p_kind = 'vendor' and public.owns_vendor(p_listing_id))
      )
    then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;

  if p_kind = 'market' then
    select slug into v_slug from public.markets where id = p_listing_id;
  else
    select slug into v_slug from public.vendors where id = p_listing_id;
  end if;
  if v_slug is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_from := (v_as_of - 29)::timestamp at time zone 'America/Toronto';
  v_to := (v_as_of + 1)::timestamp at time zone 'America/Toronto';

  select
    count(*) filter (where d between v_as_of - 6 and v_as_of),
    count(*) filter (where d between v_as_of - 13 and v_as_of - 7),
    count(*) filter (where d between v_as_of - 29 and v_as_of)
  into v_save_last7, v_save_prev7, v_save_last30
  from (
    select (timezone('America/Toronto', created_at))::date as d
    from public.saves
    where kind = p_kind
      and slug = v_slug
      and created_at >= v_from
      and created_at < v_to
  ) counted;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'metric', listed.metric,
      'last7', case when listed.metric = 'save' then v_save_last7 else coalesce(windows.last7, 0) end,
      'prev7', case when listed.metric = 'save' then v_save_prev7 else coalesce(windows.prev7, 0) end,
      'last30', case when listed.metric = 'save' then v_save_last30 else coalesce(windows.last30, 0) end
    )
    order by listed.ord
  ), '[]'::jsonb)
  into v_metrics
  from (
    values
      ('page_view', 1),
      ('save', 2),
      ('website', 3),
      ('instagram', 4),
      ('directions', 5),
      ('apply', 6),
      ('phone', 7),
      ('email', 8)
  ) as listed(metric, ord)
  left join (
    select
      metric,
      coalesce(sum(count) filter (where day between v_as_of - 6 and v_as_of), 0) as last7,
      coalesce(sum(count) filter (where day between v_as_of - 13 and v_as_of - 7), 0) as prev7,
      coalesce(sum(count) filter (where day between v_as_of - 29 and v_as_of), 0) as last30
    from public.listing_traffic_daily
    where listing_kind = p_kind
      and listing_id = p_listing_id
      and day between v_as_of - 29 and v_as_of
    group by metric
  ) as windows on windows.metric = listed.metric;

  return jsonb_build_object(
    'asOf', to_char(v_as_of, 'YYYY-MM-DD'),
    'empty', not exists (
      select 1
      from jsonb_array_elements(v_metrics) as elem
      where (elem->>'last7')::bigint <> 0
        or (elem->>'prev7')::bigint <> 0
        or (elem->>'last30')::bigint <> 0
    ),
    'metrics', v_metrics
  );
end;
$fn$;

comment on function public.listing_audience_report(text, uuid, date) is
  'Last 7 days, the previous 7 days, and the last 30 days for one listing. America/Toronto dates. Owners read their own listing. Admins read any listing. service_role reads any listing for a later weekly email. Returns counts only.';

revoke all on function public.listing_audience_report(text, uuid, date) from public, anon;
grant execute on function public.listing_audience_report(text, uuid, date) to authenticated, service_role;

create or replace function public.delete_listing_audience()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  delete from public.listing_traffic_daily
  where listing_kind = tg_argv[0]
    and listing_id = old.id;
  delete from public.listing_traffic_seen
  where listing_kind = tg_argv[0]
    and listing_id = old.id;
  return old;
end;
$fn$;

revoke all on function public.delete_listing_audience() from public, anon, authenticated;

create trigger markets_delete_listing_audience
  after delete on public.markets
  for each row execute function public.delete_listing_audience('market');

create trigger vendors_delete_listing_audience
  after delete on public.vendors
  for each row execute function public.delete_listing_audience('vendor');

alter table public.listing_traffic_daily enable row level security;
alter table public.listing_traffic_seen enable row level security;

revoke all on table public.listing_traffic_daily from public, anon, authenticated;
revoke all on table public.listing_traffic_seen from public, anon, authenticated;
grant select on table public.listing_traffic_daily to authenticated;

create policy listing_traffic_daily_read
  on public.listing_traffic_daily
  for select
  to authenticated
  using (
    public.is_admin()
    or (listing_kind = 'market' and public.owns_market(listing_id))
    or (listing_kind = 'vendor' and public.owns_vendor(listing_id))
  );

do $migration$
declare
  current_definition text := pg_catalog.pg_get_functiondef('public.reject_postgis_data_api()'::regprocedure);
  anchor constant text := '''set_vendor_invites_open''';
  entry constant text := '''set_vendor_invites_open'',
        ''listing_audience_report''';
begin
  if strpos(current_definition, '''listing_audience_report''') > 0 then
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
