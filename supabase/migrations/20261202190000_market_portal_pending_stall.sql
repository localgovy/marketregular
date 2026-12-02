-- A market-created stall stays on the roster while someone asks to run it,
-- but the profile and contact fields leave the editor. The save already refuses
-- that write. The portal was still marking the stall editable.

create or replace function public.my_market_portal()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  result jsonb;
begin
  if auth.uid() is null or public.password_change_pending() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(owned.market_row order by owned.market_row->>'name'),
    '[]'::jsonb
  )
  into result
  from (
    select jsonb_build_object(
      'id', m.id,
      'slug', m.slug,
      'name', m.name,
      'about', m.about,
      'address', m.address,
      'city', m.city,
      'province', m.province,
      'postal_code', m.postal_code,
      'website', m.website,
      'instagram', m.instagram,
      'tiktok', m.tiktok,
      'facebook', m.facebook,
      'phone', m.phone,
      'email', m.email,
      'logo_url', m.logo_url,
      'tags', coalesce(m.tags, '{}'::text[]),
      'maintenance_opt_outs', coalesce(m.maintenance_opt_outs, '{}'::text[]),
      'status', m.status,
      'created_count', (
        select count(*)::integer
        from public.vendors created
        where created.created_by_market_id = m.id
      ),
      'schedules', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', ms.id,
            'weekday', ms.weekday,
            'opens_at', to_char(ms.opens_at, 'HH24:MI'),
            'closes_at', to_char(ms.closes_at, 'HH24:MI'),
            'season_start', ms.season_start,
            'season_end', ms.season_end,
            'notes', ms.notes
          )
          order by ms.weekday, ms.opens_at, ms.id
        )
        from public.market_schedules ms
        where ms.market_id = m.id
      ), '[]'::jsonb),
      'stalls', coalesce((
        select jsonb_agg(stall.stall_row order by stall.stall_row->>'vendor_name')
        from (
          select
            jsonb_build_object(
              'vendor_id', v.id,
              'vendor_name', v.name,
              'vendor_slug', v.slug,
              'stall', mv.stall,
              'days', coalesce(mv.days, '{}'::smallint[]),
              'claimed', v.claimed_by is not null,
              'created_here', v.created_by_market_id = m.id,
              'editable', v.created_by_market_id = m.id
                and v.claimed_by is null
                and not public.stall_request_pending(v.id)
            )
            || case
              when v.created_by_market_id = m.id
                and v.claimed_by is null
                and not public.stall_request_pending(v.id) then
                jsonb_build_object(
                  'about', v.about,
                  'website', v.website,
                  'instagram', v.instagram,
                  'tiktok', v.tiktok,
                  'facebook', v.facebook,
                  'phone', v.phone,
                  'email', v.email,
                  'logo_url', v.logo_url,
                  'tags', coalesce(v.tags, '{}'::text[])
                )
              else '{}'::jsonb
            end as stall_row
          from public.market_vendors mv
          join public.vendors v on v.id = mv.vendor_id
          where mv.market_id = m.id
        ) stall
      ), '[]'::jsonb)
    ) as market_row
    from public.markets m
    where m.claimed_by = auth.uid()
  ) owned;

  return result;
end;
$fn$;

revoke all on function public.my_market_portal() from public, anon;
grant execute on function public.my_market_portal() to authenticated;

notify pgrst, 'reload schema';
