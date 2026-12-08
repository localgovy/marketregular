-- Structured booth fees, organizer contact, requirements, deadline basis,
-- an opening month, and the market dates and place. The vendor portal
-- can filter on these. Fees are stored only as published: a missing
-- figure stays null. Existing callers of upsert_market_opportunity keep
-- the same arguments. New arguments are optional. On an update, omitted
-- detail arguments leave the stored detail in place, so a seeder that
-- has not started passing them does not wipe a row.

alter table public.market_opportunities
  add column if not exists fee_label text,
  add column if not exists fee_amount_cents integer,
  add column if not exists fee_unit text,
  add column if not exists organizer_email text,
  add column if not exists organizer_phone text,
  add column if not exists requirements text,
  add column if not exists requirement_flags text[] not null default '{}',
  add column if not exists deadline_basis text,
  add column if not exists opens_month date,
  add column if not exists event_starts_on date,
  add column if not exists event_ends_on date,
  add column if not exists event_venue text;

alter table public.market_opportunities
  drop constraint if exists market_opportunities_fee_ok,
  drop constraint if exists market_opportunities_organizer_email_ok,
  drop constraint if exists market_opportunities_organizer_phone_ok,
  drop constraint if exists market_opportunities_requirements_ok,
  drop constraint if exists market_opportunities_requirement_flags_ok,
  drop constraint if exists market_opportunities_deadline_basis_ok,
  drop constraint if exists market_opportunities_opens_month_ok,
  drop constraint if exists market_opportunities_event_dates_ok,
  drop constraint if exists market_opportunities_event_venue_ok;

alter table public.market_opportunities
  add constraint market_opportunities_fee_ok check (
    (
      fee_label is null
      or (
        char_length(btrim(fee_label)) between 1 and 400
        and char_length(fee_label) <= 400
      )
    )
    and (fee_amount_cents is null or fee_amount_cents between 0 and 10000000)
    and (
      fee_unit is null
      or fee_unit in ('daily', 'weekly', 'per-event', 'seasonal', 'per-table')
    )
    and (fee_amount_cents is null or (fee_unit is not null and fee_label is not null))
    and (fee_unit is null or fee_label is not null)
  ),
  add constraint market_opportunities_organizer_email_ok check (
    organizer_email is null
    or (
      char_length(organizer_email) <= 120
      and organizer_email ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
    )
  ),
  add constraint market_opportunities_organizer_phone_ok check (
    organizer_phone is null
    or (
      char_length(organizer_phone) <= 40
      and organizer_phone ~ '[0-9]'
      and organizer_phone ~* '^[0-9+().[:space:].-]+([[:space:]]*(ext\.?|x)[[:space:]]*[0-9]+)?$'
    )
  ),
  add constraint market_opportunities_requirements_ok check (
    requirements is null
    or (
      char_length(btrim(requirements)) between 1 and 800
      and char_length(requirements) <= 800
    )
  ),
  add constraint market_opportunities_requirement_flags_ok check (
    requirement_flags <@ array['insurance', 'juried', 'producer-only', 'food-permit']::text[]
  ),
  add constraint market_opportunities_deadline_basis_ok check (
    deadline_basis is null
    or (
      deadline_basis in ('organizer', 'estimate')
      and closes_on is not null
    )
  ),
  add constraint market_opportunities_opens_month_ok check (
    opens_month is null
    or extract(day from opens_month)::integer = 1
  ),
  add constraint market_opportunities_event_dates_ok check (
    event_ends_on is null
    or event_starts_on is null
    or event_ends_on >= event_starts_on
  ),
  add constraint market_opportunities_event_venue_ok check (
    event_venue is null
    or (
      char_length(btrim(event_venue)) between 1 and 200
      and char_length(event_venue) <= 200
    )
  );

comment on column public.market_opportunities.fee_label is
  'The booth fee as published, with its unit kept in the words. Null when no fee is published. Do not store a guessed figure, a computed daily equivalent, or the words "not published".';

comment on column public.market_opportunities.fee_amount_cents is
  'One published booth price in cents, from 0 to 10000000. Null unless the organizer published a single number. Leave null for a range, a starting-at price, several tiers, or a per-square-foot rate. Do not add tax. Do not pick one number out of a range. Do not convert a seasonal price into a daily price.';

comment on column public.market_opportunities.fee_unit is
  'daily, weekly, per-event, seasonal, or per-table. Required when fee_amount_cents is set, and only with fee_label. per-event is one market, one weekend, or one show. seasonal is a season or a calendar year. per-table is one table or booth space. Null when the published fee has no single unit.';

