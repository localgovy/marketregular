-- A dated override replaces that day's weekly hours. Closed days and special
-- hours such as 31 December 8 AM to 4 PM both live here.

create table if not exists public.market_date_overrides (
  market_id uuid not null references public.markets (id) on delete cascade,
  on_date date not null,
  closed boolean not null default false,
  opens_at time,
  closes_at time,
  note text check (note is null or char_length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (market_id, on_date),
  check (
    (closed and opens_at is null and closes_at is null)
    or (not closed and opens_at is not null and closes_at is not null and opens_at < closes_at)
  )
);

create index if not exists market_date_overrides_on_idx
  on public.market_date_overrides (on_date, market_id);

alter table public.market_date_overrides enable row level security;
revoke all on table public.market_date_overrides from public, anon, authenticated;
grant select, insert, update, delete on table public.market_date_overrides to service_role;

notify pgrst, 'reload schema';
