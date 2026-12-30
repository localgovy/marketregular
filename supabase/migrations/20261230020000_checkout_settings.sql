-- One row. The website cart stays off until this is changed. No deploy is required.

create table if not exists public.checkout_settings (
  id boolean primary key default true check (id),
  mode text not null default 'off' check (mode in ('off', 'test', 'open')),
  test_vendor_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);

insert into public.checkout_settings (id, mode)
values (true, 'off')
on conflict (id) do nothing;

alter table public.checkout_settings enable row level security;
revoke all on table public.checkout_settings from public, anon, authenticated;
grant select, insert, update on table public.checkout_settings to service_role;

notify pgrst, 'reload schema';
