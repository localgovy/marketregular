-- The first recording function kept an arbitrary 40 vendor slugs.
-- Keep the first 40 in the order they were sent.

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

notify pgrst, 'reload schema';
