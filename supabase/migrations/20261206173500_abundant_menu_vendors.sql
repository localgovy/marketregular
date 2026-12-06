-- Published stalls with a large menu and several menu pictures.
-- The homepage draws six of these once per Toronto day.

create or replace function public.abundant_menu_vendors(min_menus integer, min_photos integer)
returns table (vendor_id uuid, menu_count integer, photo_count integer)
language sql
stable
security invoker
set search_path = public
as $$
  select
    v.id,
    count(vm.id)::integer,
    count(mip.menu_id)::integer
  from public.vendors v
  join public.vendor_menus vm on vm.vendor_id = v.id
  left join public.menu_item_photos mip on mip.menu_id = vm.id
  where v.status = 'published'
  group by v.id
  having count(vm.id) >= least(greatest(coalesce(min_menus, 20), 1), 500)
     and count(mip.menu_id) >= least(greatest(coalesce(min_photos, 8), 1), 500);
$$;

revoke all on function public.abundant_menu_vendors(integer, integer) from public, anon, authenticated;
grant execute on function public.abundant_menu_vendors(integer, integer) to service_role;

notify pgrst, 'reload schema';
