-- A word of four or more letters was only a prefix, so "pies" never
-- retrieved "Apple Pie" and "breads" never retrieved "Bread". A real
-- plural now matches its singular and itself as whole tokens. The LIKE
-- uses the stem, or "apple pie" is dropped before that token check.
-- Other words are unchanged. Do not apply from the app deploy.

create or replace function public.header_menu_hits(q text)
returns table (
  item_name text,
  price_cents integer,
  product_slug text,
  product_category text,
  contains_alcohol boolean,
  vendor_name text,
  vendor_slug text,
  vendor_id uuid,
  logo_url text
)
language plpgsql
stable
security invoker
set search_path = public
set statement_timeout = '3s'
as $fn$
declare
  folded text := '';
  word text;
  plural text;
  stem text;
  candidate text;
  built text;
  like_needle text;
  token_pattern text;
  whole_pattern text;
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

  for word in
    select token
    from regexp_split_to_table(folded, '[^a-z0-9]+') as token
    where token <> ''
      and token not in ('and', 'on', 'of', 'the', 'with', 'for', 'from')
  loop
    exit when n >= 8;
    if word !~ '^[a-z0-9]+$' then
      continue;
    end if;
    n := n + 1;
    if char_length(word) > 2 and word ~ '[^aeiou]y$' then
      plural := substr(word, 1, char_length(word) - 1) || 'ies';
    elsif word ~ '(ch|sh|s|x|z|o)$' then
      plural := word || 'es';
    else
      plural := word || 's';
    end if;

    -- A plural only counts when putting the ending back rebuilds the word.
    -- ies does not fall through. es does, so "pies" can still stem to "pie".
    stem := '';
    if word !~ '(us|is|as|ss)$' and char_length(word) > 4 and right(word, 3) = 'ies' then
      candidate := substr(word, 1, char_length(word) - 3) || 'y';
      if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
        built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
      elsif candidate ~ '(ch|sh|s|x|z|o)$' then
        built := candidate || 'es';
      else
        built := candidate || 's';
      end if;
      if built = word then
        stem := candidate;
      end if;
    elsif word !~ '(us|is|as|ss)$' then
      if right(word, 2) = 'es' and char_length(word) > 2 then
        candidate := substr(word, 1, char_length(word) - 2);
        if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
          built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
        elsif candidate ~ '(ch|sh|s|x|z|o)$' then
          built := candidate || 'es';
        else
          built := candidate || 's';
        end if;
        if built = word then
          stem := candidate;
        end if;
      end if;
      if stem = '' and char_length(word) > 3 and right(word, 1) = 's' then
        candidate := substr(word, 1, char_length(word) - 1);
        if char_length(candidate) > 2 and candidate ~ '[^aeiou]y$' then
          built := substr(candidate, 1, char_length(candidate) - 1) || 'ies';
        elsif candidate ~ '(ch|sh|s|x|z|o)$' then
          built := candidate || 'es';
        else
          built := candidate || 's';
        end if;
        if built = word then
          stem := candidate;
        end if;
      end if;
    end if;

    if stem <> '' then
      like_needle := stem;
      token_pattern := '(^|[^a-z0-9])(' || stem || '|' || word || ')([^a-z0-9]|$)';
      whole_pattern := token_pattern;
    elsif char_length(word) >= 4 then
      like_needle := word;
      token_pattern := '(^|[^a-z0-9])' || word;
      whole_pattern := '(^|[^a-z0-9])(' || word || '|' || plural || ')([^a-z0-9]|$)';
    else
      like_needle := word;
      token_pattern := '(^|[^a-z0-9])(' || word || '|' || plural || ')([^a-z0-9]|$)';
      whole_pattern := token_pattern;
    end if;

    filters := filters || format(
      '(public.fold_search_text(vm.name) like %L and public.fold_search_text(vm.name) ~ %L)',
      '%' || like_needle || '%',
      token_pattern
    );
    wholes := wholes || format(
      '(public.fold_search_text(vm.name) ~ %L)',
      whole_pattern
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
    )
    select
      ranked.item_name,
      ranked.price_cents,
      ranked.product_slug,
      ranked.product_category,
      ranked.contains_alcohol,
      ranked.vendor_name,
      ranked.vendor_slug,
      ranked.vendor_id,
      ranked.logo_url
    from ranked
    where ranked.vendor_row <= 4
    order by ranked.match_rank, ranked.vendor_row, char_length(ranked.item_name), ranked.item_name
    limit 80
  $sql$, folded, array_to_string(wholes, ' and '), array_to_string(filters, ' or '));
end;
$fn$;

revoke all on function public.header_menu_hits(text) from public, anon, authenticated;
grant execute on function public.header_menu_hits(text) to service_role;

notify pgrst, 'reload schema';