comment on column public.market_opportunities.organizer_email is
  'Mailbox for this call. Not the market listing email. Null when unpublished.';

comment on column public.market_opportunities.organizer_phone is
  'Phone for this call. Not the market listing phone. Null when unpublished. An extension may use ext or x, in either case.';

comment on column public.market_opportunities.requirements is
  'Published requirements in a sentence, 1 to 800 characters. Null when none were published. Do not use the words table, aisle, circuit, or walk.';

comment on column public.market_opportunities.requirement_flags is
  'Subset of insurance, juried, producer-only, food-permit. Empty when none of those were published. Do not infer a flag from a vague line.';

comment on column public.market_opportunities.deadline_basis is
  'organizer when the organizer published closes_on. estimate when nothing was published and closes_on is the day before the market. Null when there is no deadline, including a rolling call. Requires closes_on.';

comment on column public.market_opportunities.opens_month is
  'First calendar day of the month when the organizer published only a month, such as 2027-01-01 for January 2027. Leave opens_on null. The vendor portal lists that row as opening soon and does not count it as an open call. Null when the open day is known or the call is already open.';

comment on column public.market_opportunities.event_starts_on is
  'First day the market happens. Not the application open day. Null when unpublished.';

comment on column public.market_opportunities.event_ends_on is
  'Last day the market happens. Null for a one-day market, or when unpublished.';

comment on column public.market_opportunities.event_venue is
  'Where the market happens, 1 to 200 characters. Shown with the dates as Market on <date> at <place>. Null when unpublished.';

create index if not exists market_opportunities_open_fee_idx
  on public.market_opportunities (fee_unit, fee_amount_cents)
  where status = 'open' and fee_amount_cents is not null;

create index if not exists market_opportunities_opening_soon_idx
  on public.market_opportunities (opens_month)
  where status = 'open' and opens_on is null and opens_month is not null;

create or replace function public.normalize_market_opportunity()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  cleaned text[];
  flags text[];
begin
  new.source_key := lower(btrim(new.source_key));
  new.title := btrim(new.title);
  new.summary := btrim(new.summary);
  new.status := lower(btrim(new.status));
  new.research_notes := nullif(btrim(new.research_notes), '');
  new.apply_url := nullif(btrim(new.apply_url), '');
  new.source_url := nullif(btrim(new.source_url), '');
  new.fee_label := nullif(btrim(new.fee_label), '');
  new.fee_unit := nullif(lower(btrim(new.fee_unit)), '');
  new.organizer_email := nullif(lower(btrim(new.organizer_email)), '');
  new.organizer_phone := nullif(btrim(new.organizer_phone), '');
  new.requirements := nullif(btrim(new.requirements), '');
  new.event_venue := nullif(btrim(new.event_venue), '');
  new.deadline_basis := nullif(lower(btrim(new.deadline_basis)), '');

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

  select coalesce(array_agg(flag order by flag), '{}'::text[])
    into flags
  from (
    select distinct lower(btrim(flag)) as flag
    from unnest(coalesce(new.requirement_flags, '{}'::text[])) as flag
    where flag is not null
      and btrim(flag) <> ''
  ) listed;
  new.requirement_flags := flags;

  return new;
end;
$fn$;

drop function if exists public.upsert_market_opportunity(text, text, text, text, text[], text, date, date, text, text, text);
drop function if exists public.upsert_market_opportunity(
  text, text, text, text, text[], text, date, date, text, text, text,
  text, integer, text, text, text, text, text[], text, date, date, date, text, boolean
);

