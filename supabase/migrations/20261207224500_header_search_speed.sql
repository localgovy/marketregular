-- Header typeahead. A one or two letter word cannot use the trigram index,
-- so it matches whole tokens through a token array index. Longer words keep
-- the trigram lookup. The returned line also carries the buyable menu id, so
-- the header does not read published_menus again.
-- The probe below fails the migration if a listed query changes rows.
-- Do not apply from the app deploy.

create index if not exists vendor_menus_name_fold_tokens_idx
  on public.vendor_menus
  using gin (regexp_split_to_array(public.fold_search_text(name), '[^a-z0-9]+'));

create or replace function public.header_search_words(q text)
returns table (
  word text,
  plural text,
  like_needle text,
  token_pattern text,
  whole_pattern text,
  short boolean,
  ord integer
)
language plpgsql
immutable
parallel safe
security invoker
set search_path = public
as $fn$
declare
  folded text := '';
  part text;
  plural_form text;
  stem text := '';
  candidate text;
  built text;
  like_value text;
  token_value text;
  whole_value text;
  n integer := 0;
begin
  if q is null or btrim(q) = '' or char_length(q) > 80 then
    return;
  end if;
  folded := public.fold_search_text(btrim(q));
  if folded is null or folded = '' then
    return;
  end if;

  for part in
    select token
    from regexp_split_to_table(folded, '[^a-z0-9]+') as token
    where token <> ''
      and token not in ('and', 'on', 'of', 'the', 'with', 'for', 'from')
  loop
    exit when n >= 8;
    if part !~ '^[a-z0-9]+$' then
      continue;
    end if;
    n := n + 1;
    if char_length(part) > 2 and part ~ '[^aeiou]y$' then
      plural_form := substr(part, 1, char_length(part) - 1) || 'ies';
    elsif part ~ '(ch|sh|s|x|z|o)$' then
      plural_form := part || 'es';
    else
      plural_form := part || 's';
    end if;

    stem := '';
    if part !~ '(us|is|as|ss)$' and char_length(part) > 4 and right(part, 3) = 'ies' then
      candidate := substr(part, 1, char_length(part) - 3) || 'y';
      if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
        built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
      elsif candidate ~ '(ch|sh|s|x|z|o)$' then
        built := candidate || 'es';
      else
        built := candidate || 's';
      end if;
      if built = part then
        stem := candidate;
      end if;
    elsif part !~ '(us|is|as|ss)$' then
      if right(part, 2) = 'es' and char_length(part) > 2 then
        candidate := substr(part, 1, char_length(part) - 2);
        if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
          built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
        elsif candidate ~ '(ch|sh|s|x|z|o)$' then
          built := candidate || 'es';
        else
          built := candidate || 's';
        end if;
        if built = part then
          stem := candidate;
        end if;
      end if;
      if stem = '' and char_length(part) > 3 and right(part, 1) = 's' then
        candidate := substr(part, 1, char_length(part) - 1);
        if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
          built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
        elsif candidate ~ '(ch|sh|s|x|z|o)$' then
          built := candidate || 'es';
        else
          built := candidate || 's';
        end if;
        if built = part then
          stem := candidate;
        end if;
      end if;
    end if;

    if stem <> '' then
      like_value := stem;
      token_value := '(^|[^a-z0-9])(' || stem || '|' || part || ')([^a-z0-9]|$)';
      whole_value := token_value;
    elsif char_length(part) >= 4 then
      like_value := part;
      token_value := '(^|[^a-z0-9])' || part;
      whole_value := '(^|[^a-z0-9])(' || part || '|' || plural_form || ')([^a-z0-9]|$)';
    else
      like_value := part;
      token_value := '(^|[^a-z0-9])(' || part || '|' || plural_form || ')([^a-z0-9]|$)';
      whole_value := token_value;
    end if;

    word := part;
    plural := plural_form;
    like_needle := like_value;
    token_pattern := token_value;
    whole_pattern := whole_value;
    short := char_length(part) < 3;
    ord := n;
    return next;
  end loop;
end;
$fn$;

revoke all on function public.header_search_words(text) from public, anon, authenticated;
grant execute on function public.header_search_words(text) to service_role;

