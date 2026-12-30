-- Cart order fixes after the five live 20261230 migrations.
-- Those five files stay unchanged. This file only adds columns and replaces
-- functions with the same signatures.

alter table public.vendor_charges
  add column if not exists refund_actor text,
  add column if not exists refund_mailed_cents integer not null default 0,
  add column if not exists refund_failed_at timestamptz,
  add column if not exists dispute_lost_cents integer not null default 0;

alter table public.vendor_charges drop constraint if exists vendor_charges_refund_actor_check;
alter table public.vendor_charges add constraint vendor_charges_refund_actor_check
  check (refund_actor is null or refund_actor in ('shopper', 'vendor', 'platform', 'no_show'));

-- Close an unpaid charge and its lines together. Pass null when no session is linked.
create or replace function public.expire_cart_charge(p_charge_id uuid, p_session_id text)
returns boolean language plpgsql set search_path = '' as $$
declare charge public.vendor_charges%rowtype;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.status <> 'pending' or charge.paid_at is not null then return false; end if;
  if charge.stripe_checkout_session_id is distinct from p_session_id then return false; end if;
  update public.vendor_charges
    set status = 'expired', stripe_checkout_session_id = null, checkout_expires_at = null
    where id = p_charge_id;
  update public.orders set status = 'expired'
    where vendor_charge_id = p_charge_id and status = 'pending';
  return true;
end; $$;

revoke all on function public.expire_cart_charge(uuid, text) from public, anon, authenticated;
grant execute on function public.expire_cart_charge(uuid, text) to service_role;

-- Drop a dead attempt that was never linked, so the next Pay uses a new Stripe key.
create or replace function public.abandon_cart_payment(p_charge_id uuid, p_attempt integer)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.vendor_charges set checkout_expires_at = null
    where id = p_charge_id and payment_attempt = p_attempt
      and stripe_checkout_session_id is null and paid_at is null
      and status in ('pending', 'expired');
  return found;
end; $$;

revoke all on function public.abandon_cart_payment(uuid, integer) from public, anon, authenticated;
grant execute on function public.abandon_cart_payment(uuid, integer) to service_role;

create or replace function public.cancel_cart_reservation(
  p_charge_id uuid, p_actor text, p_cause text, p_now timestamptz
) returns boolean language plpgsql set search_path = '' as $$
declare charge public.vendor_charges%rowtype; declined timestamptz;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.status <> 'reserved' or charge.picked_up_at is not null then return false; end if;
  if p_actor in ('shopper', 'platform') and charge.confirmed_at is not null then return false; end if;
  declined := case when p_actor = 'vendor' and charge.confirmed_at is null then p_now else charge.declined_at end;
  update public.vendor_charges
    set status = 'cancelled', refund_actor = p_actor, refund_cause = p_cause, declined_at = declined
    where id = p_charge_id;
  update public.orders
    set status = 'cancelled', refund_cause = p_cause, declined_at = declined
    where vendor_charge_id = p_charge_id and status = 'reserved';
  return true;
end; $$;

