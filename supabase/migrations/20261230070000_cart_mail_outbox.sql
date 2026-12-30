-- Cart mail jobs and refund retry fields. The six earlier 20261230 migrations stay unchanged.

alter table public.vendor_charges
  add column if not exists refund_failed_id text,
  add column if not exists refund_retry_at timestamptz,
  add column if not exists refund_retry_actor text,
  add column if not exists refund_retry_cause text,
  add column if not exists refund_retry_count integer not null default 0;

alter table public.vendor_charges drop constraint if exists vendor_charges_refund_retry_actor_check;
alter table public.vendor_charges add constraint vendor_charges_refund_retry_actor_check
  check (refund_retry_actor is null or refund_retry_actor in ('shopper', 'vendor', 'platform', 'no_show'));

alter table public.vendor_charges drop constraint if exists vendor_charges_refund_retry_cause_check;
alter table public.vendor_charges add constraint vendor_charges_refund_retry_cause_check
  check (refund_retry_cause is null or refund_retry_cause in ('shopper', 'vendor'));

create table if not exists public.cart_mail_jobs (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references public.vendor_charges (id) on delete cascade,
  kind text not null,
  dedupe text not null,
  actor text,
  run_after timestamptz not null default now(),
  leased_until timestamptz,
  attempts integer not null default 0,
  delivered text[] not null default '{}',
  sent_at timestamptz,
  skipped_at timestamptz,
  failed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (charge_id, kind, dedupe)
);

alter table public.cart_mail_jobs drop constraint if exists cart_mail_jobs_kind_check;
alter table public.cart_mail_jobs add constraint cart_mail_jobs_kind_check
  check (kind in (
    'paid', 'reserved', 'confirmed', 'ready', 'declined', 'cancelled', 'expired',
    'refunded', 'reminder', 'pickup', 'refund_failed', 'refund_review'
  ));

create index if not exists cart_mail_jobs_due_idx
  on public.cart_mail_jobs (run_after, id)
  where sent_at is null and skipped_at is null and failed_at is null;

alter table public.cart_mail_jobs enable row level security;
revoke all on table public.cart_mail_jobs from public, anon, authenticated;
grant select, insert, update, delete on table public.cart_mail_jobs to service_role;

create or replace function public.queue_cart_mail_job(
  p_charge_id uuid,
  p_kind text,
  p_dedupe text,
  p_actor text
) returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.cart_mail_jobs (charge_id, kind, dedupe, actor)
  values (p_charge_id, p_kind, p_dedupe, p_actor)
  on conflict (charge_id, kind, dedupe) do nothing;
end;
$$;

