-- Ownership can be granted only for a published listing. A draft stays unclaimed.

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
  v_status public.listing_status;
begin
  select v.claimed_by, v.slug, v.status into v_owner, v_slug, v_status
  from public.vendors v
  where v.id = p_vendor_id
  for no key update;
  if not found then
    raise exception 'That vendor is missing' using errcode = 'P0001';
  end if;
  if v_status is distinct from 'published'::public.listing_status then
    raise exception 'That listing is not published' using errcode = 'P0001';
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

create or replace function public.decide_claim(p_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  claim public.claim_requests%rowtype;
  assigned uuid;
  previous_owner uuid;
  v_app_id uuid;
  v_status public.listing_status;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'Unknown claim status';
  end if;

  select * into claim from public.claim_requests where id = p_id for update;
  if not found then
    raise exception 'Claim not found';
  end if;
  if claim.status is distinct from 'pending'::public.claim_status then
    raise exception 'That claim is already decided' using errcode = 'P0001';
  end if;

  if p_status = 'approved'
    and claim.user_id is not null
    and claim.target_type in ('market'::public.claim_target, 'vendor'::public.claim_target)
  then
    select a.id into v_app_id
    from public.portal_applications a
    where a.user_id = claim.user_id
      and a.kind = claim.target_type
      and a.status = 'pending'::public.claim_status
    for no key update;
  end if;

  if p_status = 'approved' then
    if claim.target_type = 'market' then
      select status into v_status from public.markets where id = claim.target_id;
      if v_status is distinct from 'published'::public.listing_status then
        raise exception 'That listing is not published' using errcode = 'P0001';
      end if;
      update public.markets
      set claimed_by = claim.user_id
      where id = claim.target_id
        and status = 'published'::public.listing_status
        and (claimed_by is null or claimed_by = claim.user_id)
      returning id into assigned;
    elsif claim.target_type = 'vendor' then
      select claimed_by, status into previous_owner, v_status
      from public.vendors
      where id = claim.target_id
      for update;
      if v_status is distinct from 'published'::public.listing_status then
        raise exception 'That listing is not published' using errcode = 'P0001';
      end if;
      update public.vendors
      set claimed_by = claim.user_id
      where id = claim.target_id
        and status = 'published'::public.listing_status
        and (claimed_by is null or claimed_by = claim.user_id)
      returning id into assigned;
    else
      raise exception 'Unknown claim target';
    end if;
    if assigned is null then
      raise exception 'That listing is already claimed.';
    end if;

    if claim.target_type = 'vendor' then
      if previous_owner is null then
        update public.vendors
        set selling_approved = true
        where id = claim.target_id and claimed_by = claim.user_id;
        if not found then
          raise exception 'Could not turn on selling' using errcode = 'P0001';
        end if;
      end if;
      update public.profiles
      set role = 'vendor'
      where id = claim.user_id
        and role is distinct from 'admin';
    end if;

    if v_app_id is not null then
      update public.portal_applications
      set status = 'approved'::public.claim_status,
          assigned_target_id = claim.target_id
      where id = v_app_id
        and status = 'pending'::public.claim_status;
      if not found then
        raise exception 'Could not approve that request' using errcode = 'P0001';
      end if;
    end if;
  end if;

  update public.claim_requests
  set status = p_status::public.claim_status,
      admin_note = p_note
  where id = p_id;
end;
$fn$;

create or replace function public.assign_portal_application(p_id uuid, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  app public.portal_applications%rowtype;
  listing_claimed uuid;
  listing_status public.listing_status;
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
    select claimed_by, status into listing_claimed, listing_status
    from public.markets
    where id = p_target_id
    for update;
    if not found then
      raise exception 'That market is missing' using errcode = 'P0001';
    end if;
    if listing_status is distinct from 'published'::public.listing_status then
      raise exception 'That listing is not published' using errcode = 'P0001';
    end if;
    if listing_claimed is not null and listing_claimed is distinct from app.user_id then
      raise exception 'Someone else already runs this market' using errcode = 'P0001';
    end if;
    if listing_claimed is null then
      update public.markets
      set claimed_by = app.user_id
      where id = p_target_id
        and claimed_by is null
        and status = 'published'::public.listing_status;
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

revoke all on function public.decide_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_claim(uuid, text, text) to service_role;
revoke all on function public.assign_portal_application(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_portal_application(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
