-- Make seeding one call. The seeder passes a market slug and a stable
-- source_key. This trims text, lowercases the key and categories, and
-- rewrites an http link to https before the checks run. A missing market,
-- an unpublished market, or an unknown category fails that row with a
-- named error and writes nothing.

create or replace function public.normalize_market_opportunity()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  cleaned text[];
begin
  new.source_key := lower(btrim(new.source_key));
  new.title := btrim(new.title);
  new.summary := btrim(new.summary);
  new.status := lower(btrim(new.status));
  new.research_notes := nullif(btrim(new.research_notes), '');
  new.apply_url := nullif(btrim(new.apply_url), '');
  new.source_url := nullif(btrim(new.source_url), '');

  if new.apply_url is not null then
    new.apply_url := regexp_replace(new.apply_url, '^https?://', 'https://', 'i');
  end if;
  if new.source_url is not null then
    new.source_url := regexp_replace(new.source_url, '^https?://', 'https://', 'i');
  end if;

  select coalesce(array_agg(category order by category), '{}'::text[])
    into cleaned
  from (
    select distinct lower(btrim(category)) as category
    from unnest(coalesce(new.categories, '{}'::text[])) as category
    where category is not null
      and btrim(category) <> ''
  ) listed;
  new.categories := cleaned;

  return new;
end;
$fn$;

revoke all on function public.normalize_market_opportunity() from public, anon, authenticated;
grant execute on function public.normalize_market_opportunity() to service_role;

drop trigger if exists market_opportunities_normalize on public.market_opportunities;
create trigger market_opportunities_normalize
  before insert or update on public.market_opportunities
  for each row execute function public.normalize_market_opportunity();

create or replace function public.upsert_market_opportunity(
  p_source_key text,
  p_market_slug text,
  p_title text,
  p_summary text,
  p_categories text[] default '{}',
  p_apply_url text default null,
  p_opens_on date default null,
  p_closes_on date default null,
  p_status text default 'open',
  p_source_url text default null,
  p_research_notes text default null
) returns uuid
language plpgsql
set search_path = public
as $fn$
declare
  allowed constant text[] := array[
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
  ];
  market_slug text := lower(btrim(p_market_slug));
  found_market_id uuid;
  market_status text;
  normalized_key text := lower(btrim(p_source_key));
  opportunity_status text := lower(btrim(coalesce(p_status, 'open')));
  unknown_categories text;
  opportunity_id uuid;
begin
  if normalized_key is null
    or normalized_key !~ '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)+$'
    or char_length(normalized_key) > 160 then
    raise exception 'source_key must look like wychwood-barns:2027:vendor-call'
      using errcode = '23514';
  end if;

  if char_length(btrim(p_title)) not between 1 and 120 then
    raise exception 'title must be 1 to 120 characters'
      using errcode = '23514';
  end if;
  if char_length(btrim(p_summary)) not between 1 and 800 then
    raise exception 'summary must be 1 to 800 characters'
      using errcode = '23514';
  end if;
  if opportunity_status not in ('open', 'closed') then
    raise exception 'status must be open or closed'
      using errcode = '23514';
  end if;
  if p_opens_on is not null and p_closes_on is not null and p_closes_on < p_opens_on then
    raise exception 'closes_on is before opens_on'
      using errcode = '23514';
  end if;
  if p_research_notes is not null and char_length(btrim(p_research_notes)) > 4000 then
    raise exception 'research_notes must be 4000 characters or fewer'
      using errcode = '23514';
  end if;

  select string_agg(category, ', ' order by category)
    into unknown_categories
  from (
    select distinct lower(btrim(category)) as category
    from unnest(coalesce(p_categories, '{}'::text[])) as category
    where category is not null
      and btrim(category) <> ''
  ) listed
  where category <> all (allowed);
  if unknown_categories is not null then
    raise exception 'unknown category: %', unknown_categories
      using errcode = '23514';
  end if;

  select id, status::text
    into found_market_id, market_status
  from public.markets
  where slug = market_slug;

  if found_market_id is null then
    raise exception 'market not in directory: %', market_slug
      using errcode = '23503';
  end if;
  if market_status <> 'published' then
    raise exception 'market is not published: %', market_slug
      using errcode = '23514';
  end if;

  insert into public.market_opportunities (
    source_key,
    market_id,
    title,
    summary,
    categories,
    apply_url,
    opens_on,
    closes_on,
    status,
    source_url,
    research_notes
  ) values (
    normalized_key,
    found_market_id,
    p_title,
    p_summary,
    coalesce(p_categories, '{}'::text[]),
    p_apply_url,
    p_opens_on,
    p_closes_on,
    opportunity_status,
    p_source_url,
    p_research_notes
  )
  on conflict (source_key) do update set
    market_id = excluded.market_id,
    title = excluded.title,
    summary = excluded.summary,
    categories = excluded.categories,
    apply_url = excluded.apply_url,
    opens_on = excluded.opens_on,
    closes_on = excluded.closes_on,
    status = excluded.status,
    source_url = excluded.source_url,
    research_notes = excluded.research_notes
  returning id into opportunity_id;

  return opportunity_id;
end;
$fn$;

revoke all on function public.upsert_market_opportunity(text, text, text, text, text[], text, date, date, text, text, text) from public, anon, authenticated;
grant execute on function public.upsert_market_opportunity(text, text, text, text, text[], text, date, date, text, text, text) to service_role;

comment on function public.upsert_market_opportunity(text, text, text, text, text[], text, date, date, text, text, text) is
  'Seeder write path. Direct SQL only, same connection as markets and vendors. Do not use the public Data API. Upsert on source_key. Pass the market slug, not an id. Reuse the same source_key forever, shaped market-slug:year-or-season:short-kind. categories is a subset of the vendor menu category slugs, or an empty array for any vendor. status is open or closed. Set closed when the call ends; do not delete the row. apply_url and source_url are http or https. Dates are calendar dates or null. Ignore markets.upkeep.';

comment on table public.market_opportunities is
  'Vendor calls. Write them with upsert_market_opportunity. Direct SQL only. Do not delete rows. The vendor portal reads open rows for published markets and does not select source_key, source_url, or research_notes.';
