-- Selling turns on only when a vendor gains an owner. Assigning the same
-- owner again leaves an admin's selling choice alone. The ownership trigger
-- clears selling_approved in the statement that sets claimed_by, so the
-- approval stays a following statement.

create or replace function public.assign_portal_application(p_id uuid, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  app public.portal_applications%rowtype;
  listing_claimed uuid;
  profile_role public.user_role;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into app
  from public.portal_applications
  where id = p_id
  for update;
  if not found then
    raise exception 'That request is missing' using errcode = 'P0001';
  end if;
  if app.status <> 'pending' then
    raise exception 'That request is already decided' using errcode = 'P0001';
  end if;

  if app.kind = 'vendor' then
    select claimed_by into listing_claimed
    from public.vendors
    where id = p_target_id
    for update;
    if not found then
      raise exception 'That stall is missing' using errcode = 'P0001';
    end if;
    if listing_claimed is not null and listing_claimed is distinct from app.user_id then
      raise exception 'Someone else already runs this stall' using errcode = 'P0001';
    end if;
    if listing_claimed is null then
      update public.vendors
      set claimed_by = app.user_id
      where id = p_target_id
        and claimed_by is null;
      if not found then
        raise exception 'Someone else already runs this stall' using errcode = 'P0001';
      end if;
      update public.vendors
      set selling_approved = true
      where id = p_target_id;
    end if;
    select role into profile_role from public.profiles where id = app.user_id;
    if profile_role is distinct from 'admin' then
      update public.profiles set role = 'vendor' where id = app.user_id;
    end if;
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
      where id = p_target_id
        and claimed_by is null;
      if not found then
        raise exception 'Someone else already runs this market' using errcode = 'P0001';
      end if;
    end if;
  else
    raise exception 'That request is missing' using errcode = 'P0001';
  end if;

  update public.portal_applications
  set status = 'approved',
      assigned_target_id = p_target_id
  where id = p_id;
end;
$fn$;

revoke all on function public.assign_portal_application(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_portal_application(uuid, uuid) to service_role;

create or replace function public.decide_claim(p_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  claim public.claim_requests%rowtype;
  assigned uuid;
  previous_owner uuid;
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

  if p_status = 'approved' then
    assigned := null;
    previous_owner := null;
    if claim.target_type = 'market' then
      update public.markets
        set claimed_by = claim.user_id
        where id = claim.target_id
          and (claimed_by is null or claimed_by = claim.user_id)
        returning id into assigned;
    elsif claim.target_type = 'vendor' then
      select claimed_by into previous_owner
      from public.vendors
      where id = claim.target_id
      for update;
      update public.vendors
        set claimed_by = claim.user_id
        where id = claim.target_id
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
          where id = claim.target_id;
      end if;
      update public.profiles
        set role = 'vendor'
        where id = claim.user_id
          and role is distinct from 'admin';
    end if;
  end if;

  update public.claim_requests
    set status = p_status::public.claim_status,
        admin_note = p_note
    where id = p_id;
end;
$fn$;

revoke all on function public.decide_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_claim(uuid, text, text) to service_role;
