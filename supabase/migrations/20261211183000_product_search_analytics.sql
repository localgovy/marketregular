-- Daily totals for product searches.
-- A market counts when the shopper limited the search to that market.
-- A vendor counts when one of their items was on the first page.
-- No IP address, account, or raw visitor id is stored. A repeat of the
-- same phrase from the same browser within 30 minutes increments nothing.
-- product_search_report is what the owner and staff desks call.

create table public.product_search_daily (
  listing_kind text not null,
  listing_id uuid not null,
  day date not null,
  phrase text not null,
  outcome text not null,
  count integer not null default 0,
  primary key (listing_kind, listing_id, day, outcome, phrase),
  constraint product_search_daily_kind_ok check (listing_kind in ('market', 'vendor')),
  constraint product_search_daily_outcome_ok check (outcome in ('hit', 'miss')),
  constraint product_search_daily_phrase_ok check (
    char_length(phrase) between 1 and 80
    and phrase = lower(phrase)
    and phrase !~ '[[:space:]]{2}'
    and phrase !~ '[[:cntrl:]]'
  ),
  constraint product_search_daily_count_ok check (count >= 0)
);

comment on table public.product_search_daily is
  'One row per listing, Toronto calendar day, phrase, and whether the search had hits. Count only. No visitor identity.';

create table public.product_search_seen (
  visitor_hash text not null,
  listing_kind text not null,
  listing_id uuid not null,
  phrase text not null,
  outcome text not null,
  seen_at timestamptz not null,
  primary key (visitor_hash, listing_kind, listing_id, phrase, outcome),
  constraint product_search_seen_hash_ok check (visitor_hash ~ '^[0-9a-f]{64}$'),
  constraint product_search_seen_kind_ok check (listing_kind in ('market', 'vendor')),
  constraint product_search_seen_outcome_ok check (outcome in ('hit', 'miss')),
  constraint product_search_seen_phrase_ok check (
    char_length(phrase) between 1 and 80
    and phrase = lower(phrase)
    and phrase !~ '[[:space:]]{2}'
    and phrase !~ '[[:cntrl:]]'
  )
);

comment on table public.product_search_seen is
  'Dedupe memory and the two-browser list. visitor_hash is a sha256 of a random cookie. Rows older than 30 days are deleted in small batches. Not readable by owners.';

create index product_search_seen_listing_idx
  on public.product_search_seen (listing_kind, listing_id, seen_at);

create index product_search_seen_seen_at_idx
  on public.product_search_seen (seen_at);

create or replace function public.record_product_search(
  p_phrase text,
  p_visitor_hash text,
  p_market_slug text default null,
  p_vendor_slugs text[] default '{}',
  p_empty boolean default false,
  p_at timestamptz default now()
)
returns void
language plpgsql
volatile
security definer
set search_path to 'public'
as $fn$
declare
  v_phrase text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    return;
  end if;
  if p_visitor_hash is null
    or p_visitor_hash !~ '^[0-9a-f]{64}$'
    or p_at is null
  then
    return;
  end if;

  v_phrase := lower(regexp_replace(btrim(coalesce(p_phrase, '')), '[[:space:]]+', ' ', 'g'));
  if char_length(v_phrase) < 1
    or char_length(v_phrase) > 80
    or v_phrase ~ '[[:cntrl:]]'
  then
    return;
  end if;

  with slugs as (
    select slug
    from (
      select distinct on (lower(btrim(item.slug)))
        lower(btrim(item.slug)) as slug,
        item.ord
      from unnest(coalesce(p_vendor_slugs, array[]::text[])) with ordinality as item(slug, ord)
      where char_length(btrim(item.slug)) between 1 and 160
      order by lower(btrim(item.slug)), item.ord
    ) deduped
    order by ord
    limit 40
  ),
  targets as (
    select
      m.id as listing_id,
      'market'::text as listing_kind,
      case when coalesce(p_empty, false) then 'miss' else 'hit' end as outcome
    from public.markets m
    where p_market_slug is not null
      and char_length(btrim(p_market_slug)) between 1 and 160
      and m.slug = lower(btrim(p_market_slug))
      and m.status = 'published'
    union all
    select v.id, 'vendor', 'hit'
    from slugs
    join public.vendors v on v.slug = slugs.slug and v.status = 'published'
  ),
  attempt as (
    insert into public.product_search_seen as seen (
      visitor_hash, listing_kind, listing_id, phrase, outcome, seen_at
    )
    select p_visitor_hash, listing_kind, listing_id, v_phrase, outcome, p_at
    from targets
    on conflict (visitor_hash, listing_kind, listing_id, phrase, outcome)
    do update set seen_at = excluded.seen_at
    where seen.seen_at <= excluded.seen_at - interval '30 minutes'
    returning listing_kind, listing_id, outcome
  )
  insert into public.product_search_daily as daily (
    listing_kind, listing_id, day, phrase, outcome, count
  )
  select
    listing_kind,
    listing_id,
    (timezone('America/Toronto', p_at))::date,
    v_phrase,
    outcome,
    1
  from attempt
  on conflict (listing_kind, listing_id, day, outcome, phrase)
  do update set count = daily.count + 1;

  if p_visitor_hash like '0%' then
    delete from public.product_search_seen
    where (visitor_hash, listing_kind, listing_id, phrase, outcome) in (
      select visitor_hash, listing_kind, listing_id, phrase, outcome
      from public.product_search_seen
      where seen_at < p_at - interval '30 days'
      limit 64
    );
  end if;
