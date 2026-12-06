-- A direct postgres login with no SET ROLE may edit the listing columns the
-- seeding connection already maintains:
--   markets: status, slug, lat, lng
--   vendors: status, slug
--
-- current_user is not a safe check. These functions are security definer and
-- owned by postgres, so current_user is postgres for every caller, including
-- anon, authenticated, and portal RPCs. session_user is the login role:
-- postgres for that direct session, authenticator for every PostgREST request.
-- current_setting('role') keeps the caller's SET ROLE inside a security
-- definer function (and inside a security definer function that then updates
-- the row). 'none' means SET ROLE is not in effect. Any other role, including
-- anon, authenticated, and service_role, stays on the locked path.
--
-- featured, claimed_by, geofence_radius_m, review stats, selling_approved,
-- and created_by_market_id stay locked unless auth.role() is service_role.
-- A null or empty role setting stays locked too.

create or replace function public.protect_market_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_guc text := pg_catalog.current_setting('role', true);
  direct_postgres boolean :=
    session_user::text = 'postgres'
    and coalesce(role_guc, '') in ('none', 'postgres');
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if new.featured is distinct from old.featured
    or new.claimed_by is distinct from old.claimed_by
    or new.geofence_radius_m is distinct from old.geofence_radius_m
    or new.review_count is distinct from old.review_count
    or new.rating_avg is distinct from old.rating_avg
    or (
      not direct_postgres
      and (
        new.status is distinct from old.status
        or new.slug is distinct from old.slug
        or new.lat is distinct from old.lat
        or new.lng is distinct from old.lng
      )
    )
  then
    raise exception 'listing privilege columns cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.protect_vendor_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_guc text := pg_catalog.current_setting('role', true);
  direct_postgres boolean :=
    session_user::text = 'postgres'
    and coalesce(role_guc, '') in ('none', 'postgres');
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if new.claimed_by is distinct from old.claimed_by
    or new.review_count is distinct from old.review_count
    or new.rating_avg is distinct from old.rating_avg
    or new.selling_approved is distinct from old.selling_approved
    or new.created_by_market_id is distinct from old.created_by_market_id
    or (
      not direct_postgres
      and (
        new.status is distinct from old.status
        or new.slug is distinct from old.slug
      )
    )
  then
    raise exception 'listing privilege columns cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_market_privilege_columns() from public, anon, authenticated;
revoke all on function public.protect_vendor_privilege_columns() from public, anon, authenticated;
