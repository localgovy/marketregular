-- Public slug aliases are for published URLs. Draft renames still move saves.

create or replace function private.record_listing_slug_alias()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  k text := tg_argv[0];
  rec record;
  v_detail jsonb;
  v_slug text;
begin
  if k is null or k not in ('market', 'vendor') then
    return new;
  end if;
  if new.slug is not distinct from old.slug then
    return new;
  end if;
  if old.slug is null or new.slug is null then
    return new;
  end if;

  if old.status = 'published' or new.status = 'published' then
    -- The new live slug must not redirect away from itself.
    delete from public.listing_slug_aliases
    where kind = k
      and from_slug = new.slug;

    -- Collapse A→old into A→new so crawlers never hop twice.
    update public.listing_slug_aliases
    set to_slug = new.slug
    where kind = k
      and to_slug = old.slug
      and from_slug <> new.slug;

    insert into public.listing_slug_aliases (kind, from_slug, to_slug)
    values (k, old.slug, new.slug)
    on conflict (kind, from_slug) do update
      set to_slug = excluded.to_slug;

    delete from public.listing_slug_aliases
    where kind = k
      and from_slug = to_slug;
  end if;

  -- Keep the earlier save when this person already saved both slugs.
  update public.saves as kept
  set created_at = least(kept.created_at, moved.created_at)
  from public.saves as moved
  where kept.user_id = moved.user_id
    and kept.kind = k
    and moved.kind = k
    and kept.slug = new.slug
    and moved.slug = old.slug
    and moved.created_at < kept.created_at;

  delete from public.saves as old_row
  using public.saves as kept
  where old_row.user_id = kept.user_id
    and old_row.kind = k
    and kept.kind = k
    and old_row.slug = old.slug
    and kept.slug = new.slug;

  update public.saves
  set slug = new.slug
  where kind = k
    and slug = old.slug;

  if k = 'vendor' then
    for rec in
      select user_id, slug, detail, created_at
      from public.saves
      where kind = 'product'
        and detail->>'vendorSlug' = old.slug
    loop
      if jsonb_typeof(rec.detail) is distinct from 'object' then
        continue;
      end if;
      v_detail := jsonb_set(rec.detail, '{vendorSlug}', to_jsonb(new.slug));
      v_slug := private.product_save_slug(new.slug, v_detail->'items');
      perform private.replace_save_slug(rec.user_id, 'product', rec.slug, v_slug, v_detail, rec.created_at);
    end loop;

    update public.saves
    set detail = jsonb_set(
      detail,
      '{vendors}',
      (
        select jsonb_agg(
          case
            when vendor->>'slug' = old.slug
              then jsonb_set(vendor, '{slug}', to_jsonb(new.slug))
            else vendor
          end
          order by ord
        )
        from jsonb_array_elements(detail->'vendors') with ordinality as t(vendor, ord)
      )
    )
    where kind = 'listing'
      and jsonb_typeof(detail->'vendors') = 'array'
      and detail->'vendors' @> jsonb_build_array(jsonb_build_object('slug', old.slug));
  end if;

  if k = 'market' then
    update public.saves
    set detail = jsonb_set(
      detail,
      '{markets}',
      (
        select jsonb_agg(
          case
            when market->>'slug' = old.slug
              then jsonb_set(market, '{slug}', to_jsonb(new.slug))
            else market
          end
          order by ord
        )
        from jsonb_array_elements(detail->'markets') with ordinality as t(market, ord)
      )
    )
    where kind = 'product'
      and jsonb_typeof(detail->'markets') = 'array'
      and detail->'markets' @> jsonb_build_array(jsonb_build_object('slug', old.slug));

    for rec in
      select user_id, slug, detail, created_at
      from public.saves
      where kind = 'listing'
        and detail->>'marketSlug' = old.slug
    loop
      if jsonb_typeof(rec.detail) is distinct from 'object' then
        continue;
      end if;
      v_detail := jsonb_set(rec.detail, '{marketSlug}', to_jsonb(new.slug));
      v_slug := private.listing_save_slug(v_detail->>'blog', v_detail->>'heading', new.slug);
      perform private.replace_save_slug(rec.user_id, 'listing', rec.slug, v_slug, v_detail, rec.created_at);
    end loop;
  end if;

  return new;
end;
$fn$;

comment on function private.record_listing_slug_alias() is
  'After a market or vendor slug change, record a public alias only when the old or new row is published, and move saves onto the new slug.';

notify pgrst, 'reload schema';