revoke all on function public.queue_cart_mail_job(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.queue_cart_mail_job(uuid, text, text, text) to service_role;

create or replace function public.cart_charge_mail_queue()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'reserved' then
      perform public.queue_cart_mail_job(new.id, 'reserved', '1', null);
    end if;
    return new;
  end if;

  if old.status in ('pending', 'expired', 'cancelled') and new.status = 'paid' then
    perform public.queue_cart_mail_job(new.id, 'paid', '1', null);
  end if;

  if new.status = 'reserved' and old.status is distinct from 'reserved' then
    perform public.queue_cart_mail_job(new.id, 'reserved', '1', null);
  end if;

  if old.confirmed_at is null and new.confirmed_at is not null then
    perform public.queue_cart_mail_job(new.id, 'confirmed', '1', null);
  end if;
  if old.ready_at is null and new.ready_at is not null then
    perform public.queue_cart_mail_job(new.id, 'ready', '1', null);
  end if;
  if old.confirm_reminded_at is null and new.confirm_reminded_at is not null then
    perform public.queue_cart_mail_job(new.id, 'reminder', '1', null);
  end if;
  if old.pickup_reminded_at is null and new.pickup_reminded_at is not null then
    perform public.queue_cart_mail_job(new.id, 'pickup', '1', null);
  end if;

  if old.status = 'reserved' and new.status = 'cancelled' then
    perform public.queue_cart_mail_job(
      new.id,
      case
        when new.refund_actor = 'vendor' then 'declined'
        when new.refund_actor = 'platform' then 'expired'
        else 'cancelled'
      end,
      '1',
      new.refund_actor
    );
  end if;

  if new.refund_version > old.refund_version
    and new.status in ('refunded', 'partially_refunded')
    and coalesce(new.dispute_lost_cents, 0) = 0 then
    perform public.queue_cart_mail_job(new.id, 'refunded', new.refund_version::text, new.refund_actor);
  end if;

  return new;
end;
$$;

drop trigger if exists cart_charge_mail_queue on public.vendor_charges;
create trigger cart_charge_mail_queue
  after insert or update on public.vendor_charges
  for each row
  execute function public.cart_charge_mail_queue();

create or replace function public.cart_charge_refund_clear()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'refunded' and old.status is distinct from 'refunded' then
    new.refund_failed_at := null;
    new.refund_failed_id := null;
    new.refund_retry_at := null;
    new.refund_retry_actor := null;
    new.refund_retry_cause := null;
    new.refund_retry_count := 0;
  end if;
  return new;
end;
$$;

drop trigger if exists cart_charge_refund_clear on public.vendor_charges;
create trigger cart_charge_refund_clear
  before update on public.vendor_charges
  for each row
  execute function public.cart_charge_refund_clear();

create or replace function public.claim_cart_mail(
  p_charge_id uuid,
  p_vendor_id uuid,
  p_limit integer,
  p_now timestamptz
) returns setof public.cart_mail_jobs
language plpgsql
set search_path = ''
as $$
begin
  return query
  with picked as (
    select job.id
    from public.cart_mail_jobs job
    join public.vendor_charges charge on charge.id = job.charge_id
    where job.sent_at is null
      and job.skipped_at is null
      and job.failed_at is null
      and job.run_after <= p_now
      and (job.leased_until is null or job.leased_until <= p_now)
      and (p_charge_id is null or job.charge_id = p_charge_id)
      and (p_vendor_id is null or charge.vendor_id = p_vendor_id)
    order by job.run_after, job.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update of job skip locked
  )
  update public.cart_mail_jobs job
    set leased_until = p_now + interval '5 minutes',
        attempts = job.attempts + 1
    from picked
    where job.id = picked.id
  returning job.*;
end;
$$;

revoke all on function public.claim_cart_mail(uuid, uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_cart_mail(uuid, uuid, integer, timestamptz) to service_role;

create or replace function public.record_cart_mail_delivery(p_job_id uuid, p_recipient_hash text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if p_recipient_hash is null or btrim(p_recipient_hash) = '' then
    return false;
  end if;
  update public.cart_mail_jobs
    set delivered = case
      when p_recipient_hash = any (delivered) then delivered
      else array_append(delivered, p_recipient_hash)
    end
    where id = p_job_id;
  return found;
end;
$$;

revoke all on function public.record_cart_mail_delivery(uuid, text) from public, anon, authenticated;
grant execute on function public.record_cart_mail_delivery(uuid, text) to service_role;

create or replace function public.finish_cart_mail(
  p_job_id uuid,
  p_result text,
  p_error text,
  p_now timestamptz
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  job public.cart_mail_jobs%rowtype;
  wait interval;
begin
  select * into job from public.cart_mail_jobs where id = p_job_id for update;
  if not found then
    return false;
  end if;
  if p_result = 'sent' then
    update public.cart_mail_jobs
      set sent_at = p_now, leased_until = null, last_error = null
      where id = p_job_id;
    return true;
  end if;
  if p_result = 'skipped' then
    update public.cart_mail_jobs
      set skipped_at = p_now, leased_until = null, last_error = p_error
      where id = p_job_id;
    return true;
  end if;
  if p_result = 'defer' then
    update public.cart_mail_jobs
      set leased_until = null, run_after = p_now + interval '10 minutes', last_error = p_error
      where id = p_job_id;
    return true;
  end if;
  if p_result = 'retry' then
    if job.created_at <= p_now - interval '3 days' then
      update public.cart_mail_jobs
        set failed_at = p_now, leased_until = null, last_error = p_error
        where id = p_job_id;
      return true;
    end if;
    wait := least(interval '6 hours', interval '10 minutes' * greatest(job.attempts, 1));
    update public.cart_mail_jobs
      set leased_until = null, run_after = p_now + wait, last_error = p_error
      where id = p_job_id;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.finish_cart_mail(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finish_cart_mail(uuid, text, text, timestamptz) to service_role;

create or replace function public.record_cart_refund_failure(
  p_charge_id uuid,
  p_refund_id text,
  p_retry boolean,
  p_actor text,
  p_cause text,
  p_now timestamptz
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  inserted uuid;
begin
  if p_refund_id is null or btrim(p_refund_id) = '' then
    return false;
  end if;
  insert into public.cart_mail_jobs (charge_id, kind, dedupe, actor)
  values (p_charge_id, 'refund_failed', p_refund_id, p_actor)
  on conflict (charge_id, kind, dedupe) do nothing
  returning id into inserted;
  if inserted is null then
    return false;
  end if;
  update public.vendor_charges
    set refund_failed_at = p_now,
        refund_failed_id = p_refund_id,
        refund_retry_at = case when p_retry then p_now + interval '24 hours' else refund_retry_at end,
        refund_retry_actor = case when p_retry then p_actor else refund_retry_actor end,
        refund_retry_cause = case when p_retry then p_cause else refund_retry_cause end,
        refund_retry_count = case when p_retry then refund_retry_count + 1 else refund_retry_count end
    where id = p_charge_id;
  return true;
end;
$$;

revoke all on function public.record_cart_refund_failure(uuid, text, boolean, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_cart_refund_failure(uuid, text, boolean, text, text, timestamptz) to service_role;

create or replace function public.expire_cart_charge(p_charge_id uuid, p_session_id text)
returns boolean language plpgsql set search_path = '' as $$
declare charge public.vendor_charges%rowtype;
begin
  select * into charge from public.vendor_charges where id = p_charge_id for update;
  if not found or charge.status <> 'pending' or charge.paid_at is not null then return false; end if;
  if charge.stripe_checkout_session_id is distinct from p_session_id then return false; end if;
  if p_session_id is null and charge.checkout_expires_at is not null and charge.checkout_expires_at > now() then
    return false;
  end if;
  update public.vendor_charges
    set status = 'expired', stripe_checkout_session_id = null, checkout_expires_at = null
    where id = p_charge_id;
  update public.orders set status = 'expired'
    where vendor_charge_id = p_charge_id and status = 'pending';
  return true;
end; $$;

revoke all on function public.expire_cart_charge(uuid, text) from public, anon, authenticated;
grant execute on function public.expire_cart_charge(uuid, text) to service_role;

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
  if charge.refund_retry_at is not null then
    return 'not_open';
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

notify pgrst, 'reload schema';