end;
$fn$;

comment on function public.record_product_search(text, text, text, text[], boolean, timestamptz) is
  'Service role only. Counts one published listing per visitor hash, phrase, and outcome per 30 minutes. The day is America/Toronto.';

revoke all on function public.record_product_search(text, text, text, text[], boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_product_search(text, text, text, text[], boolean, timestamptz)
  to service_role;

create or replace function public.product_search_report(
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
  v_last7 bigint := 0;
  v_prev7 bigint := 0;
  v_last30 bigint := 0;
  v_phrases jsonb := '[]'::jsonb;
  v_unmatched jsonb := '[]'::jsonb;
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

  with windows as (
    select
      phrase,
      outcome,
      coalesce(sum(count) filter (where day between v_as_of - 6 and v_as_of), 0) as last7,
      coalesce(sum(count) filter (where day between v_as_of - 13 and v_as_of - 7), 0) as prev7,
      coalesce(sum(count) filter (where day between v_as_of - 29 and v_as_of), 0) as last30
    from public.product_search_daily
    where listing_kind = p_kind
      and listing_id = p_listing_id
      and day between v_as_of - 29 and v_as_of
    group by phrase, outcome
  ),
  browsers as (
    select phrase, outcome, count(distinct visitor_hash)::int as browsers
    from public.product_search_seen
    where listing_kind = p_kind
      and listing_id = p_listing_id
      and seen_at >= v_from
      and seen_at < v_to
    group by phrase, outcome
  ),
  listed as (
    select w.phrase, w.outcome, w.last7, w.prev7, w.last30
    from windows w
    join browsers b on b.phrase = w.phrase and b.outcome = w.outcome
    where b.browsers >= 2
  )
  select
    coalesce(sum(last7), 0),
    coalesce(sum(prev7), 0),
    coalesce(sum(last30), 0),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'phrase', phrase,
          'last7', last7,
          'prev7', prev7,
          'last30', last30
        )
        order by last7 desc, last30 desc, phrase
      )
      from (
        select phrase, last7, prev7, last30
        from listed
        where outcome = 'hit'
        order by last7 desc, last30 desc, phrase
        limit 8
      ) hits
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'phrase', phrase,
          'last7', last7,
          'prev7', prev7,
          'last30', last30
        )
        order by last7 desc, last30 desc, phrase
      )
      from (
        select phrase, last7, prev7, last30
        from listed
        where outcome = 'miss'
        order by last7 desc, last30 desc, phrase
        limit 8
      ) misses
    ), '[]'::jsonb)
  into v_last7, v_prev7, v_last30, v_phrases, v_unmatched
  from windows;

  if p_kind = 'vendor' then
    return jsonb_build_object(
      'asOf', to_char(v_as_of, 'YYYY-MM-DD'),
      'empty', v_last7 = 0 and v_prev7 = 0 and v_last30 = 0,
      'searches', jsonb_build_object('last7', v_last7, 'prev7', v_prev7, 'last30', v_last30),
      'phrases', v_phrases
    );
  end if;

  return jsonb_build_object(
    'asOf', to_char(v_as_of, 'YYYY-MM-DD'),
    'empty', v_last7 = 0 and v_prev7 = 0 and v_last30 = 0,
    'searches', jsonb_build_object('last7', v_last7, 'prev7', v_prev7, 'last30', v_last30),
    'phrases', v_phrases,
    'unmatched', v_unmatched
  );
end;
$fn$;

comment on function public.product_search_report(text, uuid, date) is
  'Last 7 days, the previous 7 days, and the last 30 days for one listing. A phrase is listed after two browsers. Owners read their own listing. Admins read any listing.';

revoke all on function public.product_search_report(text, uuid, date) from public, anon;
grant execute on function public.product_search_report(text, uuid, date) to authenticated, service_role;

create or replace function public.delete_product_search()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  delete from public.product_search_daily
  where listing_kind = tg_argv[0]
    and listing_id = old.id;
  delete from public.product_search_seen
  where listing_kind = tg_argv[0]
    and listing_id = old.id;
  return old;
end;
$fn$;

revoke all on function public.delete_product_search() from public, anon, authenticated;

create trigger markets_delete_product_search
  after delete on public.markets
  for each row execute function public.delete_product_search('market');

create trigger vendors_delete_product_search
  after delete on public.vendors
  for each row execute function public.delete_product_search('vendor');

alter table public.product_search_daily enable row level security;
alter table public.product_search_seen enable row level security;

revoke all on table public.product_search_daily from public, anon, authenticated;
revoke all on table public.product_search_seen from public, anon, authenticated;

do $migration$
declare
  current_definition text := pg_catalog.pg_get_functiondef('public.reject_postgis_data_api()'::regprocedure);
  anchor constant text := '''listing_audience_report''';
  entry constant text := '''listing_audience_report'',
        ''product_search_report''';
begin
  if strpos(current_definition, '''product_search_report''') > 0 then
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
