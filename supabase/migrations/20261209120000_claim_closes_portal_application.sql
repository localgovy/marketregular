-- A legacy claim approval closes the matching portal request in the same
-- transaction. A failed close rolls the claim back.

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

revoke all on function public.decide_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_claim(uuid, text, text) to service_role;
