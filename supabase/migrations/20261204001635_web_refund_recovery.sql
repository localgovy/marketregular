alter table public.orders
  add column refund_attempt_id uuid,
  add column refund_fee_work_id uuid,
  add column refund_fee_attempt jsonb;

create index orders_refund_fee_work_idx on public.orders (id)
  where refund_fee_work_id is not null;

alter table public.vendor_stripe_accounts
  add column capabilities_checked_at timestamptz;

create index vendor_stripe_accounts_inactive_refresh_idx
  on public.vendor_stripe_accounts (capabilities_checked_at nulls first, vendor_id)
  where not card_payments_active;

-- A newer refund can supersede work while Stripe is being checked. Guard the
-- ledger write and the work acknowledgement with the same order row lock.
create function public.record_web_order_fee(
  p_order_id uuid, p_work_id uuid, p_refunded_cents integer, p_service_fee_refunded boolean,
  p_refund_cause text, p_percent_cents integer, p_flat_cents integer,
  p_service_fee_cents integer, p_voided boolean, p_earned_on date
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  current_order public.orders%rowtype;
begin
  select * into current_order from public.orders where id = p_order_id for update;
  if not found or current_order.paid_at is null or current_order.vendor_charge_id is not null
    or current_order.refund_fee_work_id is distinct from p_work_id
    or current_order.refunded_cents is distinct from p_refunded_cents
    or current_order.service_fee_refunded is distinct from p_service_fee_refunded
    or current_order.refund_cause::text is distinct from p_refund_cause
    or current_order.refund_fee_attempt is not null then
    return false;
  end if;

  insert into public.platform_fees
    (vendor_id, order_id, percent_cents, flat_cents, service_fee_cents, voided, collected_on_charge, earned_on)
  values
    (current_order.vendor_id, p_order_id, p_percent_cents, p_flat_cents, p_service_fee_cents, p_voided, true, p_earned_on)
  on conflict (order_id) do update set
    percent_cents = excluded.percent_cents,
    flat_cents = excluded.flat_cents,
    service_fee_cents = excluded.service_fee_cents,
    voided = excluded.voided,
    collected_on_charge = true;

  if p_work_id is not null then
    update public.orders set refund_fee_work_id = null where id = p_order_id;
  end if;
  return true;
end;
$$;

revoke all on function public.record_web_order_fee(uuid, uuid, integer, boolean, text, integer, integer, integer, boolean, date)
  from public, anon, authenticated;
grant execute on function public.record_web_order_fee(uuid, uuid, integer, boolean, text, integer, integer, integer, boolean, date)
  to service_role;
