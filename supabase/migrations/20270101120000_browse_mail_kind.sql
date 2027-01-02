-- Suggest and app browse fire more often than directory paging.
-- A per-minute burst limit catches abuse without blocking typing.

alter table public.mail_sends drop constraint if exists mail_sends_kind_check;

alter table public.mail_sends add constraint mail_sends_kind_check
  check (kind = any (array[
    'claim'::text,
    'claim_ip'::text,
    'visit'::text,
    'catalog'::text,
    'signin'::text,
    'signin_ip'::text,
    'mail_site'::text,
    'reset'::text,
    'owner_save'::text,
    'invite'::text,
    'checkout'::text,
    'checkout_ip'::text,
    'offers'::text,
    'market_products'::text,
    'browse'::text
  ]));

create or replace function public.take_mail_slot(
  p_kind text,
  p_keys text[],
  p_hour_limit integer,
  p_day_limit integer
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  k text;
  hour_count integer;
  day_count integer;
  keys text[];
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind not in (
    'claim', 'claim_ip', 'visit', 'catalog', 'signin', 'signin_ip',
    'mail_site', 'reset', 'owner_save', 'invite',
    'checkout', 'checkout_ip', 'offers', 'market_products', 'browse'
  ) then
    return false;
  end if;
  if p_keys is null or cardinality(p_keys) = 0 then
    return false;
  end if;
  if p_hour_limit < 1 or p_day_limit < 1 then
    return false;
  end if;

  delete from public.mail_sends
  where created_at < now() - interval '48 hours';

  keys := p_keys;
  if p_kind = 'claim_ip' and not ('claim-site' = any (keys)) then
    keys := keys || array['claim-site'];
  end if;

  for k in
    select x from unnest(keys) as x order by 1
  loop
    perform pg_advisory_xact_lock(881122, hashtext(p_kind || ':' || k));
    select count(*) into hour_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '1 hour';
    if hour_count >= p_hour_limit then
      return false;
    end if;
    select count(*) into day_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '24 hours';
    if day_count >= p_day_limit then
      return false;
    end if;
  end loop;

  insert into public.mail_sends (kind, key_hash)
  select p_kind, unnest(keys);
  return true;
end;
$fn$;

create or replace function public.take_burst_slot(
  p_kind text,
  p_keys text[],
  p_minute_limit integer,
  p_hour_limit integer,
  p_day_limit integer
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  k text;
  minute_count integer;
  hour_count integer;
  day_count integer;
  keys text[];
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind is distinct from 'browse' then
    return false;
  end if;
  if p_keys is null or cardinality(p_keys) = 0 then
    return false;
  end if;
  if p_minute_limit < 1 or p_hour_limit < 1 or p_day_limit < 1 then
    return false;
  end if;

  delete from public.mail_sends
  where created_at < now() - interval '48 hours';

  keys := p_keys;

  for k in
    select x from unnest(keys) as x order by 1
  loop
    perform pg_advisory_xact_lock(881122, hashtext(p_kind || ':' || k));
    select count(*) into minute_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '1 minute';
    if minute_count >= p_minute_limit then
      return false;
    end if;
    select count(*) into hour_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '1 hour';
    if hour_count >= p_hour_limit then
      return false;
    end if;
    select count(*) into day_count
    from public.mail_sends
    where kind = p_kind
      and key_hash = k
      and created_at >= now() - interval '24 hours';
    if day_count >= p_day_limit then
      return false;
    end if;
  end loop;

  insert into public.mail_sends (kind, key_hash)
  select p_kind, unnest(keys);
  return true;
end;
$fn$;

revoke all on function public.take_burst_slot(text, text[], integer, integer, integer) from public, anon, authenticated;
grant execute on function public.take_burst_slot(text, text[], integer, integer, integer) to service_role;

notify pgrst, 'reload schema';
