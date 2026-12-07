-- The portal shows the same $0.25 a charge takes when a stall has no fee override.
-- Buy and Reserve also need a published roster market, because checkout refuses without one.

do $$
declare
  definition text;
  replaced text;
  missing_override text := $old$        where o.vendor_id = v.id
      ), 0),
      'fee_balance_cents'$old$;
  default_flat text := $new$        where o.vendor_id = v.id
      ), 25),
      'fee_balance_cents'$new$;
begin
  select pg_get_functiondef('public.my_vendor_portal()'::regprocedure) into definition;
  if position(default_flat in definition) > 0 then
    return;
  end if;
  replaced := replace(definition, missing_override, default_flat);
  if replaced = definition or position(default_flat in replaced) = 0 then
    raise exception 'portal flat fee default was not updated';
  end if;
  execute replaced;
end $$;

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
    and coalesce(vm.price_cents, 0) >= 100
    and (vm.offer_pickup or vm.offer_preorder)
    and exists (
      select 1
      from public.market_vendors roster
      join public.markets hall
        on hall.id = roster.market_id
       and hall.status = 'published'
      where roster.vendor_id = v.id
    )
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

notify pgrst, 'reload schema';
