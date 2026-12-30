-- Website cart: one purchase, one payment per vendor, market and pickup date.
-- Existing single-item orders stay on their current columns. These additions
-- are nullable or defaulted so a rollback of the app still reads old rows.

alter table public.purchases
  alter column buyer_id drop not null;

alter table public.purchases
  add column if not exists guest_email text,
  add column if not exists pickup_name text,
  add column if not exists attempt_id uuid,
  add column if not exists request_hash text,
  add column if not exists link_version integer not null default 1,
  add column if not exists source text not null default 'app';

alter table public.purchases
  drop constraint if exists purchases_buyer_or_guest;

alter table public.purchases
  add constraint purchases_buyer_or_guest
    check (
      buyer_id is not null
      or (guest_email is not null and char_length(btrim(guest_email)) between 3 and 254)
    );

alter table public.purchases
  drop constraint if exists purchases_source_check;

alter table public.purchases
  add constraint purchases_source_check
    check (source in ('app', 'web'));

create unique index if not exists purchases_attempt_key
  on public.purchases (attempt_id)
  where attempt_id is not null;

alter table public.vendor_charges
  add column if not exists market_id uuid references public.markets (id) on delete restrict,
  add column if not exists pickup_on date,
  add column if not exists pickup_starts_at timestamptz,
  add column if not exists pickup_ends_at timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists declined_at timestamptz,
  add column if not exists disputed_at timestamptz,
  add column if not exists checkout_expires_at timestamptz,
  add column if not exists payment_application_fee_cents integer,
  add column if not exists fee_pending boolean not null default false,
  add column if not exists pickup_code text,
  add column if not exists fulfillment text,
  add column if not exists fulfillment_note text,
  add column if not exists refund_cause text,
  add column if not exists pickup_group_id uuid,
  add column if not exists order_by timestamptz,
  add column if not exists payment_attempt integer not null default 0,
  add column if not exists ready_at timestamptz,
  add column if not exists picked_up_at timestamptz,
  add column if not exists confirm_after timestamptz,
  add column if not exists confirm_reminded_at timestamptz,
  add column if not exists pickup_reminded_at timestamptz,
  add column if not exists service_fee_refunded_cents integer not null default 0,
  add column if not exists refund_version integer not null default 0,
  add column if not exists refund_attempt_id uuid,
  add column if not exists refund_requested_at timestamptz,
  add column if not exists refund_scope text,
  add column if not exists refund_order_id uuid,
  add column if not exists refund_fee_attempt jsonb;

alter table public.vendor_charges
  drop constraint if exists vendor_charges_status_check;

alter table public.vendor_charges
  add constraint vendor_charges_status_check
    check (status in (
      'pending', 'paid', 'expired', 'reserved', 'refunded', 'partially_refunded', 'cancelled', 'refund_pending'
    ));

alter table public.vendor_charges
  drop constraint if exists vendor_charges_fulfillment_check;

alter table public.vendor_charges
  add constraint vendor_charges_fulfillment_check
    check (fulfillment is null or fulfillment in ('pickup', 'preorder'));

alter table public.vendor_charges
  drop constraint if exists vendor_charges_refund_cause_check;

alter table public.vendor_charges
  add constraint vendor_charges_refund_cause_check
    check (refund_cause is null or refund_cause in ('shopper', 'vendor'));

alter table public.vendor_charges
  drop constraint if exists vendor_charges_service_fee_refunded_cents_check;

alter table public.vendor_charges
  add constraint vendor_charges_service_fee_refunded_cents_check
    check (service_fee_refunded_cents between 0 and service_fee_cents);

alter table public.vendor_charges
  drop constraint if exists vendor_charges_refund_scope_check;

alter table public.vendor_charges
  add constraint vendor_charges_refund_scope_check
    check (refund_scope is null or refund_scope in ('order', 'item'));

drop index if exists public.vendor_charges_pickup_code_key;

create index if not exists vendor_charges_pickup_code_idx
  on public.vendor_charges (vendor_id, pickup_on, pickup_code)
  where pickup_code is not null;