revoke all on function public.cancel_cart_reservation(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.cancel_cart_reservation(uuid, text, text, timestamptz) to service_role;

-- True once for each higher refunded total, so one refund sends one email.
create or replace function public.claim_cart_refund_mail(p_charge_id uuid, p_cents integer)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.vendor_charges set refund_mailed_cents = p_cents
    where id = p_charge_id and p_cents > 0 and refund_mailed_cents < p_cents;
  return found;
end; $$;

revoke all on function public.claim_cart_refund_mail(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_cart_refund_mail(uuid, integer) to service_role;

create or replace function public.claim_cart_refund(
  p_charge_id uuid,
  p_scope text,
  p_order_id uuid,
  p_cause text,
  p_actor text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
  line public.orders%rowtype;
  remaining integer;
  open_lines integer;
  scope text := p_scope;
  attempt uuid;
begin
  if p_actor is null or p_actor not in ('shopper', 'vendor', 'platform', 'no_show') then
    return null;
  end if;
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found then
    return null;
  end if;
  if charge.status = 'refund_pending' and charge.refund_attempt_id is not null then
    if charge.refund_scope = p_scope and charge.refund_order_id is not distinct from p_order_id then
      return charge.refund_attempt_id;
    end if;
    return null;
  end if;
  if charge.disputed_at is not null or charge.picked_up_at is not null then
    return null;
  end if;
  if charge.status not in ('paid', 'partially_refunded') then
    return null;
  end if;
  if p_actor in ('shopper', 'platform') and charge.confirmed_at is not null then
    return null;
  end if;
  if p_actor = 'vendor' and scope = 'item' and charge.confirmed_at is null then
    return null;
  end if;
  if scope = 'item' then
    select * into line from public.orders where id = p_order_id and vendor_charge_id = p_charge_id;
    if not found or line.charge_cents <= line.refunded_cents then
      return null;
    end if;
    select count(*) into open_lines
    from public.orders
    where vendor_charge_id = p_charge_id
      and charge_cents > refunded_cents;
    if open_lines <= 1 then
      scope := 'order';
    end if;
  elsif scope is distinct from 'order' then
    return null;
  end if;

  attempt := gen_random_uuid();
  update public.vendor_charges
    set status = 'refund_pending',
        refund_attempt_id = attempt,
        refund_requested_at = now(),
        refund_scope = scope,
        refund_order_id = case when scope = 'item' then p_order_id else null end,
        refund_cause = p_cause,
        refund_actor = p_actor,
        declined_at = case
          when p_actor = 'vendor' and charge.confirmed_at is null then coalesce(declined_at, now())
          else declined_at
        end
    where id = p_charge_id;

  update public.orders
    set status = 'refund_pending',
        refund_cause = p_cause,
        declined_at = case
          when p_actor = 'vendor' and charge.confirmed_at is null then coalesce(declined_at, now())
          else declined_at
        end
    where vendor_charge_id = p_charge_id
      and status in ('paid', 'partially_refunded');

  return attempt;
end;
$$;

revoke all on function public.claim_cart_refund(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_cart_refund(uuid, text, uuid, text, text) to service_role;

create or replace function public.record_cart_fee(
  p_charge_id uuid,
  p_version integer,
  p_percent integer,
  p_flat integer,
  p_service integer,
  p_voided boolean,
  p_earned_on date
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found then
    return false;
  end if;
  if charge.refund_version is distinct from p_version then
    return false;
  end if;

  insert into public.platform_fees (
    vendor_id, order_id, vendor_charge_id, percent_cents, flat_cents,
    service_fee_cents, voided, collected_on_charge, earned_on
  ) values (
    charge.vendor_id, null, p_charge_id, p_percent, p_flat, p_service, p_voided, true, p_earned_on
  )
  on conflict (vendor_charge_id) where vendor_charge_id is not null
  do update set
    percent_cents = excluded.percent_cents,
    flat_cents = excluded.flat_cents,
    service_fee_cents = excluded.service_fee_cents,
    voided = excluded.voided,
    collected_on_charge = true;

  if charge.refund_version is not distinct from p_version then
    update public.vendor_charges
      set fee_pending = false
      where id = p_charge_id and refund_version = p_version;
  end if;
  return true;
end;
$$;

revoke all on function public.record_cart_fee(uuid, integer, integer, integer, integer, boolean, date) from public, anon, authenticated;
grant execute on function public.record_cart_fee(uuid, integer, integer, integer, integer, boolean, date) to service_role;

create or replace function public.market_query_matches(p_query text, p_name text, p_vendor text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  needle text := translate(lower(left(btrim(coalesce(p_query, '')), 80)), 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy');
  word text;
  hay text := translate(lower(coalesce(p_name, '') || ' ' || coalesce(p_vendor, '')), 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy');
begin
  if needle = '' then
    return true;
  end if;
  foreach word in array regexp_split_to_array(needle, '[^a-z0-9]+')
  loop
    if word = '' then
      continue;
    end if;
    if position(word in hay) = 0 then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function public.market_query_matches(text, text, text) from public, anon, authenticated;
grant execute on function public.market_query_matches(text, text, text) to service_role;

notify pgrst, 'reload schema';
