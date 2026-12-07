-- Vendor calls the seeder upserts. The vendor workspace reads open rows.
-- Direct SQL, same path as markets and vendors. Not a listing section:
-- market upkeep does not apply, including when upkeep is manual.
-- Do not delete rows. When a call ends, update the same source_key and
-- set status to closed.

create table public.market_opportunities (
  id uuid primary key default gen_random_uuid(),
  source_key text not null,
  market_id uuid not null references public.markets (id) on delete cascade,
  title text not null,
  summary text not null,
  categories text[] not null default '{}',
  apply_url text,
  opens_on date,
  closes_on date,
  status text not null default 'open',
  source_url text,
  research_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint market_opportunities_source_key_key unique (source_key),
  constraint market_opportunities_source_key_ok check (
    char_length(source_key) between 3 and 160
    and source_key ~ '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)+$'
  ),
  constraint market_opportunities_title_ok check (
    char_length(btrim(title)) between 1 and 120
    and char_length(title) <= 120
  ),
  constraint market_opportunities_summary_ok check (
    char_length(btrim(summary)) between 1 and 800
    and char_length(summary) <= 800
  ),
  constraint market_opportunities_categories_ok check (
    categories <@ array[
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
    ]::text[]
  ),
  constraint market_opportunities_apply_url_ok check (
    apply_url is null
    or (
      char_length(apply_url) <= 2000
      and apply_url ~ '^https://[^[:space:]]+$'
    )
  ),
  constraint market_opportunities_dates_ok check (
    closes_on is null
    or opens_on is null
    or closes_on >= opens_on
  ),
  constraint market_opportunities_status_ok check (status in ('open', 'closed')),
  constraint market_opportunities_source_url_ok check (
    source_url is null
    or (
      char_length(source_url) <= 2000
      and source_url ~ '^https://[^[:space:]]+$'
    )
  ),
  constraint market_opportunities_research_notes_ok check (
    research_notes is null
    or (
      char_length(btrim(research_notes)) between 1 and 4000
      and char_length(research_notes) <= 4000
    )
  )
);

comment on table public.market_opportunities is
  'Seeder contract. Upsert on source_key with the same direct SQL connection used for markets and vendors. Do not use the public Data API. Do not delete rows. When a call ends, set status to closed on that same source_key. A later run may refresh title, summary, dates, apply_url, source_url, categories, research_notes, and status in place. Seed only a real current call: a published application window or a market openly recruiting vendors. Skip rumours, past seasons, and pages that only list who already sells there. Ignore markets.upkeep. Service role only. The vendor portal does not select source_key, source_url, or research_notes.';

comment on column public.market_opportunities.source_key is
  'Stable upsert key. Reuse it for the same opening forever. Shape: {market-slug}:{year-or-season}:{short-kind}, for example wychwood-barns:2027:vendor-call.';

comment on column public.market_opportunities.market_id is
  'Existing markets.id. Look the market up by slug. If it is not already in the directory, skip the opening. Do not create a market from this table.';

comment on column public.market_opportunities.title is
  'Short sentence-case name, 1 to 120 characters. Do not use the words table, aisle, circuit, or walk.';

comment on column public.market_opportunities.summary is
  'Who the market wants, in plain sentences, 1 to 800 characters. Do not use the words table, aisle, circuit, or walk.';

comment on column public.market_opportunities.categories is
  'Product-category slugs, the same set as vendor_menus.product_category. Empty means any vendor. Do not invent labels.';

comment on column public.market_opportunities.apply_url is
  'The market application page, https only. Null when there is no application page. Shown to the vendor.';

comment on column public.market_opportunities.opens_on is
  'First calendar day of the call. Null when unknown.';

comment on column public.market_opportunities.closes_on is
  'Last calendar day of the call. Null when there is no deadline. The vendor portal hides a row after this date in America/Toronto even if status is still open.';

comment on column public.market_opportunities.status is
  'open or closed. Closed rows stay stored and stay off the vendor portal.';

comment on column public.market_opportunities.source_url is
  'Page the opening was read from. Never selected for the vendor portal.';

comment on column public.market_opportunities.research_notes is
  'Sourcing note. Never selected for the vendor portal.';

create index market_opportunities_market_id_idx
  on public.market_opportunities (market_id);

create index market_opportunities_open_closes_idx
  on public.market_opportunities (closes_on)
  where status = 'open';

create trigger market_opportunities_updated_at
  before update on public.market_opportunities
  for each row execute function public.set_updated_at();

alter table public.market_opportunities enable row level security;

revoke all on table public.market_opportunities from public, anon, authenticated;
grant select, insert, update, delete on table public.market_opportunities to service_role;