create index if not exists vendor_charges_pending_idx
  on public.vendor_charges (id)
  where status = 'pending';

create index if not exists vendor_charges_refund_pending_idx
  on public.vendor_charges (id)
  where status = 'refund_pending';

create index if not exists vendor_charges_fee_pending_idx
  on public.vendor_charges (id)
  where fee_pending;

create index if not exists vendor_charges_unconfirmed_idx
  on public.vendor_charges (pickup_ends_at, id)
  where confirmed_at is null
    and declined_at is null
    and status in ('paid', 'partially_refunded', 'reserved');

alter table public.orders
  add column if not exists pickup_code text;

alter table public.orders
  drop column if exists pickup_reminded_at;

create index if not exists orders_pickup_code_idx
  on public.orders (pickup_code)
  where pickup_code is not null;

-- One purchase and every vendor payment, in one transaction.
create or replace function public.create_web_purchase(
  p_purchase jsonb,
  p_groups jsonb
) returns table (out_purchase_id uuid, out_created boolean)
language plpgsql
set search_path = ''
as $$
declare
  attempt uuid;
  existing public.purchases%rowtype;
  purchase_id uuid;
  grp jsonb;
  line jsonb;
  vendor public.vendors%rowtype;
  charge_id uuid;
  line_count integer;
begin
  attempt := (p_purchase->>'attempt_id')::uuid;
  if attempt is null then
    raise exception 'attempt_conflict';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text, 0));

  select * into existing from public.purchases where attempt_id = attempt;
  if found then
    if existing.request_hash is not distinct from (p_purchase->>'request_hash')
      and existing.buyer_id is not distinct from nullif(p_purchase->>'buyer_id', '')::uuid then
      out_purchase_id := existing.id;
      out_created := false;
      return next;
      return;
    end if;
    raise exception 'attempt_conflict';
  end if;

  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) < 1 then
    raise exception 'empty_group';
  end if;

  insert into public.purchases (
    buyer_id, guest_email, pickup_name, attempt_id, request_hash, source
  ) values (
    nullif(p_purchase->>'buyer_id', '')::uuid,
    nullif(btrim(p_purchase->>'guest_email'), ''),
    nullif(btrim(p_purchase->>'pickup_name'), ''),
    attempt,
    p_purchase->>'request_hash',
    'web'
  ) returning id into purchase_id;

  for grp in select value from jsonb_array_elements(p_groups)
  loop
    if grp->'lines' is null or jsonb_typeof(grp->'lines') <> 'array' or jsonb_array_length(grp->'lines') < 1 then
      raise exception 'empty_group';
    end if;

    select * into vendor
    from public.vendors
    where id = (grp->>'vendor_id')::uuid
    for share;
    if not found or vendor.claimed_by is distinct from (grp->>'seller_user_id')::uuid then
      raise exception 'seller_changed';
    end if;

    insert into public.vendor_charges (
      purchase_id, vendor_id, status, subtotal_cents, service_fee_cents,
      commission_cents, commission_bps, flat_fee_cents, stripe_account_id,
      market_id, pickup_on, pickup_starts_at, pickup_ends_at, order_by,
      pickup_code, pickup_group_id, fulfillment, fulfillment_note
    ) values (
      purchase_id,
      vendor.id,
      coalesce(grp->>'status', 'pending'),
      coalesce((grp->>'subtotal_cents')::integer, 0),
      coalesce((grp->>'service_fee_cents')::integer, 0),
      coalesce((grp->>'commission_cents')::integer, 0),
      coalesce((grp->>'commission_bps')::integer, 400),
      coalesce((grp->>'flat_fee_cents')::integer, 0),
      nullif(grp->>'stripe_account_id', ''),
      nullif(grp->>'market_id', '')::uuid,
      nullif(grp->>'pickup_on', '')::date,
      nullif(grp->>'pickup_starts_at', '')::timestamptz,
      nullif(grp->>'pickup_ends_at', '')::timestamptz,
      nullif(grp->>'order_by', '')::timestamptz,
      nullif(grp->>'pickup_code', ''),
      nullif(grp->>'pickup_group_id', '')::uuid,
      grp->>'fulfillment',
      nullif(grp->>'fulfillment_note', '')
    ) returning id into charge_id;

    line_count := 0;
    for line in select value from jsonb_array_elements(grp->'lines')
    loop
      insert into public.orders (
        buyer_id, vendor_id, seller_user_id, menu_item_id, item_name,
        unit_price_cents, quantity, charge_cents, fulfillment, fulfillment_note,
        pickup_name, market_name, market_id, terms_snapshot, buyer_email,
        status, paid_at, service_fee_cents, commission_cents, commission_bps,
        flat_fee_cents, purchase_id, vendor_charge_id, stripe_account_id,
        pickup_starts_at, pickup_ends_at, pickup_code
      ) values (
        nullif(p_purchase->>'buyer_id', '')::uuid,
        vendor.id,
        (grp->>'seller_user_id')::uuid,
        nullif(line->>'menu_item_id', '')::uuid,
        line->>'item_name',
        (line->>'unit_price_cents')::integer,
        (line->>'quantity')::integer,
        (line->>'charge_cents')::integer,
        grp->>'fulfillment',
        nullif(grp->>'fulfillment_note', ''),
        nullif(btrim(p_purchase->>'pickup_name'), ''),
        grp->>'market_name',
        nullif(grp->>'market_id', '')::uuid,
        nullif(line->>'terms_snapshot', ''),
        nullif(btrim(p_purchase->>'guest_email'), ''),
        coalesce(grp->>'status', 'pending'),
        case when coalesce(grp->>'status', 'pending') = 'reserved' then now() else null end,
        0, 0,
        coalesce((grp->>'commission_bps')::integer, 400),
        0,
        purchase_id,
        charge_id,
        nullif(grp->>'stripe_account_id', ''),
        nullif(grp->>'pickup_starts_at', '')::timestamptz,
        nullif(grp->>'pickup_ends_at', '')::timestamptz,
        nullif(grp->>'pickup_code', '')
      );
      line_count := line_count + 1;
    end loop;
    if line_count < 1 then
      raise exception 'empty_group';
    end if;
  end loop;

  out_purchase_id := purchase_id;
  out_created := true;
  return next;
