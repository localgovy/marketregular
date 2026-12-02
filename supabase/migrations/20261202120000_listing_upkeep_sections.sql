-- A listing can keep specific sections. upkeep is marketregular, manual, or
-- sections. The seeder reads upkeep. An array-only write sets it: none is
-- marketregular, every section is manual, and a subset is sections.
-- When upkeep and the array are both written, upkeep wins.
-- A claim does not change upkeep.

alter table public.vendors
  drop constraint if exists vendors_upkeep_ok;

alter table public.vendors
  add constraint vendors_upkeep_ok
  check (upkeep in ('marketregular', 'manual', 'sections'));

alter table public.markets
  drop constraint if exists markets_upkeep_ok;

alter table public.markets
  add constraint markets_upkeep_ok
  check (upkeep in ('marketregular', 'manual', 'sections'));

comment on column public.vendors.upkeep is
  'Seeder contract. marketregular: seed this vendor, including when claimed_by is set. manual: skip this vendor, its menu, markets, links, and photos, and do not add or remove its market_vendors rows. sections: seed this vendor, including when claimed_by is set, but skip the sections named in maintenance_opt_outs. If halls is listed, do not add or remove its market_vendors rows. Do not skip a vendor only because it is claimed. If upkeep and maintenance_opt_outs disagree, follow upkeep. sections with an empty list means marketregular.';

comment on column public.markets.upkeep is
  'Seeder contract. marketregular: seed this market, including when claimed_by is set. manual: skip this market, its hours, vendors, links, and photos, and do not add or remove its market_vendors rows. sections: seed this market, including when claimed_by is set, but skip the sections named in maintenance_opt_outs. If roster is listed, do not add or remove its market_vendors rows. Do not skip a market only because it is claimed. If upkeep and maintenance_opt_outs disagree, follow upkeep. sections with an empty list means marketregular.';

comment on column public.vendors.maintenance_opt_outs is
  'None when upkeep is marketregular, every section when it is manual, and the kept sections when it is sections. sync_listing_upkeep keeps the two in step.';

comment on column public.markets.maintenance_opt_outs is
  'None when upkeep is marketregular, every section when it is manual, and the kept sections when it is sections. sync_listing_upkeep keeps the two in step.';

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
  chosen text[];
  array_led boolean;
begin
  if new.maintenance_opt_outs is null then
    return new;
  end if;

  select coalesce(array_agg(section order by ord), '{}'::text[])
    into chosen
  from unnest(every_section) with ordinality as listed(section, ord)
  where section = any (new.maintenance_opt_outs);

  array_led := tg_op = 'INSERT' and new.upkeep = 'marketregular'
    or (
      tg_op = 'UPDATE'
      and new.upkeep is not distinct from old.upkeep
      and new.maintenance_opt_outs is distinct from old.maintenance_opt_outs
    );

  if array_led then
    new.upkeep := case
      when cardinality(chosen) = 0 then 'marketregular'
      when chosen = every_section then 'manual'
      else 'sections'
    end;
  elsif new.upkeep = 'sections' then
    if cardinality(chosen) = 0 then
      new.upkeep := 'marketregular';
    elsif chosen = every_section then
      new.upkeep := 'manual';
    end if;
  end if;

  new.maintenance_opt_outs := case new.upkeep
    when 'manual' then every_section
    when 'sections' then chosen
    else '{}'::text[]
  end;
  return new;
end;
$fn$;

revoke all on function public.sync_listing_upkeep() from public, anon, authenticated;

-- These two were expanded to every section. Put the earlier choice back
-- only while the row is still that full manual list.
update public.markets
set maintenance_opt_outs = array['roster']::text[]
where name = 'Haliburton Farmers'' Market'
  and upkeep = 'manual'
  and maintenance_opt_outs @> array['about', 'logo', 'contact', 'links', 'tags', 'place', 'hours', 'roster']::text[]
  and cardinality(maintenance_opt_outs) = 8;

update public.markets
set maintenance_opt_outs = array['links', 'hours']::text[]
where name = 'Malvern Urban Farm Farmers Market'
  and upkeep = 'manual'
  and maintenance_opt_outs @> array['about', 'logo', 'contact', 'links', 'tags', 'place', 'hours', 'roster']::text[]
  and cardinality(maintenance_opt_outs) = 8;