create or replace function public.header_menu_hits_next(q text)
returns table (
  item_name text,
  price_cents integer,
  product_slug text,
  product_category text,
  contains_alcohol boolean,
  vendor_name text,
  vendor_slug text,
  vendor_id uuid,
  logo_url text,
  menu_id uuid,
  can_buy boolean,
  sale_price_cents integer,
  sale_product_category text,
  sale_contains_alcohol boolean
)
language plpgsql
stable
security invoker
set search_path = public
set statement_timeout = '3s'
as $fn$
declare
  folded text := '';
  rec record;
  filters text[] := '{}';
  wholes text[] := '{}';
  n integer := 0;
begin
  if q is null or btrim(q) = '' or char_length(q) > 80 then
    return;
  end if;
  folded := public.fold_search_text(btrim(q));
  if folded is null or folded = '' then
    return;
  end if;

  for rec in
    select words.*
    from public.header_search_words(q) as words
    order by words.ord
  loop
    n := n + 1;
    if rec.short then
      filters := filters || format(
        '(regexp_split_to_array(public.fold_search_text(vm.name), %L) && array[%L, %L]::text[] and public.fold_search_text(vm.name) ~ %L)',
        '[^a-z0-9]+',
        rec.word,
        rec.plural,
        rec.token_pattern
      );
    else
      filters := filters || format(
        '(public.fold_search_text(vm.name) like %L and public.fold_search_text(vm.name) ~ %L)',
        '%' || rec.like_needle || '%',
        rec.token_pattern
      );
    end if;
    wholes := wholes || format(
      '(public.fold_search_text(vm.name) ~ %L)',
      rec.whole_pattern
    );
  end loop;

  if n = 0 then
    return;
  end if;

  return query execute format($sql$
    with hit as (
      select
        vm.name as item_name,
        vm.price_cents,
        vm.product_slug,
        vm.product_category,
        vm.contains_alcohol,
        v.name as vendor_name,
        v.slug as vendor_slug,
        v.id as vendor_id,
        v.logo_url,
        case
          when public.fold_search_text(vm.name) = %L then 0
          when %s then 1
          else 2
        end as match_rank
      from public.vendor_menus vm
      join public.vendors v
        on v.id = vm.vendor_id
       and v.status = 'published'
      where %s
    ),
    ranked as (
      select
        hit.item_name,
        hit.price_cents,
        hit.product_slug,
        hit.product_category,
        hit.contains_alcohol,
        hit.vendor_name,
        hit.vendor_slug,
        hit.vendor_id,
        hit.logo_url,
        hit.match_rank,
        row_number() over (
          partition by hit.vendor_id
          order by hit.match_rank, char_length(hit.item_name), hit.item_name
        ) as vendor_row
      from hit
    ),
    capped as (
      select
        ranked.item_name,
        ranked.price_cents,
        ranked.product_slug,
        ranked.product_category,
        ranked.contains_alcohol,
        ranked.vendor_name,
        ranked.vendor_slug,
        ranked.vendor_id,
        ranked.logo_url,
        ranked.match_rank,
        ranked.vendor_row
      from ranked
      where ranked.vendor_row <= 4
      order by ranked.match_rank, ranked.vendor_row, char_length(ranked.item_name), ranked.item_name
      limit 80
    )
    select
      capped.item_name,
      capped.price_cents,
      capped.product_slug,
      capped.product_category,
      capped.contains_alcohol,
      capped.vendor_name,
      capped.vendor_slug,
      capped.vendor_id,
      capped.logo_url,
      sale.id as menu_id,
      coalesce(sale.can_buy, false) as can_buy,
      sale.price_cents as sale_price_cents,
      sale.product_category as sale_product_category,
      coalesce(sale.contains_alcohol, false) as sale_contains_alcohol
    from capped
    left join lateral (
      select
        picked.id,
        picked.price_cents,
        picked.product_category,
        picked.contains_alcohol,
        picked.can_buy
      from (
        select
          sib.id,
          sib.price_cents,
          sib.product_category,
          sib.contains_alcohol,
          (
            sv.selling_approved
            and sib.for_sale
            and coalesce(sib.price_cents, 0) >= 100
            and (sib.offer_pickup or sib.offer_preorder)
            and exists (
              select 1
              from public.market_vendors roster
              join public.markets hall
                on hall.id = roster.market_id
               and hall.status = 'published'
              where roster.vendor_id = sv.id
            )
            and (
              sib.product_category = 'alcohol'
              or sib.contains_alcohol
              or coalesce(sa.card_payments_active, false)
            )
          ) as can_buy
        from public.vendor_menus sib
        join public.vendors sv
          on sv.id = sib.vendor_id
         and sv.status = 'published'
        left join public.vendor_stripe_accounts sa
          on sa.vendor_id = sv.id
        where sib.vendor_id = capped.vendor_id
          and sib.name = capped.item_name
          and sib.price_cents is not distinct from capped.price_cents
          and (
            (coalesce(sib.product_category, '') = 'alcohol' or sib.contains_alcohol is true)
            is not distinct from
            (coalesce(capped.product_category, '') = 'alcohol' or capped.contains_alcohol is true)
          )
      ) picked
      order by picked.can_buy desc, picked.id
      limit 1
    ) sale on true
    order by capped.match_rank, capped.vendor_row, char_length(capped.item_name), capped.item_name
  $sql$, folded, array_to_string(wholes, ' and '), array_to_string(filters, ' or '));