end;
$$;

revoke all on function public.create_web_purchase(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_web_purchase(jsonb, jsonb) to service_role;

create or replace function public.begin_cart_payment(
  p_charge_id uuid,
  p_expires_at timestamptz
) returns table (attempt integer, expires_at timestamptz, session_id text)
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.status not in ('pending', 'expired') then
    raise exception 'not_payable';
  end if;

  if charge.stripe_checkout_session_id is not null then
    attempt := charge.payment_attempt;
    expires_at := charge.checkout_expires_at;
    session_id := charge.stripe_checkout_session_id;
    return next;
    return;
  end if;

  if charge.payment_attempt > 0
    and charge.checkout_expires_at is not null
    and charge.checkout_expires_at > now() + interval '30 minutes' then
    attempt := charge.payment_attempt;
    expires_at := charge.checkout_expires_at;
    session_id := null;
    return next;
    return;
  end if;

  update public.vendor_charges
    set payment_attempt = charge.payment_attempt + 1,
        checkout_expires_at = p_expires_at,
        status = 'pending'
    where id = p_charge_id;

  update public.orders
    set status = 'pending'
    where vendor_charge_id = p_charge_id
      and status = 'expired';

  attempt := charge.payment_attempt + 1;
  expires_at := p_expires_at;
  session_id := null;
  return next;
end;
$$;

revoke all on function public.begin_cart_payment(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.begin_cart_payment(uuid, timestamptz) to service_role;

create or replace function public.release_cart_session(
  p_charge_id uuid,
  p_session_id text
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
  if charge.stripe_checkout_session_id is distinct from p_session_id then
    return false;
  end if;
  if charge.status not in ('pending', 'expired') or charge.paid_at is not null then
    return false;
  end if;
  update public.vendor_charges
    set stripe_checkout_session_id = null,
        checkout_expires_at = null
    where id = p_charge_id;
  return true;
end;
$$;

revoke all on function public.release_cart_session(uuid, text) from public, anon, authenticated;
grant execute on function public.release_cart_session(uuid, text) to service_role;

create or replace function public.record_cart_charge_paid(
  p_charge_id uuid,
  p_session_id text,
  p_payment_intent_id text,
  p_paid_at timestamptz,
  p_application_fee_cents integer,
  p_buyer_email text
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found then
    raise exception 'vendor checkout was not recorded';
  end if;
  if charge.stripe_checkout_session_id is distinct from p_session_id then
    raise exception 'vendor checkout session mismatch';
  end if;
  if charge.status in ('paid', 'partially_refunded', 'refunded', 'refund_pending') then
    if charge.fee_pending and charge.payment_application_fee_cents is null and p_application_fee_cents is not null then
      update public.vendor_charges
        set payment_application_fee_cents = p_application_fee_cents
        where id = p_charge_id and fee_pending and payment_application_fee_cents is null;
    end if;
    return false;
  end if;
  if charge.status not in ('pending', 'expired', 'cancelled') then
    raise exception 'vendor checkout was not recorded';
  end if;

  update public.vendor_charges
    set status = 'paid',
        paid_at = coalesce(charge.paid_at, p_paid_at),
        stripe_payment_intent_id = coalesce(p_payment_intent_id, charge.stripe_payment_intent_id),
        payment_application_fee_cents = coalesce(p_application_fee_cents, charge.payment_application_fee_cents),
        fee_pending = true
    where id = p_charge_id;

  update public.orders
    set status = 'paid',
        paid_at = coalesce(paid_at, p_paid_at),
        buyer_email = coalesce(buyer_email, nullif(btrim(p_buyer_email), '')),
        pickup_code = coalesce(pickup_code, charge.pickup_code)
    where vendor_charge_id = p_charge_id
      and status in ('pending', 'expired', 'cancelled');

  return true;
end;
$$;

revoke all on function public.record_cart_charge_paid(uuid, text, text, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function public.record_cart_charge_paid(uuid, text, text, timestamptz, integer, text) to service_role;

create or replace function public.confirm_cart_charge(
  p_charge_id uuid,
  p_vendor_id uuid,
  p_user_id uuid,
  p_now timestamptz
) returns text
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
  owner uuid;
  foreign_line boolean;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.vendor_id is distinct from p_vendor_id then
    return 'not_yours';
  end if;
  select claimed_by into owner from public.vendors where id = p_vendor_id;
  select exists (
    select 1 from public.orders
    where vendor_charge_id = p_charge_id
      and seller_user_id is distinct from p_user_id
  ) into foreign_line;
  if owner is distinct from p_user_id or foreign_line then
    return 'not_yours';
  end if;
  if charge.confirmed_at is not null then
    return 'already';
  end if;
  if charge.declined_at is not null or charge.status not in ('paid', 'partially_refunded', 'reserved') then
    return 'not_open';
  end if;
  if charge.disputed_at is not null then
    return 'disputed';
  end if;
  if charge.pickup_ends_at is not null and charge.pickup_ends_at <= p_now then
    return 'closed';
  end if;
  if coalesce(charge.confirm_after, charge.paid_at, charge.created_at) + interval '24 hours' <= p_now then
    return 'expired';
  end if;

  update public.vendor_charges
    set confirmed_at = p_now
    where id = p_charge_id
      and confirmed_at is null
      and declined_at is null
      and disputed_at is null;

  update public.orders
    set confirmed_at = p_now
    where vendor_charge_id = p_charge_id
      and confirmed_at is null
      and declined_at is null
      and disputed_at is null
      and status in ('paid', 'partially_refunded', 'reserved');

  return 'confirmed';
end;
$$;

revoke all on function public.confirm_cart_charge(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_cart_charge(uuid, uuid, uuid, timestamptz) to service_role;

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
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found then
    return null;
  end if;
  if charge.status = 'refund_pending' and charge.refund_attempt_id is not null then
    return charge.refund_attempt_id;
  end if;
  if charge.disputed_at is not null or charge.picked_up_at is not null then
    return null;
  end if;
  if charge.status not in ('paid', 'partially_refunded') then
    return null;
  end if;
  if p_actor = 'shopper' and charge.confirmed_at is not null then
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

create or replace function public.apply_cart_refund(
  p_charge_id uuid,
  p_expected_version integer,
  p_lines jsonb,
  p_service_cents integer,
  p_charge_status text,
  p_release boolean
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
  item jsonb;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found then
    raise exception 'vendor refund was not recorded';
  end if;
  if charge.refund_version is distinct from p_expected_version then
    return false;
  end if;

  for item in select value from jsonb_array_elements(p_lines)
  loop
    update public.orders
      set refunded_cents = (item->>'refunded_cents')::integer,
          status = case
            when item->>'status' in ('paid', 'partially_refunded', 'refunded', 'refund_pending', 'cancelled')
              then item->>'status'
            else status
          end
      where id = (item->>'id')::uuid
        and vendor_charge_id = p_charge_id;
  end loop;

  update public.vendor_charges
    set service_fee_refunded_cents = greatest(0, least(service_fee_cents, coalesce(p_service_cents, 0))),
        service_fee_refunded = (service_fee_cents > 0 and coalesce(p_service_cents, 0) = service_fee_cents),
        status = case
          when p_charge_status in ('paid', 'partially_refunded', 'refunded', 'cancelled', 'expired', 'refund_pending')
            then p_charge_status
          else status
        end,
        refund_version = refund_version + 1,
        fee_pending = true,
        refund_attempt_id = case when p_release then null else refund_attempt_id end,
        refund_requested_at = case when p_release then null else refund_requested_at end,
        refund_scope = case when p_release then null else refund_scope end,
        refund_order_id = case when p_release then null else refund_order_id end
    where id = p_charge_id;

  return true;
end;
$$;

revoke all on function public.apply_cart_refund(uuid, integer, jsonb, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_cart_refund(uuid, integer, jsonb, integer, text, boolean) to service_role;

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

create or replace function public.set_cart_handover(
  p_charge_id uuid,
  p_vendor_id uuid,
  p_user_id uuid,
  p_step text,
  p_now timestamptz
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  charge public.vendor_charges%rowtype;
  owner uuid;
  foreign_line boolean;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.vendor_id is distinct from p_vendor_id then
    return false;
  end if;
  select claimed_by into owner from public.vendors where id = p_vendor_id;
  select exists (
    select 1 from public.orders
    where vendor_charge_id = p_charge_id
      and seller_user_id is distinct from p_user_id
  ) into foreign_line;
  if owner is distinct from p_user_id or foreign_line then
    return false;
  end if;
  if charge.confirmed_at is null or charge.disputed_at is not null then
    return false;
  end if;
  if charge.status not in ('paid', 'partially_refunded', 'reserved') then
    return false;
  end if;
  if p_step = 'ready' then
    if charge.picked_up_at is not null then
      return false;
    end if;
    if charge.pickup_ends_at is not null and charge.pickup_ends_at <= p_now then
      return false;
    end if;
    update public.vendor_charges set ready_at = coalesce(ready_at, p_now) where id = p_charge_id;
    update public.orders set ready_at = coalesce(ready_at, p_now) where vendor_charge_id = p_charge_id;
    return true;
  end if;
  if p_step = 'picked_up' then
    if charge.ready_at is null and charge.picked_up_at is null then
      return false;
    end if;
    update public.vendor_charges set picked_up_at = coalesce(picked_up_at, p_now) where id = p_charge_id;
    update public.orders set picked_up_at = coalesce(picked_up_at, p_now) where vendor_charge_id = p_charge_id;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.set_cart_handover(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_cart_handover(uuid, uuid, uuid, text, timestamptz) to service_role;

notify pgrst, 'reload schema';
