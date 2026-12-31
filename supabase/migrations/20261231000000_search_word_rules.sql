-- Search words match a whole word or its singular or plural.
-- cookies finds Cookie, loaf finds Loaves, and a possessive such as bee's
-- no longer searches for the lone letter s. Header lookups already call
-- header_search_words, so they pick up the new rules with no other change.
-- Do not apply from the app deploy.

begin;

create or replace function public.header_plurals(s text) returns text[]
language sql immutable parallel safe set search_path = public as $fn$
  select coalesce(array_agg(distinct t.p), '{}'::text[])
  from (values
    (case s when 'loaf' then 'loaves' when 'leaf' then 'leaves' when 'half' then 'halves' when 'knife' then 'knives'
      when 'shelf' then 'shelves' when 'wolf' then 'wolves' when 'calf' then 'calves' when 'scarf' then 'scarves'
      when 'chili' then 'chilies' when 'chilli' then 'chillies' when 'pierogi' then 'pierogies' end),
    (case when char_length(s) > 2 and s ~ '[^aeiou]y$' then left(s, -1) || 'ies' end),
    (case when s ~ '(s|x|z|ch|sh|o)$' then s || 'es' end),
    (case when s !~ 's$' then s || 's' end)
  ) as t(p)
  where t.p is not null and char_length(s) >= 2
$fn$;

create or replace function public.header_singulars(p text) returns text[]
language sql immutable parallel safe set search_path = public as $fn$
  select coalesce(array_agg(distinct t.c), '{}'::text[])
  from (values
    (case p when 'loaves' then 'loaf' when 'leaves' then 'leaf' when 'halves' then 'half' when 'knives' then 'knife'
      when 'shelves' then 'shelf' when 'wolves' then 'wolf' when 'calves' then 'calf' when 'scarves' then 'scarf'
      when 'chilies' then 'chili' when 'chillies' then 'chilli' when 'pierogies' then 'pierogi' end),
    (case when right(p, 1) = 's' then left(p, -1) end),
    (case when right(p, 2) = 'es' then left(p, -2) end),
    (case when right(p, 3) = 'ies' then left(p, -3) || 'y' end)
  ) as t(c)
  where t.c is not null and char_length(t.c) >= 2 and p = any (public.header_plurals(t.c))
$fn$;

create or replace function public.header_search_words(q text)
returns table (word text, plural text, like_needle text, token_pattern text, whole_pattern text, short boolean, ord integer)
language plpgsql immutable parallel safe security invoker set search_path = public as $fn$
declare
  folded text := ''; part text; plural_form text; looks_plural boolean; candidate text;
  forms text[]; alternation text; shared integer; has_long boolean; n integer := 0;
begin
  if q is null or btrim(q) = '' or char_length(q) > 80 then return; end if;
  folded := public.fold_search_text(btrim(q));
  if folded is null or folded = '' then return; end if;
  folded := regexp_replace(folded, '[''’]s($|[^[:alnum:]])', '\1', 'g');
  has_long := exists (
    select 1 from regexp_split_to_table(folded, '[^[:alnum:]]+') as t
    where char_length(t) > 1 and t not in ('and','on','of','the','with','for','from'));
  for part in
    select token from regexp_split_to_table(folded, '[^[:alnum:]]+') as token
    where token <> '' and token not in ('and','on','of','the','with','for','from')
  loop
    exit when n >= 8;
    continue when has_long and part ~ '^[a-z]$';
    n := n + 1;
    if char_length(part) > 2 and part ~ '[^aeiou]y$' then plural_form := left(part, -1) || 'ies';
    elsif part ~ '(ch|sh|s|x|z|o)$' then plural_form := part || 'es';
    else plural_form := part || 's';
    end if;

    looks_plural := false;
    if part !~ '(us|is|as|ss)$' then
      if char_length(part) > 4 and right(part, 3) = 'ies' then
        candidate := left(part, -3) || 'y';
        looks_plural := part = any (public.header_plurals(candidate));
      else
        if right(part, 2) = 'es' and char_length(part) > 2 then
          looks_plural := part = any (public.header_plurals(left(part, -2)));
        end if;
        if not looks_plural and char_length(part) > 3 and right(part, 1) = 's' then
          looks_plural := part = any (public.header_plurals(left(part, -1)));
        end if;
      end if;
    end if;

    select array_agg(distinct f) into forms
    from unnest(array[part] || public.header_plurals(part) || public.header_singulars(part)) as f;
    alternation := array_to_string(forms, '|');
    select coalesce(max(k), 0) into shared
    from generate_series(1, char_length(part)) as k
    where not exists (select 1 from unnest(forms) as f where left(f, k) <> left(part, k));

    word := part;
    plural := plural_form;
    like_needle := left(part, greatest(shared, 1));
    whole_pattern := '(^|[^a-z0-9])(' || alternation || ')([^a-z0-9]|$)';
    if looks_plural or char_length(part) < 4 then token_pattern := whole_pattern;
    else token_pattern := '(^|[^a-z0-9])(' || part || '|(' || alternation || ')([^a-z0-9]|$))';
    end if;
    short := char_length(part) < 3 and part ~ '^[a-z0-9]+$';
    ord := n;
    return next;
  end loop;
end;
$fn$;

revoke all on function public.header_plurals(text) from public, anon, authenticated;
grant execute on function public.header_plurals(text) to service_role;
revoke all on function public.header_singulars(text) from public, anon, authenticated;
grant execute on function public.header_singulars(text) to service_role;
revoke all on function public.header_search_words(text) from public, anon, authenticated;
grant execute on function public.header_search_words(text) to service_role;

create or replace function public.header_menu_vendors(q text)
returns table (
  vendor_slug text,
  item_name text,
  price_cents integer,
  product_slug text,
  product_category text,
  contains_alcohol boolean,
  match_rank integer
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

  for rec in select w.* from public.header_search_words(q) as w order by w.ord loop
    n := n + 1;
    filters := filters || format('(public.fold_search_text(vm.name) like %L and public.fold_search_text(vm.name) ~ %L)',
      '%' || rec.like_needle || '%', rec.token_pattern);
    wholes := wholes || format('(public.fold_search_text(vm.name) ~ %L)', rec.whole_pattern);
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
      ranked.vendor_slug,
      ranked.item_name,
      ranked.price_cents,
      ranked.product_slug,
      ranked.product_category,
      ranked.contains_alcohol,
      ranked.match_rank
    from ranked
    where ranked.vendor_row = 1
    order by ranked.match_rank, char_length(ranked.item_name), ranked.item_name
    limit 200
  $sql$, folded, array_to_string(wholes, ' and '), array_to_string(filters, ' or '));
end;
$fn$;

revoke all on function public.header_menu_vendors(text) from public, anon, authenticated;
grant execute on function public.header_menu_vendors(text) to service_role;

commit;

notify pgrst, 'reload schema';