end;
$fn$;

revoke all on function public.header_menu_hits_next(text) from public, anon, authenticated;
grant execute on function public.header_menu_hits_next(text) to service_role;

do $check$
declare
  probe text;
  old_rows jsonb;
  new_rows jsonb;
begin
  foreach probe in array array['bread', 'pies', 'egg', 'honey', 'br', 'eg', 'apple pie', 'crème']
  loop
    select coalesce(
      jsonb_agg(jsonb_build_array(s.item_name, s.vendor_id, s.price_cents) order by s.ord),
      '[]'::jsonb
    )
    into old_rows
    from (
      select item_name, vendor_id, price_cents, row_number() over () as ord
      from public.header_menu_hits(probe)
    ) s;

    select coalesce(
      jsonb_agg(jsonb_build_array(s.item_name, s.vendor_id, s.price_cents) order by s.ord),
      '[]'::jsonb
    )
    into new_rows
    from (
      select item_name, vendor_id, price_cents, row_number() over () as ord
      from public.header_menu_hits_next(probe)
    ) s;

    if old_rows is distinct from new_rows then
      raise exception 'header menu hits changed for "%"', probe;
    end if;
  end loop;
end
$check$;

drop function public.header_menu_hits(text);
alter function public.header_menu_hits_next(text) rename to header_menu_hits;

create or replace function public.header_vendor_hits(q text)
returns table (
  id uuid,
  slug text,
  name text,
  logo_url text
)
language plpgsql
stable
security invoker
set search_path = public
set statement_timeout = '3s'
as $fn$
declare
  rec record;
  filters text[] := '{}';
  n integer := 0;
begin
  if q is null or btrim(q) = '' or char_length(q) > 80 then
    return;
  end if;
  if public.fold_search_text(btrim(q)) is null or public.fold_search_text(btrim(q)) = '' then
    return;
  end if;

  for rec in
    select words.*
    from public.header_search_words(q) as words
    order by words.ord
  loop
    n := n + 1;
    if rec.short then
      filters := filters || format(
        '(regexp_split_to_array(public.fold_search_text(v.name), %L) && array[%L, %L]::text[] and public.fold_search_text(v.name) ~ %L)',
        '[^a-z0-9]+',
        rec.word,
        rec.plural,
        rec.token_pattern
      );
    else
      filters := filters || format(
        '(public.fold_search_text(v.name) like %L and public.fold_search_text(v.name) ~ %L)',
        '%' || rec.like_needle || '%',
        rec.token_pattern
      );
    end if;
  end loop;

  if n = 0 then
    return;
  end if;

  return query execute format($sql$
    select v.id, v.slug, v.name, v.logo_url
    from public.vendors v
    where v.status = 'published'
      and (
        v.slug in (
          'broken-stone-winery',
          'lovell-springs-trout-farm',
          'matz-fruit-barn',
          'trail-estate-winery',
          'trillium-organic-farm'
        )
        or exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
           and m.status = 'published'
          where mv.vendor_id = v.id
        )
      )
      and (%s)
    order by char_length(v.name), v.name
    limit 1000
  $sql$, array_to_string(filters, ' or '));
end;
$fn$;

revoke all on function public.header_vendor_hits(text) from public, anon, authenticated;
grant execute on function public.header_vendor_hits(text) to service_role;

notify pgrst, 'reload schema';
