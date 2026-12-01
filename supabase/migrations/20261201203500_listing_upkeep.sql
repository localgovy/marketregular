-- One switch per listing decides whether directory upkeep may update it.
-- The seeder reads upkeep. maintenance_opt_outs moves with it so checks on a
-- single section agree: manual holds every section, marketregular holds none.
-- A claim does not change upkeep.

alter table public.vendors
  add column if not exists upkeep text not null default 'marketregular';

alter table public.markets
  add column if not exists upkeep text not null default 'marketregular';

alter table public.vendors
  drop constraint if exists vendors_upkeep_ok;

alter table public.vendors
  add constraint vendors_upkeep_ok
  check (upkeep in ('marketregular', 'manual'));

alter table public.markets
  drop constraint if exists markets_upkeep_ok;

alter table public.markets
  add constraint markets_upkeep_ok
  check (upkeep in ('marketregular', 'manual'));

comment on column public.vendors.upkeep is
  'Seeder contract. marketregular: seed this vendor, including when claimed_by is set. manual: skip this vendor, its menu, markets, links, and photos, and do not add or remove its market_vendors rows. Do not skip a vendor only because it is claimed. If upkeep and maintenance_opt_outs disagree, follow upkeep.';

comment on column public.markets.upkeep is
  'Seeder contract. marketregular: seed this market, including when claimed_by is set. manual: skip this market, its hours, vendors, links, and photos, and do not add or remove its market_vendors rows. Do not skip a market only because it is claimed. If upkeep and maintenance_opt_outs disagree, follow upkeep.';

comment on column public.vendors.maintenance_opt_outs is
  'Every section when upkeep is manual, none when it is marketregular. sync_listing_upkeep keeps the two in step.';

comment on column public.markets.maintenance_opt_outs is
  'Every section when upkeep is manual, none when it is marketregular. sync_listing_upkeep keeps the two in step.';

create or replace function public.sync_listing_upkeep()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  every_section text[] := case tg_table_name
    when 'vendors' then array['about', 'logo', 'contact', 'links', 'tags', 'menu', 'halls']::text[]
    when 'markets' then array['about', 'logo', 'contact', 'links', 'tags', 'place', 'hours', 'roster']::text[]
  end;
begin
  if new.maintenance_opt_outs is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if cardinality(new.maintenance_opt_outs) > 0 then
      new.upkeep := 'manual';
    end if;
  elsif new.upkeep is not distinct from old.upkeep
    and new.maintenance_opt_outs is distinct from old.maintenance_opt_outs
  then
    new.upkeep := case when cardinality(new.maintenance_opt_outs) > 0 then 'manual' else 'marketregular' end;
  end if;
  new.maintenance_opt_outs := case when new.upkeep = 'manual' then every_section else '{}'::text[] end;
  return new;
end;
$fn$;

revoke all on function public.sync_listing_upkeep() from public, anon, authenticated;

drop trigger if exists sync_listing_upkeep on public.vendors;
create trigger sync_listing_upkeep
  before insert or update of upkeep, maintenance_opt_outs on public.vendors
  for each row
  execute function public.sync_listing_upkeep();

drop trigger if exists sync_listing_upkeep on public.markets;
create trigger sync_listing_upkeep
  before insert or update of upkeep, maintenance_opt_outs on public.markets
  for each row
  execute function public.sync_listing_upkeep();

-- The trigger fills every section on these rows.
update public.vendors
set upkeep = 'manual'
where cardinality(maintenance_opt_outs) > 0;

update public.markets
set upkeep = 'manual'
where cardinality(maintenance_opt_outs) > 0;
