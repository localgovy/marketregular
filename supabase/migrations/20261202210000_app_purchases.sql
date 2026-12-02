-- A shopper bag pays each stall on that stall's connected account.
-- Website orders stay one row, one Checkout session, and do not use these columns.

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index purchases_buyer_created_idx on public.purchases (buyer_id, created_at desc);

create table public.vendor_charges (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id) on delete restrict,
  vendor_id uuid not null references public.vendors (id) on delete restrict,
  status text not null default 'pending',
  subtotal_cents integer not null,
  service_fee_cents integer not null default 0,
  commission_cents integer not null default 0,
  commission_bps integer not null default 400,
  flat_fee_cents integer not null default 0,
  service_fee_refunded boolean not null default false,
  stripe_account_id text,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint vendor_charges_status_check
    check (status in (
      'pending', 'paid', 'expired', 'reserved', 'refunded', 'partially_refunded', 'cancelled'
    )),
  constraint vendor_charges_subtotal_check
    check (subtotal_cents >= 0 and subtotal_cents <= 100000000),
  constraint vendor_charges_service_fee_check
    check (service_fee_cents >= 0 and service_fee_cents <= 1000000),
  constraint vendor_charges_commission_check
    check (commission_cents >= 0 and commission_cents <= 1000000),
  constraint vendor_charges_bps_check
    check (commission_bps >= 0 and commission_bps <= 10000),
  constraint vendor_charges_flat_check
    check (flat_fee_cents >= 0 and flat_fee_cents <= 10000)
);

create unique index vendor_charges_session_key
  on public.vendor_charges (stripe_checkout_session_id)
  where stripe_checkout_session_id is not null;

create unique index vendor_charges_intent_key
  on public.vendor_charges (stripe_payment_intent_id)
  where stripe_payment_intent_id is not null;

create index vendor_charges_purchase_idx on public.vendor_charges (purchase_id);
create index vendor_charges_vendor_idx on public.vendor_charges (vendor_id, created_at desc);

alter table public.orders
  add column if not exists purchase_id uuid references public.purchases (id) on delete restrict,
  add column if not exists vendor_charge_id uuid references public.vendor_charges (id) on delete restrict;

create index orders_purchase_idx on public.orders (purchase_id);
create index orders_vendor_charge_idx on public.orders (vendor_charge_id);

alter table public.platform_fees
  alter column order_id drop not null;

alter table public.platform_fees
  add column if not exists vendor_charge_id uuid references public.vendor_charges (id) on delete restrict;

create unique index platform_fees_vendor_charge_key
  on public.platform_fees (vendor_charge_id)
  where vendor_charge_id is not null;

alter table public.platform_fees
  drop constraint if exists platform_fees_one_parent;

alter table public.platform_fees
  add constraint platform_fees_one_parent
    check (
      (order_id is not null and vendor_charge_id is null)
      or (order_id is null and vendor_charge_id is not null)
    );

alter table public.purchases enable row level security;
alter table public.vendor_charges enable row level security;

revoke all on table public.purchases from public, anon, authenticated;
revoke all on table public.vendor_charges from public, anon, authenticated;
grant select, insert, update, delete on table public.purchases to service_role;
grant select, insert, update, delete on table public.vendor_charges to service_role;
