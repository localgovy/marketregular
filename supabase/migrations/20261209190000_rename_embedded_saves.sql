-- A slug rename already moves market and vendor saves. Product and note
-- saves store those slugs inside detail, and the row slug is checked
-- against that detail, so both have to move together.

create or replace function private.save_fnv_step(p_hash bigint, p_code int)
returns bigint
language plpgsql
immutable
set search_path = public
as $fn$
declare
  v_u bigint;
  v_s bigint;
  v_prod bigint;
begin
  v_u := p_hash & 4294967295;
  if v_u >= 2147483648 then
    v_s := v_u - 4294967296;
  else
    v_s := v_u;
  end if;
  v_u := ((case when v_s < 0 then v_s + 4294967296 else v_s end) # p_code) & 4294967295;
  if v_u >= 2147483648 then
    v_s := v_u - 4294967296;
  else
    v_s := v_u;
  end if;
  v_prod := v_s * 16777619;
  v_u := v_prod % 4294967296;
  if v_u < 0 then
    v_u := v_u + 4294967296;
  end if;
  return v_u;
end;
$fn$;

create or replace function private.save_base36(p_value bigint)
returns text
language plpgsql
immutable
set search_path = public
as $fn$
declare
  digits constant text := '0123456789abcdefghijklmnopqrstuvwxyz';
  n bigint := p_value;
  out text := '';
begin
  if n is null or n <= 0 then
    return '0';
  end if;
  while n > 0 loop
    out := substr(digits, (n % 36)::int + 1, 1) || out;
    n := n / 36;
  end loop;
  return out;
end;
$fn$;

-- Same FNV-1a as the product and note slug helpers, including a surrogate
-- pair for a character outside the basic multilingual plane.
create or replace function private.save_short_key(p_value text)
returns text
language plpgsql
immutable
set search_path = public
as $fn$
declare
  v_u bigint := 2166136261;
  v_i int;
  v_cp int;
  v_len int;
begin
  v_len := char_length(coalesce(p_value, ''));
  for v_i in 1..v_len loop
    v_cp := ascii(substr(p_value, v_i, 1));
    if v_cp > 65535 then
      v_u := private.save_fnv_step(v_u, 55296 + ((v_cp - 65536) / 1024));
      v_u := private.save_fnv_step(v_u, 56320 + ((v_cp - 65536) % 1024));
    else
      v_u := private.save_fnv_step(v_u, v_cp);
    end if;
  end loop;
  return private.save_base36(v_u);
end;
$fn$;

create or replace function private.save_heading_key(p_heading text)
returns text
language sql
immutable
set search_path = public
as $fn$
  select left(
    regexp_replace(
      regexp_replace(
        translate(
          lower(coalesce(p_heading, '')),
          'àáâãäåāăąèéêëēĕėęěìíîïīĩĭįòóôõöōŏőùúûüūŭůűųýÿñç',
          'aaaaaaaaaeeeeeeeeeiiiiiiiioooooooouuuuuuuuuyync'
        ),
        '[^a-z0-9]+',
        '-',
        'g'
      ),
      '(^-+|-+$)',
      '',
      'g'
    ),
    48
  );
$fn$;

create or replace function private.product_save_slug(p_vendor text, p_items jsonb)
returns text
language plpgsql
immutable
set search_path = public
as $fn$
declare
  v_items text;
  v_body text;
  v_hash text;
  v_slug text;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    p_items := '[]'::jsonb;
  end if;
  select coalesce(
    string_agg(lower(btrim(item->>'name')), E'\n' order by lower(btrim(item->>'name')) collate "C"),
    ''
  )
  into v_items
  from jsonb_array_elements(p_items) as item
  where btrim(coalesce(item->>'name', '')) <> '';
  v_body := coalesce(p_vendor, '') || E'\n' || v_items;
  v_hash := private.save_short_key(v_body);
  v_slug := 'product-' || coalesce(p_vendor, '') || '-' || v_hash;
  if char_length(v_slug) between 1 and 160 and v_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return v_slug;
  end if;
  return 'product-' || v_hash;
end;
$fn$;

create or replace function private.listing_save_slug(p_blog text, p_heading text, p_market text)
returns text
language plpgsql
immutable
set search_path = public
as $fn$
declare
  v_heading text;
  v_full text;
begin
  v_heading := left(btrim(coalesce(p_heading, '')), 80);
  v_full := coalesce(p_blog, '') || '-on-' || private.save_heading_key(v_heading) || '-at-' || coalesce(p_market, '');
  if char_length(v_full) <= 160 and v_full ~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return v_full;
  end if;
  return 'listing-' || private.save_short_key(v_full);
end;
$fn$;

-- Keep the earlier save when this person already saved both slugs.
create or replace function private.replace_save_slug(
  p_user uuid,
  p_kind text,
  p_old text,
  p_new text,
  p_detail jsonb,
  p_created timestamptz
)
returns void
language plpgsql
set search_path = public
as $fn$
declare
  v_kept timestamptz;
begin
  if p_new is null
    or char_length(p_new) < 1
    or char_length(p_new) > 160
    or p_new !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Could not keep saves on the renamed listing';
  end if;
  if p_new = p_old then
    update public.saves
    set detail = p_detail
    where user_id = p_user
      and kind = p_kind
      and slug = p_old;
    return;
  end if;

  select created_at
  into v_kept
  from public.saves
  where user_id = p_user
    and kind = p_kind
    and slug = p_new;

  if found then
    if p_created < v_kept then
      update public.saves
      set created_at = p_created,
          detail = p_detail
      where user_id = p_user
        and kind = p_kind
        and slug = p_new;
    end if;
    delete from public.saves
    where user_id = p_user
      and kind = p_kind
      and slug = p_old;
    return;
  end if;

  update public.saves
  set slug = p_new,
      detail = p_detail
  where user_id = p_user
    and kind = p_kind
    and slug = p_old;
end;
$fn$;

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
  'After a market or vendor slug change, record the old URL and move saves, including product and note details, onto the new slug.';

revoke all on function private.save_fnv_step(bigint, int) from public, anon, authenticated;
revoke all on function private.save_base36(bigint) from public, anon, authenticated;
revoke all on function private.save_short_key(text) from public, anon, authenticated;
revoke all on function private.save_heading_key(text) from public, anon, authenticated;
revoke all on function private.product_save_slug(text, jsonb) from public, anon, authenticated;
revoke all on function private.listing_save_slug(text, text, text) from public, anon, authenticated;
revoke all on function private.replace_save_slug(uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function private.record_listing_slug_alias() from public, anon, authenticated;
