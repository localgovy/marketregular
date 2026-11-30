-- Pickup orders: 4% plus $0.25, confirm within 24 hours, and a recorded close.

alter table public.orders
  add column if not exists confirmed_at timestamptz,
  add column if not exists declined_at timestamptz,
  add column if not exists picked_up_at timestamptz,
  add column if not exists pickup_ends_at timestamptz,
  add column if not exists refund_cause text;

alter table public.orders
  drop constraint if exists orders_refund_cause_check;

alter table public.orders
  add constraint orders_refund_cause_check
  check (refund_cause is null or refund_cause in ('shopper', 'vendor'));

update public.vendor_fee_overrides
set intro_bps = 400,
    standard_bps = 400,
    flat_cents = 25;

create or replace view public.published_menus
with (security_invoker = true) as
select
  vm.id,
  vm.vendor_id,
  vm.name,
  vm.description,
  vm.price_cents,
  vm.season,
  vm.dietary,
  vm.product_category,
  vm.product_slug,
  vm.for_sale,
  vm.offer_delivery,
  vm.offer_pickup,
  vm.offer_preorder,
  vm.offer_terms,
  (
    v.selling_approved
    and vm.for_sale
    and coalesce(vm.price_cents, 0) >= 50
    and (vm.offer_pickup or vm.offer_preorder)
    and (
      vm.product_category = 'alcohol'
      or vm.contains_alcohol
      or coalesce(sa.card_payments_active, false)
    )
  ) as can_buy,
  vm.menu_section,
  vm.menu_section_order,
  mip.image_url,
  vm.contains_alcohol
from public.vendor_menus vm
join public.vendors v
  on v.id = vm.vendor_id
 and v.status = 'published'
left join public.vendor_stripe_accounts sa
  on sa.vendor_id = v.id
left join public.menu_item_photos mip
  on mip.menu_id = vm.id;

alter view public.published_menus set (security_invoker = true);

revoke all on table public.published_menus from public, anon, authenticated;
grant select on table public.published_menus to service_role;

do $$
declare
  definition text;
  replaced text;
begin
  select pg_get_functiondef('public.my_vendor_portal()'::regprocedure) into definition;
  replaced := replace(
    definition,
    '''disputed_at'', recent.disputed_at',
    '''disputed_at'', recent.disputed_at,
            ''confirmed_at'', recent.confirmed_at,
            ''picked_up_at'', recent.picked_up_at,
            ''pickup_ends_at'', recent.pickup_ends_at'
  );
  replaced := replace(
    replaced,
    $sql$where o.vendor_id = v.id
      ), 0),$sql$,
    $sql$where o.vendor_id = v.id
      ), 25),$sql$
  );
  if replaced = definition then
    raise exception 'vendor portal order fields were not updated';
  end if;
  execute replaced;
end $$;

notify pgrst, 'reload schema';
