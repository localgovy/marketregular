-- One confirm reminder per order, and a $1.00 floor on items for sale.
-- Under about $0.61 the vendor nets nothing and Stripe caps the application fee.

alter table public.orders
  add column if not exists confirm_reminded_at timestamptz;

alter table public.vendor_menus
  drop constraint if exists vendor_menus_for_sale_ready;

alter table public.vendor_menus
  add constraint vendor_menus_for_sale_ready
    check (
      not for_sale
      or (
        price_cents is not null
        and price_cents >= 100
        and price_cents <= 1000000
        and (offer_delivery or offer_pickup or offer_preorder)
      )
    );

do $$
declare
  definition text;
  replaced text;
begin
  select pg_get_functiondef(
    'public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean)'::regprocedure
  ) into definition;
  replaced := replace(definition, 'p_price_cents < 50)', 'p_price_cents < 100)');
  replaced := replace(replaced, 'at least $0.50''', 'at least $1.00''');
  if position('p_price_cents < 100)' in replaced) = 0 or position('at least $1.00''' in replaced) = 0 then
    raise exception 'save_owned_menu_item price floor was not updated';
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
