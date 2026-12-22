export const importDbPrelude = `
create schema if not exists auth;
create table auth.session (
  role text not null,
  uid uuid
);
insert into auth.session (role, uid) values ('anon', null);
create function auth.role()
returns text language sql stable as $$ select role from auth.session $$;
create function auth.uid()
returns uuid language sql stable as $$ select uid from auth.session $$;

create table auth.users (
  id uuid primary key,
  email_confirmed_at timestamptz,
  banned_until timestamptz,
  deleted_at timestamptz,
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

do $$ begin
  create role anon;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role authenticated;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role service_role;
exception when duplicate_object then null;
end $$;

create table public.vendors (
  id uuid primary key,
  slug text not null,
  name text not null,
  claimed_by uuid,
  status text not null default 'published'
);
create table public.vendor_menus (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  name text not null,
  description text,
  price_cents integer,
  season text,
  dietary text[] not null default '{}',
  for_sale boolean not null default false,
  offer_delivery boolean not null default false,
  offer_pickup boolean not null default false,
  offer_preorder boolean not null default false,
  offer_terms text,
  menu_section text,
  menu_section_order smallint,
  contains_alcohol boolean not null default false,
  product_category text
);
create table public.mail_sends (
  id bigint generated always as identity primary key,
  kind text not null,
  key_hash text not null,
  created_at timestamptz not null default now()
);
create table public.census_calls (n integer not null);
insert into public.census_calls (n) values (0);
create function public.touch_import_census()
returns trigger language plpgsql as $$
begin
  update public.census_calls set n = n + 1;
  return null;
end $$;
create trigger import_census_on_vendor_menus
after insert or update or delete on public.vendor_menus
for each statement execute function public.touch_import_census();

create function public.password_change_pending()
returns boolean language sql stable as $$
  select coalesce(
    (
      select (raw_app_meta_data ->> 'must_set_password') = 'true'
      from auth.users
      where id = auth.uid()
    ),
    false
  );
$$;
create function public.owns_vendor(p_id uuid)
returns boolean language sql stable as $$
  select not public.password_change_pending()
    and exists (
      select 1 from public.vendors
      where id = p_id and claimed_by = auth.uid()
    );
$$;
create function public.portal_tags(p_tags text[], p_cap integer)
returns text[] language sql as $$
  select coalesce(p_tags, '{}'::text[]);
$$;
`;
