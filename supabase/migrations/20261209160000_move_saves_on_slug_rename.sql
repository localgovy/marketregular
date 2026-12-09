-- A market or vendor slug rename keeps signed-in saves on the listing.
-- Page views already follow the listing id. Saves are stored by slug.
-- The directory bot does not write listing_traffic_daily or listing_traffic_seen.

create or replace function private.record_listing_slug_alias()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k text := tg_argv[0];
begin
  if k is null or k not in ('market', 'vendor') then
    return new;
  end if;
  if new.slug is not distinct from old.slug then
    return new;
  end if;
  if old.slug is null or new.slug is null then
    return new;
  end if;

  -- The new live slug must not redirect away from itself.
  delete from public.listing_slug_aliases
  where kind = k
    and from_slug = new.slug;

  -- Collapse A→old into A→new so crawlers never hop twice.
  update public.listing_slug_aliases
  set to_slug = new.slug
  where kind = k
    and to_slug = old.slug
    and from_slug <> new.slug;

  insert into public.listing_slug_aliases (kind, from_slug, to_slug)
  values (k, old.slug, new.slug)
  on conflict (kind, from_slug) do update
    set to_slug = excluded.to_slug;

  delete from public.listing_slug_aliases
  where kind = k
    and from_slug = to_slug;

  -- Keep the earlier save when this person already saved both slugs.
  update public.saves as kept
  set created_at = least(kept.created_at, moved.created_at)
  from public.saves as moved
  where kept.user_id = moved.user_id
    and kept.kind = k
    and moved.kind = k
    and kept.slug = new.slug
    and moved.slug = old.slug
    and moved.created_at < kept.created_at;

  delete from public.saves as old_row
  using public.saves as kept
  where old_row.user_id = kept.user_id
    and old_row.kind = k
    and kept.kind = k
    and old_row.slug = old.slug
    and kept.slug = new.slug;

  update public.saves
  set slug = new.slug
  where kind = k
    and slug = old.slug;

  return new;
end;
$$;

comment on function private.record_listing_slug_alias() is
  'After a market or vendor slug change, record the old URL and move saves of that kind onto the new slug.';

revoke all on function private.record_listing_slug_alias() from public, anon, authenticated;