create function public.upsert_market_opportunity(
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
  p_research_notes text default null,
  p_fee_label text default null,
  p_fee_amount_cents integer default null,
  p_fee_unit text default null,
  p_organizer_email text default null,
  p_organizer_phone text default null,
  p_requirements text default null,
  p_requirement_flags text[] default '{}',
  p_deadline_basis text default null,
  p_opens_month date default null,
  p_event_starts_on date default null,
  p_event_ends_on date default null,
  p_event_venue text default null,
  p_replace_details boolean default false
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
  allowed_flags constant text[] := array[
    'insurance',
    'juried',
    'producer-only',
    'food-permit'
  ];
  allowed_units constant text[] := array[
    'daily',
    'weekly',
    'per-event',
    'seasonal',
    'per-table'
  ];
  market_slug text := lower(btrim(p_market_slug));
  found_market_id uuid;
  market_status text;
  normalized_key text := lower(btrim(p_source_key));
  opportunity_status text := lower(btrim(coalesce(p_status, 'open')));
  unknown_categories text;
  unknown_flags text;
  v_fee_label text := nullif(btrim(coalesce(p_fee_label, '')), '');
  v_fee_unit text := nullif(lower(btrim(coalesce(p_fee_unit, ''))), '');
  v_organizer_email text := nullif(lower(btrim(coalesce(p_organizer_email, ''))), '');
  v_organizer_phone text := nullif(btrim(coalesce(p_organizer_phone, '')), '');
  v_requirements text := nullif(btrim(coalesce(p_requirements, '')), '');
  v_event_venue text := nullif(btrim(coalesce(p_event_venue, '')), '');
  v_deadline_basis text := nullif(lower(btrim(coalesce(p_deadline_basis, ''))), '');
  v_requirement_flags text[];
  v_details_touched boolean;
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

  if v_fee_label is not null and char_length(v_fee_label) > 400 then
    raise exception 'fee text must be 400 characters or fewer'
      using errcode = '23514';
  end if;
  if p_fee_amount_cents is not null and p_fee_amount_cents not between 0 and 10000000 then
    raise exception 'fee_amount_cents must be a published amount from 0 to 10000000'
      using errcode = '23514';
  end if;
  if v_fee_unit is not null and v_fee_unit <> all (allowed_units) then
    raise exception 'fee_unit must be daily, weekly, per-event, seasonal, or per-table'
      using errcode = '23514';
  end if;
  if p_fee_amount_cents is not null and v_fee_unit is null then
    raise exception 'fee_amount_cents needs fee_unit'
      using errcode = '23514';
  end if;
  if (p_fee_amount_cents is not null or v_fee_unit is not null) and v_fee_label is null then
    raise exception 'a published fee needs the fee text'
      using errcode = '23514';
  end if;

  if v_organizer_email is not null and (
    char_length(v_organizer_email) > 120
    or v_organizer_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
  ) then
    raise exception 'organizer_email is not an email'
      using errcode = '23514';
  end if;
  if v_organizer_phone is not null and (
    char_length(v_organizer_phone) > 40
    or v_organizer_phone !~ '[0-9]'
    or v_organizer_phone !~* '^[0-9+().[:space:].-]+([[:space:]]*(ext\.?|x)[[:space:]]*[0-9]+)?$'
  ) then
    raise exception 'organizer_phone is not a phone number'
      using errcode = '23514';
  end if;
  if v_requirements is not null and char_length(v_requirements) > 800 then
    raise exception 'requirements must be 800 characters or fewer'
      using errcode = '23514';
  end if;

  select coalesce(array_agg(flag order by flag), '{}'::text[])
    into v_requirement_flags
  from (
    select distinct lower(btrim(flag)) as flag
    from unnest(coalesce(p_requirement_flags, '{}'::text[])) as flag
    where flag is not null
      and btrim(flag) <> ''
  ) listed;
  select string_agg(flag, ', ' order by flag)
    into unknown_flags
  from unnest(v_requirement_flags) as flag
  where flag <> all (allowed_flags);
  if unknown_flags is not null then
    raise exception 'unknown requirement: %', unknown_flags
      using errcode = '23514';
  end if;

  if v_deadline_basis is not null and v_deadline_basis not in ('organizer', 'estimate') then
    raise exception 'deadline_basis must be organizer or estimate'
      using errcode = '23514';
  end if;
  if v_deadline_basis is not null and p_closes_on is null then
    raise exception 'deadline_basis needs closes_on'
      using errcode = '23514';
  end if;
  if p_opens_month is not null and extract(day from p_opens_month)::integer <> 1 then
    raise exception 'opens_month must be the first day of the month'
      using errcode = '23514';
  end if;
  if p_event_starts_on is not null and p_event_ends_on is not null and p_event_ends_on < p_event_starts_on then
    raise exception 'event_ends_on is before event_starts_on'
      using errcode = '23514';
  end if;
  if v_event_venue is not null and char_length(v_event_venue) > 200 then
    raise exception 'event_venue must be 200 characters or fewer'
      using errcode = '23514';
  end if;

  -- An exact open day wins. A month passed beside it is not a separate edit.
  if p_opens_on is not null then
    p_opens_month := null;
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

  v_details_touched := coalesce(p_replace_details, false)
    or v_fee_label is not null
    or p_fee_amount_cents is not null
    or v_fee_unit is not null
    or v_organizer_email is not null
    or v_organizer_phone is not null
    or v_requirements is not null
    or cardinality(v_requirement_flags) > 0
    or v_deadline_basis is not null
    or p_opens_month is not null
    or p_event_starts_on is not null
    or p_event_ends_on is not null
    or v_event_venue is not null;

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
    research_notes,
    fee_label,
    fee_amount_cents,
    fee_unit,
    organizer_email,
    organizer_phone,
    requirements,
    requirement_flags,
    deadline_basis,
    opens_month,
    event_starts_on,
    event_ends_on,
    event_venue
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
    p_research_notes,
    v_fee_label,
    p_fee_amount_cents,
    v_fee_unit,
    v_organizer_email,
    v_organizer_phone,
    v_requirements,
    v_requirement_flags,
    v_deadline_basis,
    p_opens_month,
    p_event_starts_on,
    p_event_ends_on,
    v_event_venue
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
    research_notes = excluded.research_notes,
    fee_label = case when v_details_touched then excluded.fee_label else market_opportunities.fee_label end,
    fee_amount_cents = case when v_details_touched then excluded.fee_amount_cents else market_opportunities.fee_amount_cents end,
    fee_unit = case when v_details_touched then excluded.fee_unit else market_opportunities.fee_unit end,
    organizer_email = case when v_details_touched then excluded.organizer_email else market_opportunities.organizer_email end,
    organizer_phone = case when v_details_touched then excluded.organizer_phone else market_opportunities.organizer_phone end,
    requirements = case when v_details_touched then excluded.requirements else market_opportunities.requirements end,
    requirement_flags = case when v_details_touched then excluded.requirement_flags else market_opportunities.requirement_flags end,
    deadline_basis = case
      when excluded.closes_on is null then null
      when v_details_touched then excluded.deadline_basis
      when excluded.closes_on is distinct from market_opportunities.closes_on then null
      else market_opportunities.deadline_basis
    end,
    opens_month = case
      when excluded.opens_on is not null then null
      when v_details_touched then excluded.opens_month
      else market_opportunities.opens_month
    end,
    event_starts_on = case when v_details_touched then excluded.event_starts_on else market_opportunities.event_starts_on end,
    event_ends_on = case when v_details_touched then excluded.event_ends_on else market_opportunities.event_ends_on end,
    event_venue = case when v_details_touched then excluded.event_venue else market_opportunities.event_venue end
  returning id into opportunity_id;

  return opportunity_id;
end;
$fn$;

revoke all on function public.upsert_market_opportunity(
  text, text, text, text, text[], text, date, date, text, text, text,
  text, integer, text, text, text, text, text[], text, date, date, date, text, boolean
) from public, anon, authenticated;

grant execute on function public.upsert_market_opportunity(
  text, text, text, text, text[], text, date, date, text, text, text,
  text, integer, text, text, text, text, text[], text, date, date, date, text, boolean
) to service_role;

comment on function public.upsert_market_opportunity(
  text, text, text, text, text[], text, date, date, text, text, text,
  text, integer, text, text, text, text, text[], text, date, date, date, text, boolean
) is
  'Seeder write path. Direct SQL only, same connection as markets and vendors. Do not use the public Data API. Upsert on source_key. Pass the market slug, not an id. Reuse the same source_key forever, shaped market-slug:season:host. The first eleven arguments match the previous signature and keep their defaults. New arguments are optional. On insert they are stored, null when omitted. On update, detail columns change only when one of them is passed or p_replace_details is true, and then every detail column is replaced, including nulls. Pass the full detail whenever you change any of it. closes_on is always written. A null or changed closes_on clears deadline_basis unless this call passes a new basis. A non-null opens_on clears opens_month and does not, by itself, replace the other detail. fee_label is the published fee text. fee_amount_cents is one published price in cents and stays null when the fee is a range, a starting price, or unpublished. fee_unit is daily, weekly, per-event, seasonal, or per-table. organizer_email and organizer_phone are for this call, not the market listing. requirement_flags is a subset of insurance, juried, producer-only, food-permit. deadline_basis is organizer or estimate and needs closes_on. opens_month is the first of the month when no exact open day was published. event_starts_on, event_ends_on, and event_venue are the market, not the application window. Do not guess a fee. Ignore markets.upkeep.';

comment on table public.market_opportunities is
  'Vendor calls. Write them with upsert_market_opportunity. Direct SQL only. Do not delete rows. The vendor portal reads open rows for published markets and does not select source_key, source_url, or research_notes. A row with opens_month and no opens_on is opening soon, not an open call. An estimate deadline is closes_on set to the day before the market.';

notify pgrst, 'reload schema';
