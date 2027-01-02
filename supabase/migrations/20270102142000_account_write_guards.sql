-- An owed one-time password cannot write shopper rows, file a portal request,
-- or stamp onboarding. Stamp also needs three distinct published markets.

grant execute on function public.password_change_pending() to authenticated;

create or replace function public.guard_password_change_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if auth.role() is distinct from 'service_role' and public.password_change_pending() then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

revoke all on function public.guard_password_change_pending() from public, anon, authenticated;

drop trigger if exists guard_saves_password_lock on public.saves;
create trigger guard_saves_password_lock
  before insert or delete on public.saves
  for each row
  execute function public.guard_password_change_pending();

drop trigger if exists guard_posts_password_lock on public.posts;
create trigger guard_posts_password_lock
  before insert or delete on public.posts
  for each row
  execute function public.guard_password_change_pending();

drop trigger if exists guard_profiles_password_lock on public.profiles;
create trigger guard_profiles_password_lock
  before update on public.profiles
  for each row
  execute function public.guard_password_change_pending();

create or replace function public.guard_save_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' and public.password_change_pending() then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;
  if (
    select count(*) from public.saves where user_id = new.user_id
  ) >= 200 then
    raise exception 'Save list is full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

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
  if public.password_change_pending() then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;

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

create or replace function public.guard_portal_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
begin
  if auth.role() = 'service_role' then
    return new;
  end if;
  if auth.uid() is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if public.password_change_pending() then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;

  new.user_id := auth.uid();
  new.status := 'pending';
  new.assigned_target_id := null;
  if tg_op = 'UPDATE' then
    new.kind := old.kind;
    new.created_at := old.created_at;
  end if;

  if new.requested_target_id is not null then
    new.organization_name := null;
    if new.kind = 'market' then
      select claimed_by into v_owner
      from public.markets
      where id = new.requested_target_id and status = 'published';
      if not found then
        raise exception 'That listing is missing' using errcode = 'P0001';
      end if;
      if v_owner is not null and v_owner is distinct from auth.uid() then
        raise exception 'Someone else already runs this market' using errcode = 'P0001';
      end if;
    elsif new.kind = 'vendor' then
      select claimed_by into v_owner
      from public.vendors
      where id = new.requested_target_id and status = 'published';
      if not found then
        raise exception 'That listing is missing' using errcode = 'P0001';
      end if;
      if v_owner is not null and v_owner is distinct from auth.uid() then
        raise exception 'Someone else already runs this stall' using errcode = 'P0001';
      end if;
    else
      raise exception 'That listing is missing' using errcode = 'P0001';
    end if;
  else
    new.organization_name := nullif(btrim(coalesce(new.organization_name, '')), '');
    if new.organization_name is null then
      raise exception 'Add the organization name' using errcode = 'P0001';
    end if;
    if char_length(new.organization_name) > 120 then
      raise exception 'Keep the organization name shorter' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if (
      select count(*) from public.portal_applications
      where user_id = new.user_id
        and created_at >= now() - interval '1 hour'
    ) >= 3 then
      raise exception 'Wait a bit before sending another request.' using errcode = 'P0001';
    end if;
    if (
      select count(*) from public.portal_applications
      where user_id = new.user_id
        and created_at >= now() - interval '24 hours'
    ) >= 10 then
      raise exception 'Wait a bit before sending another request.' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$fn$;

create or replace function public.stamp_onboarded_at()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  stamped timestamptz;
  slugs text[];
begin
  if auth.uid() is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if public.password_change_pending() then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;
  select favorite_market_slugs into slugs
  from public.profiles
  where id = auth.uid();
  if slugs is null
     or cardinality(slugs) <> 3
     or (select count(distinct fav.slug) from unnest(slugs) as fav(slug)) <> 3
     or exists (
       select 1
       from unnest(slugs) as fav(slug)
       where not exists (
         select 1 from public.published_markets m where m.slug = fav.slug
       )
     )
  then
    return null;
  end if;
  perform set_config('app.profile_guard_bypass', 'on', true);
  update public.profiles
  set onboarded_at = coalesce(onboarded_at, now())
  where id = auth.uid()
    and username is not null
    and cardinality(favorite_market_slugs) = 3
  returning onboarded_at into stamped;
  return stamped;
end;
$$;

create or replace function public.stamp_onboarded_at(p_user_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  stamped timestamptz;
  slugs text[];
begin
  if auth.role() is distinct from 'service_role'
     and auth.uid() is distinct from p_user_id then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (
    select 1
    from auth.users
    where id = p_user_id
      and (raw_app_meta_data ->> 'must_set_password') = 'true'
  ) then
    raise exception 'Set a password first.' using errcode = '42501';
  end if;
  select favorite_market_slugs into slugs
  from public.profiles
  where id = p_user_id;
  if slugs is null
     or cardinality(slugs) <> 3
     or (select count(distinct fav.slug) from unnest(slugs) as fav(slug)) <> 3
     or exists (
       select 1
       from unnest(slugs) as fav(slug)
       where not exists (
         select 1 from public.published_markets m where m.slug = fav.slug
       )
     )
  then
    return null;
  end if;
  perform set_config('app.profile_guard_bypass', 'on', true);
  update public.profiles
  set onboarded_at = coalesce(onboarded_at, now())
  where id = p_user_id
    and username is not null
    and cardinality(favorite_market_slugs) = 3
  returning onboarded_at into stamped;
  return stamped;
end;
$$;

notify pgrst, 'reload schema';
