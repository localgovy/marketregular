-- A new owner can sell. The ownership trigger clears selling_approved in the
-- statement that changes claimed_by, so the approval is the next statement.
-- Assigning the same owner again leaves an admin's off switch alone.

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
  end if;

  update public.claim_requests
  set status = p_status::public.claim_status,
      admin_note = p_note
  where id = p_id;
end;
$fn$;

revoke all on function public.decide_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_claim(uuid, text, text) to service_role;

-- Migrations have no JWT. The privilege trigger allows this only for service_role.
select set_config('request.jwt.claim.role', 'service_role', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

update public.vendors
set selling_approved = true
where claimed_by is not null
  and selling_approved = false;

notify pgrst, 'reload schema';
