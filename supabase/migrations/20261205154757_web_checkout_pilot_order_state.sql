alter table public.orders
  add column web_checkout_attempt_id uuid,
  add column web_checkout_request_hash text,
  -- Keep the historical market ID even if the directory listing is deleted.
  add column market_id uuid,
  add column web_checkout_expires_at timestamptz,
  add column web_fee_pending boolean not null default false,
  add column web_payment_application_fee_cents integer
    check (web_payment_application_fee_cents >= 0);

-- Only website checkout and reservation writers set an attempt ID. Leave null
-- buyer/menu identifiers distinct so existing ON DELETE SET NULL remains safe.
create unique index orders_web_checkout_attempt_key
  on public.orders (buyer_id, vendor_id, menu_item_id, web_checkout_attempt_id)
  where web_checkout_attempt_id is not null;

create index orders_web_fee_pending_idx on public.orders (id) where web_fee_pending;

-- Keep the deployed RPC signature. The order lock protects both the fee
-- snapshot and its acknowledgement, including when a refund supersedes it.
create or replace function public.record_web_order_fee(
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

  -- New initial fee work must match the verified Stripe amount, including zero.
  -- Old orders have neither marker and still accept the original caller.
  -- Refund work records the net fee, not the initial payment amount.
  if p_work_id is null and (
    (current_order.web_fee_pending and current_order.web_payment_application_fee_cents is null)
    or (current_order.web_payment_application_fee_cents is not null
      and (p_percent_cents::bigint + p_flat_cents + p_service_fee_cents)
        is distinct from current_order.web_payment_application_fee_cents)
  ) then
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
  if not found then
    return false;
  end if;

  if p_work_id is not null or current_order.web_fee_pending then
    update public.orders
    set refund_fee_work_id = null, web_fee_pending = false
    where id = p_order_id;
    if not found then
      raise exception 'Could not acknowledge web order fee';
    end if;
  end if;
  return true;
end;
$$;

revoke all on function public.record_web_order_fee(uuid, uuid, integer, boolean, text, integer, integer, integer, boolean, date)
  from public, anon, authenticated;
grant execute on function public.record_web_order_fee(uuid, uuid, integer, boolean, text, integer, integer, integer, boolean, date)
  to service_role;
