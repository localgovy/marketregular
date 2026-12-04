-- Keep ownership, selling, the profile role, and any approval in one transaction.
-- The public RPCs check the service JWT and the shared vendor helper is private.
create or replace function private.assign_vendor_listing(p_vendor_id uuid, p_user_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_owner uuid;
  v_slug text;
  v_role public.user_role;
begin
  select v.claimed_by, v.slug into v_owner, v_slug
  from public.vendors v
  where v.id = p_vendor_id
  for no key update;
  if not found then
    raise exception 'That vendor is missing' using errcode = 'P0001';
  end if;
  if v_owner is not null and v_owner is distinct from p_user_id then
    raise exception 'Someone else already runs this stall' using errcode = 'P0001';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = p_user_id
  for no key update;
  if not found then
    raise exception 'That account profile is missing' using errcode = 'P0001';
  end if;
  update public.profiles
  set role = 'vendor'
  where id = p_user_id and role is distinct from 'admin' and role is distinct from 'vendor';
  if not found and v_role not in ('admin', 'vendor') then
    raise exception 'Could not open the vendor editor' using errcode = 'P0001';
  end if;

  if v_owner is null then
    update public.vendors
    set claimed_by = p_user_id
    where id = p_vendor_id and claimed_by is null;
    if not found then
      raise exception 'Could not assign that vendor' using errcode = 'P0001';
    end if;

    -- The ownership trigger clears selling in the statement changing the owner.
    update public.vendors
    set selling_approved = true
    where id = p_vendor_id and claimed_by = p_user_id;
    if not found then
      raise exception 'Could not turn on selling' using errcode = 'P0001';
    end if;
  end if;

  return v_slug;
end;
$fn$;

revoke all on function private.assign_vendor_listing(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.assign_vendor_owner(p_vendor_id uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_user_id uuid;
  v_app_id uuid;
  v_slug text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_user_id := public.auth_user_id_for_email(p_email);
  if v_user_id is null then
    raise exception 'No account uses that email' using errcode = 'P0001';
  end if;

  -- Match the lock order of portal assignment: application, then vendor, then profile.
  select a.id into v_app_id
  from public.portal_applications a
  where a.user_id = v_user_id and a.kind = 'vendor' and a.status = 'pending'
  for no key update;

  v_slug := private.assign_vendor_listing(p_vendor_id, v_user_id);

  if v_app_id is not null then
    update public.portal_applications
    set status = 'approved', assigned_target_id = p_vendor_id
    where id = v_app_id and status = 'pending';
    if not found then
      raise exception 'Could not approve that request' using errcode = 'P0001';
    end if;
  end if;

  return v_slug;
end;
$fn$;

revoke all on function public.assign_vendor_owner(uuid, text) from public, anon, authenticated;
grant execute on function public.assign_vendor_owner(uuid, text) to service_role;

create or replace function public.assign_portal_application(p_id uuid, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  app public.portal_applications%rowtype;
  listing_claimed uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into app
  from public.portal_applications
  where id = p_id
  for no key update;
  if not found then
    raise exception 'That request is missing' using errcode = 'P0001';
  end if;
  if app.status <> 'pending' then
    raise exception 'That request is already decided' using errcode = 'P0001';
  end if;

  if app.kind = 'vendor' then
    perform private.assign_vendor_listing(p_target_id, app.user_id);
  elsif app.kind = 'market' then
    select claimed_by into listing_claimed
    from public.markets
    where id = p_target_id
    for update;
    if not found then
      raise exception 'That market is missing' using errcode = 'P0001';
    end if;
    if listing_claimed is not null and listing_claimed is distinct from app.user_id then
      raise exception 'Someone else already runs this market' using errcode = 'P0001';
    end if;
    if listing_claimed is null then
      update public.markets
      set claimed_by = app.user_id
      where id = p_target_id and claimed_by is null;
      if not found then
        raise exception 'Someone else already runs this market' using errcode = 'P0001';
      end if;
    end if;
  else
    raise exception 'That request is missing' using errcode = 'P0001';
  end if;

  update public.portal_applications
  set status = 'approved', assigned_target_id = p_target_id
  where id = p_id and status = 'pending';
  if not found then
    raise exception 'Could not approve that request' using errcode = 'P0001';
  end if;
end;
$fn$;

revoke all on function public.assign_portal_application(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_portal_application(uuid, uuid) to service_role;

create or replace function public.create_and_assign_vendor_application(p_id uuid)
returns table (id uuid, slug text)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  app public.portal_applications%rowtype;
  v_name text;
  v_id uuid;
  v_slug text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into app
  from public.portal_applications a
  where a.id = p_id
  for no key update;
  if not found then
    raise exception 'That request is missing' using errcode = 'P0001';
  end if;
  if app.status <> 'pending' then
    raise exception 'That request is already decided' using errcode = 'P0001';
  end if;
  if app.kind <> 'vendor' then
    raise exception 'Choose a listing' using errcode = 'P0001';
  end if;
  v_name := btrim(coalesce(app.organization_name, ''));
  if char_length(v_name) < 2 then
    raise exception 'This request did not name a stall' using errcode = 'P0001';
  end if;

  -- The slug helper's transaction lock now covers the insert too.
  insert into public.vendors as v (name, slug, status, tags)
  values (v_name, public.portal_vendor_slug(v_name), 'published', '{}')
  returning v.id, v.slug into v_id, v_slug;
  if not found then
    raise exception 'Could not create that listing' using errcode = 'P0001';
  end if;

  perform public.assign_portal_application(p_id, v_id);
  return query select v_id, v_slug;
end;
$fn$;

revoke all on function public.create_and_assign_vendor_application(uuid) from public, anon, authenticated;
grant execute on function public.create_and_assign_vendor_application(uuid) to service_role;

-- Keep the automatic signup history check in the same transaction as the
-- insert. A pending-only unique index cannot catch a replay after a decision.
create or replace function public.insert_portal_application(
  p_kind public.claim_target,
  p_request_id uuid,
  p_organization_name text,
  p_automatic boolean
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
begin
  if v_user_id is null or p_kind is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- Serialize inserts from the callback and explicit form for this user/kind.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('portal-application:' || v_user_id::text || ':' || p_kind::text, 0)
  );
  if p_automatic and exists (
    select 1 from public.portal_applications a
    where a.user_id = v_user_id and a.kind = p_kind
      and (
        a.status = 'pending'
        or (p_request_id is not null and a.requested_target_id = p_request_id)
        or (p_request_id is null and a.requested_target_id is null
          and a.organization_name = pg_catalog.btrim(p_organization_name))
      )
  ) then
    return null;
  end if;

  insert into public.portal_applications (user_id, kind, requested_target_id, organization_name)
  values (v_user_id, p_kind, p_request_id, p_organization_name)
  returning id into v_id;
  return v_id;
end;
$fn$;

revoke all on function public.insert_portal_application(public.claim_target, uuid, text, boolean)
  from public, anon, service_role;
grant execute on function public.insert_portal_application(public.claim_target, uuid, text, boolean)
  to authenticated;
