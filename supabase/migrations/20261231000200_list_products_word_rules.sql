-- Product search uses the same word rules as the header.
-- A query matches whole words and their singular or plural, not letters inside
-- a longer word. Synonyms, categories, cuisine, diet, and descriptions still
-- match. Typo tolerance runs only when no listing matches the words.
-- Built from the live list_products definition. search_products is unchanged.
-- Do not apply from the app deploy.

create or replace function public.list_products(q text DEFAULT ''::text, open_today boolean DEFAULT false, market_slug text DEFAULT NULL::text, day integer DEFAULT NULL::integer, lim integer DEFAULT 40, off integer DEFAULT 0, p_category text DEFAULT NULL::text, p_weekend boolean DEFAULT false, p_price_min integer DEFAULT NULL::integer, p_price_max integer DEFAULT NULL::integer, p_diet text[] DEFAULT NULL::text[], p_has_price boolean DEFAULT false, p_has_photo boolean DEFAULT false, p_pickup boolean DEFAULT false, p_sold boolean DEFAULT false, p_kind text DEFAULT NULL::text, p_sort text DEFAULT 'match'::text)
 RETURNS TABLE(menu_id uuid, item_name text, product_category text, product_slug text, price_cents integer, vendor_name text, vendor_slug text, markets jsonb, selling_today boolean, image_url text, description text, dietary text[], can_buy boolean, contains_alcohol boolean, total_count integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET statement_timeout TO '8s'
as $fn$
begin
  if btrim(coalesce(q, '')) <> '' then
    return query
  with pin as (
    select public.set_limit(0.3) as trigram_limit
  ),
  input as (
    select
      lower(left(btrim(coalesce(q, '')), 80)) as query,
      coalesce(open_today, false) as want_open,
      nullif(btrim(coalesce(market_slug, '')), '') as market_slug,
      case when day between 0 and 6 then day else null end as day_n,
      (day is null or day between 0 and 6) as day_ok,
      least(greatest(coalesce(lim, 40), 1), 40) as lim_n,
      least(greatest(coalesce(off, 0), 0), 160) as off_n,
      nullif(btrim(coalesce(p_category, '')), '') as category,
      coalesce(p_weekend, false) as want_weekend,
      case when p_price_min is null or p_price_min < 0 then null else p_price_min end as price_min,
      case when p_price_max is null or p_price_max < 0 then null else p_price_max end as price_max,
      coalesce(p_diet, '{}'::text[]) as diet,
      coalesce(p_has_price, false) as want_price,
      coalesce(p_has_photo, false) as want_photo,
      coalesce(p_pickup, false) as want_pickup,
      coalesce(p_sold, false) as want_sold,
      nullif(left(btrim(coalesce(p_kind, '')), 40), '') as kind,
      case when p_sort in ('match', 'next', 'low', 'high', 'name') then p_sort else 'match' end as sort_key,
      (timezone('America/Toronto', now()))::date as today,
      (
        extract(hour from timezone('America/Toronto', now()))::integer * 60
        + extract(minute from timezone('America/Toronto', now()))::integer
      ) as now_min
    from pin
  ),
  timed as (
    select
      input.query,
      input.want_open,
      input.market_slug,
      input.day_n,
      input.lim_n,
      input.off_n,
      input.category,
      input.want_weekend,
      input.price_min,
      input.price_max,
      input.diet,
      input.want_price,
      input.want_photo,
      input.want_pickup,
      input.want_sold,
      input.kind,
      input.sort_key,
      input.now_min,
      input.today,
      extract(dow from input.today)::integer as today_wd,
      to_char(input.today, 'MM-DD') as today_md,
      case
        when input.day_n is null then null
        else input.today + ((input.day_n - extract(dow from input.today)::integer + 7) % 7)
      end as day_date
    from input
    where input.query <> ''
      and input.day_ok
  ),
  clock as (
    select
      timed.*,
      to_char(timed.day_date, 'MM-DD') as day_md,
      w.patterns,
      w.wholes,
      w.needle
    from timed
    cross join lateral (
      select coalesce(array_agg(s.token_pattern order by s.ord), '{}'::text[]) as patterns,
        coalesce(array_agg(s.whole_pattern order by s.ord), '{}'::text[]) as wholes,
        coalesce((array_agg(s.like_needle order by char_length(s.like_needle) desc))[1], '') as needle
      from public.header_search_words(timed.query) as s
    ) as w
  ),
  literal as (
    select exists (
      select 1
      from public.vendor_menus m
      join public.vendors v
        on v.id = m.vendor_id
       and v.status = 'published'
      cross join clock
      where cardinality(clock.patterns) > 0
        and replace(public.fold_search_text(m.name), '-', ' ') like '%' || clock.needle || '%'
        and public.fold_search_text(m.name) ~ all (clock.patterns)
    ) as hit
  ),
  query_parts as (
    select part_kind, part_value, part_ord
    from public.search_query_parts((select clock.query from clock))
  ),
  has_terms as (
    select exists (
      select 1 from query_parts where part_kind = 'term'
    ) as yes
  ),
  unaffiliated as (
    select slug
    from (
      values
        ('broken-stone-winery'),
        ('lovell-springs-trout-farm'),
        ('matz-fruit-barn'),
        ('trail-estate-winery'),
        ('trillium-organic-farm')
    ) as shop(slug)
  ),
  silent_diet as (
    select slug
    from (
      values
        ('diet.gluten-free'),
        ('diet.gluten-friendly'),
        ('diet.vegan'),
        ('diet.vegetarian'),
        ('diet.organic'),
        ('diet.dairy-free'),
        ('diet.halal'),
        ('diet.keto'),
        ('diet.plant-based')
    ) as diet(slug)
  ),
  phrase_bound_terms as (
    select parts.part_value as term
    from query_parts parts
    where parts.part_kind = 'term'
      and exists (
        select 1
        from public.search_term_classifiers stc
        where stc.term = parts.part_value
          and stc.weight = 3
      )
      and not exists (
        select 1
        from public.search_term_classifiers stc
        where stc.term = parts.part_value
          and stc.weight = 3
          and (
            stc.classifier_slug not like 'diet.%'
            or stc.classifier_slug in (select silent_diet.slug from silent_diet)
          )
      )
  ),
  nonfood as (
    select exists (
      select 1
      from regexp_split_to_table(public.fold_search_text(clock.query), '[^a-z0-9]+') as word
      where word in (
        'candle', 'candles',
        'soap', 'soaps',
        'lotion', 'lotions',
        'balm', 'balms',
        'flower', 'flowers',
        'plant', 'plants',
        'craft', 'crafts',
        'art', 'arts',
        'clothing', 'clothes', 'apparel',
        'toy', 'toys',
        'pottery',
        'skincare',
        'earring', 'earrings',
        'necklace', 'necklaces',
        'bracelet', 'bracelets',
        'ring', 'rings',
        'pendant', 'pendants',
        'shirt', 'shirts',
        'tee', 'tees', 'tshirt', 'tshirts',
        'hoodie', 'hoodies',
        'sweater', 'sweaters',
        'hat', 'hats',
        'toque', 'toques',
        'sock', 'socks',
        'scarf', 'scarves',
        'bag', 'bags',
        'tote', 'totes',
        'purse', 'purses',
        'wallet', 'wallets',
        'mug', 'mugs',
        'ceramic', 'ceramics',
        'vase', 'vases',
        'glass', 'glasses',
        'board', 'boards',
        'towel', 'towels',
        'apron', 'aprons',
        'decor',
        'pillow', 'pillows',
        'blanket', 'blankets',
        'card', 'cards',
        'sticker', 'stickers',
        'print', 'prints',
        'painting', 'paintings',
        'book', 'books',
        'puzzle', 'puzzles',
        'game', 'games',
        'kids',
        'baby',
        'houseplant', 'houseplants',
        'succulent', 'succulents',
        'cactus', 'cacti',
        'seedling', 'seedlings',
        'bouquet', 'bouquets',
        'wreath', 'wreaths',
        'incense',
        'deodorant',
        'shampoo',
        'bath',
        'perfume', 'perfumes',
        'diffuser', 'diffusers',
        'cbd',
        'repair', 'repairs',
        'alteration', 'alterations',
        'workshop', 'workshops',
        'class', 'classes',
        'compost',
        'soil',
        'grill', 'grills'
      )
      or word like 'jewel%'
    ) as allow
    from clock
  ),
  pet_query as (
    select exists (
      select 1
      from regexp_split_to_table(public.fold_search_text(clock.query), '[^a-z0-9]+') as word
      where word in (
        'dog', 'dogs',
        'cat', 'cats',
        'pet', 'pets',
        'puppy', 'puppies',
        'kitten', 'kittens',
        'chew', 'chews',
        'kibble'
      )
    ) as allow
    from clock
  ),
  baby_query as (
    select exists (
      select 1
      from regexp_split_to_table(public.fold_search_text(clock.query), '[^a-z0-9]+') as word
      where word in (
        'baby', 'babies',
        'infant', 'infants',
        'newborn', 'newborns',
        'toddler', 'toddlers',
        'nursery',
        'diaper', 'diapers', 'nappy', 'nappies',
        'teether', 'teethers', 'teething',
        'onesie', 'onesies',
        'swaddle', 'swaddles',
        'pacifier', 'pacifiers',
        'bib', 'bibs'
      )
    ) as allow
    from clock
  ),
  alcohol_kinds as (
    select slug
    from (
      values
        ('kind.beer'),
        ('kind.ipa'),
        ('kind.lager'),
        ('kind.sour-beer'),
        ('kind.stout'),
        ('kind.hard-cider'),
        ('kind.gin'),
        ('kind.liqueur'),
        ('kind.rum'),
        ('kind.vodka'),
        ('kind.whisky'),
        ('kind.dessert-wine'),
        ('kind.fruit-wine'),
        ('kind.mead'),
        ('kind.cocktails'),
        ('kind.sparkling-wine'),
        ('kind.red-wine'),
        ('kind.rose-wine'),
        ('kind.white-wine'),
        ('kind.wine')
    ) as kind(slug)
  ),
  alcohol_query as (
    select (
      exists (
        select 1
        from regexp_split_to_table(public.fold_search_text(clock.query), '[^a-z0-9]+') as word
        where word <> ''
          and word in (
            'beer', 'beers',
            'wine', 'wines',
            'cider', 'ciders',
            'spirit', 'spirits',
            'vodka', 'vodkas',
            'gin', 'gins',
            'rum', 'rums',
            'whisky', 'whiskey', 'whiskies', 'whiskeys',
            'liqueur', 'liqueurs',
            'moonshine',
            'mead',
            'seltzer', 'seltzers',
            'alcohol', 'alcoholic', 'booze', 'liquor'
          )
      )
      or exists (
        select 1
        from regexp_split_to_table(
          lower(clock.query),
          '[^a-z0-9àáâãäåèéêëìíîïòóôõöùúûüýÿñçœæ]+'
        ) as word
        where word <> ''
          and exists (
            select 1
            from public.search_term_classifiers stc
            join alcohol_kinds kinds
              on kinds.slug = stc.classifier_slug
            where public.search_alcohol_term_hit(word, stc.term)
          )
      )
      or exists (
        select 1
        from query_parts parts
        join public.search_term_classifiers stc
          on public.search_alcohol_term_hit(parts.part_value, stc.term)
        join alcohol_kinds kinds
          on kinds.slug = stc.classifier_slug
      )
    ) as allow
    from clock
  ),
  goods_kinds as (
    select slug
    from (
      values

        ('kind.candles'),
        ('kind.incense'),
        ('kind.earrings'),
        ('kind.necklaces'),
        ('kind.bracelets'),
        ('kind.rings'),
        ('kind.hair-accessories'),
        ('kind.keychains'),
        ('kind.tops'),
        ('kind.sweaters'),
        ('kind.dresses-bottoms'),
        ('kind.hats-scarves'),
        ('kind.socks'),
        ('kind.bags'),
        ('kind.leather-goods'),
        ('kind.pottery'),
        ('kind.glassware'),
        ('kind.woodwork'),
        ('kind.kitchen-textiles'),
        ('kind.home-decor'),
        ('kind.art'),
        ('kind.cards-stationery'),
        ('kind.books'),
        ('kind.toys'),
        ('kind.baby-goods'),
        ('kind.crochet-knit'),
        ('kind.gift-cards'),
        ('kind.repairs'),
        ('kind.workshops'),
        ('kind.houseplants'),
        ('kind.seedlings'),
        ('kind.seeds'),
        ('kind.cut-flowers'),
        ('kind.dried-flowers'),
        ('kind.wreaths'),
        ('kind.garden-supplies'),
        ('kind.grills'),
        ('kind.pet-accessories'),
        ('kind.soap'),
        ('kind.skincare'),
        ('kind.lip-balm'),
        ('kind.bath'),
        ('kind.essential-oils'),
        ('kind.deodorant'),
        ('kind.hair-care'),
        ('kind.cbd'),
        ('kind.zero-waste')
    ) as kind(slug)
  ),
  goods_term_query as (
    select
      exists (
        select 1
        from query_parts parts
        join public.search_term_classifiers stc
          on stc.term = parts.part_value
         and stc.weight = 3
        join goods_kinds kinds
          on kinds.slug = stc.classifier_slug
        where parts.part_kind = 'term'
      )
      and not exists (
        select 1
        from query_parts parts
        where parts.part_kind = 'word'
      )
      and not exists (
        select 1
        from query_parts parts
        where parts.part_kind = 'term'
          and (
            not exists (
              select 1
              from public.search_term_classifiers stc
              where stc.term = parts.part_value
                and stc.weight = 3
            )
            or exists (
              select 1
              from public.search_term_classifiers stc
              where stc.term = parts.part_value
                and stc.weight = 3
                and not exists (
                  select 1
                  from goods_kinds kinds
                  where kinds.slug = stc.classifier_slug
                )
            )
          )
      ) as yes
  ),
  food_categories as (
    select category
    from (
      values

        ('bread-and-bakery'),
        ('eggs'),
        ('honey'),
        ('cheese-and-dairy'),
        ('maple'),
        ('apples-and-fruit'),
        ('vegetables'),
        ('meat-and-turkey'),
        ('pies-and-sweets'),
        ('prepared-foods'),
        ('preserves-and-sauces'),
        ('coffee-and-tea'),
        ('alcohol'),
        ('seafood'),
        ('flour-and-grains'),
        ('nuts-and-snacks'),
        ('beverages'),
        ('spices-and-seasonings'),
        ('oils-and-vinegars')
    ) as food(category)
  ),
  nonfood_categories as (
    select category
    from (
      values

        ('clothing-and-accessories'),
        ('home-and-kitchen'),
        ('art-and-stationery'),
        ('toys-and-kids'),
        ('health-and-wellness'),
        ('services'),
        ('garden-and-outdoor'),
        ('plants-and-flowers'),
        ('body-care'),
        ('candles-and-crafts'),
        ('jewellery-and-accessories'),
        ('other'),
        ('baby'),
        ('gifts-and-sets')
    ) as goods(category)
  ),
  cuisine_tags as (
    select tag
    from (
      values

        ('afghan'),
        ('argentinian'),
        ('belgian'),
        ('bolivian'),
        ('brazilian'),
        ('british'),
        ('cambodian'),
        ('caribbean'),
        ('chinese'),
        ('colombian'),
        ('dutch'),
        ('egyptian'),
        ('eritrean'),
        ('ethiopian'),
        ('filipino'),
        ('french'),
        ('german'),
        ('ghanaian'),
        ('greek'),
        ('guatemalan'),
        ('haitian'),
        ('hungarian'),
        ('indian'),
        ('italian'),
        ('jamaican'),
        ('japanese'),
        ('korean'),
        ('lebanese'),
        ('malaysian'),
        ('mediterranean'),
        ('mexican'),
        ('middle-eastern'),
        ('moroccan'),
        ('nepali'),
        ('nigerian'),
        ('pakistani'),
        ('persian'),
        ('peruvian'),
        ('polish'),
        ('portuguese'),
        ('salvadoran'),
        ('somali'),
        ('spanish'),
        ('sri-lankan'),
        ('syrian'),
        ('taiwanese'),
        ('thai'),
        ('tibetan'),
        ('trinidadian'),
        ('turkish'),
        ('ukrainian'),
        ('venezuelan'),
        ('vietnamese'),
        ('west-african')
    ) as cuisine(tag)
  ),
  cuisine_resolved as (
    select distinct tags.tag
    from cuisine_tags tags
    cross join clock
    where tags.tag = lower(clock.query)
      or replace(tags.tag, '-', ' ') = lower(clock.query)
      or lower(clock.query) = tags.tag || ' food'
      or lower(clock.query) = replace(tags.tag, '-', ' ') || ' food'
      or exists (
        select 1
        from query_parts parts
        where parts.part_kind in ('word', 'term')
          and (
            parts.part_value = tags.tag
            or parts.part_value = replace(tags.tag, '-', ' ')
            or parts.part_value = tags.tag || ' food'
            or parts.part_value = replace(tags.tag, '-', ' ') || ' food'
          )
      )
  ),
  phrases as (
    select clock.query as phrase
    from clock
    union
    select public.fold_search_text(s.canonical) as phrase
    from public.product_synonyms s
    cross join clock
    where public.fold_search_text(s.term) = public.fold_search_text(clock.query)
  ),
  slugs as (
    select distinct trim(both '-' from regexp_replace(public.fold_search_text(phrases.phrase), '[^a-z0-9]+', '-', 'g')) as slug
    from phrases
    where btrim(phrases.phrase) <> ''
  ),
  cats as (
    select distinct s.category
    from public.product_synonyms s
    cross join clock
    where public.fold_search_text(s.term) = public.fold_search_text(clock.query)
      and s.category is not null
      and (
        public.fold_search_text(s.canonical) = public.fold_search_text(s.category)
        or public.fold_search_text(replace(s.category, '-', ' ')) = public.fold_search_text(s.canonical)
        or public.fold_search_text(s.category) = public.fold_search_text(clock.query)
        or public.fold_search_text(replace(s.category, '-', ' ')) = public.fold_search_text(clock.query)
      )
  ),
  seasons as (
    select
      ms.market_id,
      ms.weekday,
      ms.closes_at,
      (
        ms.season_start is null
        or ms.season_end is null
        or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
        or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
        or (
          ms.season_start <= ms.season_end
          and clock.today_md between ms.season_start and ms.season_end
        )
        or (
          ms.season_start > ms.season_end
          and (clock.today_md >= ms.season_start or clock.today_md <= ms.season_end)
        )
      ) as in_season_today,
      (
        clock.day_n is not null
        and (
          ms.season_start is null
          or ms.season_end is null
          or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
          or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
          or (
            ms.season_start <= ms.season_end
            and clock.day_md between ms.season_start and ms.season_end
          )
          or (
            ms.season_start > ms.season_end
            and (clock.day_md >= ms.season_start or clock.day_md <= ms.season_end)
          )
        )
      ) as in_season_day,
      (
        ms.season_start is null
        or ms.season_end is null
        or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
        or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
        or (
          ms.season_start <= ms.season_end
          and to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') between ms.season_start and ms.season_end
        )
        or (
          ms.season_start > ms.season_end
          and (
            to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') >= ms.season_start
            or to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') <= ms.season_end
          )
        )
      ) as in_season_weekday
    from public.market_schedules ms
    cross join clock
  ),
  candidates as (
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    cross join clock
    where to_tsvector('english', public.fold_search_text(vm.name))
          @@ plainto_tsquery('english', public.fold_search_text(clock.query))
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    cross join clock
    where cardinality(clock.patterns) > 0
      and replace(public.fold_search_text(vm.name), '-', ' ') like '%' || clock.needle || '%'
      and public.fold_search_text(vm.name) ~ all (clock.patterns)
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    cross join clock
    where vm.product_category is distinct from 'alcohol'
      and coalesce(btrim(vm.description), '') <> ''
      and (
        to_tsvector('english', public.fold_search_text(vm.description))
        @@ plainto_tsquery('english', public.fold_search_text(clock.query))
        or (
          cardinality(clock.patterns) > 0
          and replace(public.fold_search_text(vm.description), '-', ' ') like '%' || clock.needle || '%'
          and public.fold_search_text(vm.description) ~ all (clock.patterns)
        )
      )
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    cross join phrases
    cross join clock
    where public.fold_search_text(phrases.phrase) <> public.fold_search_text(clock.query)
      and to_tsvector('english', public.fold_search_text(vm.name))
          @@ plainto_tsquery('english', public.fold_search_text(phrases.phrase))
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    where vm.product_slug in (select slugs.slug from slugs)
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    where vm.product_category in (select cats.category from cats)
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    cross join clock
    where strpos(clock.query, ' ') = 0
      and char_length(clock.query) >= 3
      and public.fold_search_text(vm.name) % public.fold_search_text(clock.query)
      and not (select hit from literal)
    union
    select a.menu_id
    from query_parts parts
    join public.search_term_classifiers stc
      on stc.term = parts.part_value
    join public.vendor_menu_classifier_assignments a
      on a.classifier_slug = stc.classifier_slug
    where parts.part_kind = 'term'
    union
    select a.menu_id
    from public.vendor_menu_classifier_assignments a
    join cuisine_resolved cr
      on a.classifier_slug = 'origin.' || cr.tag
    union
    select vm.id
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    where vm.product_category in (select food_categories.category from food_categories)
      and exists (
        select 1
        from cuisine_resolved cr
        where cr.tag = any (coalesce(v.tags, '{}'::text[]))
      )
  ),

  weekend_halls as (
    select distinct seasons.market_id, seasons.weekday
    from seasons
    cross join clock
    where seasons.weekday in (0, 6)
      and seasons.in_season_weekday
  ),
  next_wait as (
    select mv.vendor_id, min((d.day - clock.today_wd + 7) % 7) as wait_days
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    cross join clock
    cross join lateral unnest(mv.days) as d(day)
    where clock.sort_key = 'next'
      and (clock.market_slug is null or m.slug = clock.market_slug)
    group by mv.vendor_id
  ),
  ranked as (
    select
      vm.id as menu_id,
      vm.name as item_name,
      vm.product_category,
      vm.product_slug,
      left(coalesce(vm.description, ''), 280) as description,
      coalesce(vm.dietary, '{}'::text[]) as dietary,
      coalesce(vm.contains_alcohol, false) as contains_alcohol,
      coalesce(pm.can_buy, false) as can_buy,
      case
        when vm.product_category = 'alcohol' then null
        else vm.price_cents
      end as price_cents,
      v.name as vendor_name,
      v.slug as vendor_slug,
      v.id as vendor_id,
      mip.image_url,
      (
        case
          when (select yes from has_terms) then
            case
              when exists (
                select 1
                from query_parts parts
                join public.search_term_classifiers stc
                  on stc.term = parts.part_value
                 and stc.weight = 3
                join public.vendor_menu_classifier_assignments a
                  on a.menu_id = vm.id
                 and a.classifier_slug = stc.classifier_slug
                where parts.part_kind = 'term'
              ) then 1000
              else 0
            end
          when (cardinality(clock.patterns) > 0 and public.fold_search_text(vm.name) ~ all (clock.patterns)) then 1000
          when vm.product_category is distinct from 'alcohol'
            and (cardinality(clock.patterns) > 0 and public.fold_search_text(coalesce(vm.description, '')) ~ all (clock.patterns)) then 500
          else 0
        end
        + case when cardinality(clock.wholes) > 0 and public.fold_search_text(vm.name) ~ all (clock.wholes) then 50 else 0 end
        + case
          when (select yes from has_terms)
            and (cardinality(clock.patterns) > 0 and public.fold_search_text(vm.name) ~ all (clock.patterns))
            and (
              not (select yes from goods_term_query)
              or vm.product_category in (select nonfood_categories.category from nonfood_categories)
              or vm.product_category is null
              or exists (
                select 1
                from query_parts parts
                join public.search_term_classifiers stc
                  on stc.term = parts.part_value
                 and stc.weight = 3
                join public.vendor_menu_classifier_assignments a
                  on a.menu_id = vm.id
                 and a.classifier_slug = stc.classifier_slug
                where parts.part_kind = 'term'
              )
            )
          then 300
          else 0
        end
        + case
          when (select yes from has_terms)
            and vm.product_category is distinct from 'alcohol'
            and not (cardinality(clock.patterns) > 0 and public.fold_search_text(vm.name) ~ all (clock.patterns))
            and (cardinality(clock.patterns) > 0 and public.fold_search_text(coalesce(vm.description, '')) ~ all (clock.patterns))
          then 120
          else 0
        end
        + case
          when vm.product_slug in (select slugs.slug from slugs) then 100
          else 0
        end
        + coalesce((
          select sum(best.weight)::numeric
          from (
            select max(stc.weight) as weight
            from query_parts parts
            join public.search_term_classifiers stc
              on stc.term = parts.part_value
            join public.vendor_menu_classifier_assignments a
              on a.menu_id = vm.id
             and a.classifier_slug = stc.classifier_slug
            where parts.part_kind = 'term'
            group by parts.part_value
          ) best
        ), 0)
        + ts_rank(to_tsvector('english', public.fold_search_text(vm.name)), plainto_tsquery('english', public.fold_search_text(clock.query)))
        + coalesce((
          select max(ts_rank(to_tsvector('english', public.fold_search_text(vm.name)), plainto_tsquery('english', public.fold_search_text(phrases.phrase))))
          from phrases
          where public.fold_search_text(phrases.phrase) <> public.fold_search_text(clock.query)
        ), 0)
        + case
          when strpos(clock.query, ' ') = 0 and char_length(clock.query) >= 3
            then similarity(public.fold_search_text(vm.name), public.fold_search_text(clock.query))
          else 0
        end
        + case
          when vm.product_category in (select cats.category from cats)
            and vm.product_slug not in (select slugs.slug from slugs)
          then 0.05
          else 0
        end
        + case
          when vm.product_category in (select food_categories.category from food_categories)
            and exists (
              select 1
              from public.vendor_menu_classifier_assignments a
              join cuisine_resolved cr
                on a.classifier_slug = 'origin.' || cr.tag
              where a.menu_id = vm.id
            )
          then 2000
          else 0
        end
        + case
          when vm.product_category in (select food_categories.category from food_categories)
            and exists (
              select 1
              from cuisine_resolved cr
              where cr.tag = any (coalesce(v.tags, '{}'::text[]))
            )
            and not exists (
              select 1
              from public.vendor_menu_classifier_assignments a
              join cuisine_resolved cr
                on a.classifier_slug = 'origin.' || cr.tag
              where a.menu_id = vm.id
            )
          then 0.25
          else 0
        end
        + case
          when exists (
            select 1
            from query_parts parts
            where parts.part_kind = 'term'
              and position(' ' in parts.part_value) > 0
          )
          and exists (
            select 1
            from query_parts parts
            join public.search_term_classifiers stc
              on stc.term = parts.part_value
             and stc.weight = 3
            join public.vendor_menu_classifier_assignments a
              on a.menu_id = vm.id
             and a.classifier_slug = stc.classifier_slug
            where parts.part_kind = 'term'
              and position(' ' in parts.part_value) > 0
          )
          then 500
          else 0
        end
        - case
          when vm.product_category is null then 0.01
          else 0
        end
      ) as score
    from candidates cand
    join public.vendor_menus vm
      on vm.id = cand.id
    join public.vendors v
      on v.id = vm.vendor_id
      and v.status = 'published'
    left join public.menu_item_photos mip
      on mip.menu_id = vm.id
    left join public.published_menus pm
      on pm.id = vm.id
    cross join clock
    cross join lateral (
      select
        replace(public.fold_search_text(vm.name), '-', ' ') as name_spaced,
        replace(public.fold_search_text(coalesce(vm.description, '')), '-', ' ') as desc_spaced,
        replace(public.fold_search_text(clock.query), '-', ' ') as query_spaced
    ) folded
    cross join lateral (
      select
        (
          folded.name_spaced
          || ' '
          || folded.desc_spaced
        ) as document_spaced
    ) doc
    cross join lateral (
      select
        (
          (cardinality(clock.patterns) > 0 and folded.name_spaced ~ all (clock.patterns))
          or to_tsvector('english', public.fold_search_text(vm.name))
            @@ plainto_tsquery('english', public.fold_search_text(clock.query))
          or (
            vm.product_category is distinct from 'alcohol'
            and coalesce(vm.description, '') <> ''
            and (
              (cardinality(clock.patterns) > 0 and folded.desc_spaced ~ all (clock.patterns))
              or to_tsvector('english', public.fold_search_text(vm.description))
                @@ plainto_tsquery('english', public.fold_search_text(clock.query))
            )
          )
        ) as plain,
        (
          (select yes from has_terms)
          and not exists (
            select 1
            from query_parts term_part
            where term_part.part_kind = 'term'
              and not exists (
                select 1
                from public.search_term_classifiers stc
                join public.vendor_menu_classifier_assignments a
                  on a.classifier_slug = stc.classifier_slug
                 and a.menu_id = vm.id
                where stc.term = term_part.part_value
              )
          )
          and not exists (
            select 1
            from query_parts term_part
            where term_part.part_kind = 'term'
              and term_part.part_value in (select phrase_bound_terms.term from phrase_bound_terms)
              and position(
                replace(public.fold_search_text(term_part.part_value), '-', ' ')
                in doc.document_spaced
              ) = 0
          )
          and not exists (
            select 1
            from query_parts word_part
            where word_part.part_kind = 'word'
              and doc.document_spaced !~ ('(^|[^a-z0-9])' || public.fold_search_text(word_part.part_value))
          )
        ) as classified,
        (
          vm.product_slug in (select slugs.slug from slugs)
          or vm.product_category in (select cats.category from cats)
          or to_tsvector('english', public.fold_search_text(vm.name)) @@ plainto_tsquery('english', public.fold_search_text(clock.query))
          or (cardinality(clock.patterns) > 0 and folded.name_spaced ~ all (clock.patterns))
          or (
            vm.product_category is distinct from 'alcohol'
            and coalesce(vm.description, '') <> ''
            and (
              to_tsvector('english', public.fold_search_text(vm.description))
                @@ plainto_tsquery('english', public.fold_search_text(clock.query))
              or (cardinality(clock.patterns) > 0 and folded.desc_spaced ~ all (clock.patterns))
            )
          )
          or exists (
            select 1
            from phrases
            where public.fold_search_text(phrases.phrase) <> public.fold_search_text(clock.query)
              and to_tsvector('english', public.fold_search_text(vm.name)) @@ plainto_tsquery('english', public.fold_search_text(phrases.phrase))
          )
          or (
            strpos(clock.query, ' ') = 0
            and char_length(clock.query) >= 3
            and public.fold_search_text(vm.name) % public.fold_search_text(clock.query)
      and not (select hit from literal)
            and similarity(public.fold_search_text(vm.name), public.fold_search_text(clock.query)) >= 0.45
          )
        ) as existing,
        (
          vm.product_category in (select food_categories.category from food_categories)
          and exists (select 1 from cuisine_resolved)
          and (
            exists (
              select 1
              from public.vendor_menu_classifier_assignments a
              join cuisine_resolved cr
                on a.classifier_slug = 'origin.' || cr.tag
              where a.menu_id = vm.id
            )
            or exists (
              select 1
              from cuisine_resolved cr
              where cr.tag = any (coalesce(v.tags, '{}'::text[]))
            )
          )
          and (
            exists (
              select 1
              from cuisine_resolved cr
              where lower(clock.query) = cr.tag
                or lower(clock.query) = replace(cr.tag, '-', ' ')
                or lower(clock.query) = cr.tag || ' food'
                or lower(clock.query) = replace(cr.tag, '-', ' ') || ' food'
            )
            or not exists (
              select 1
              from query_parts word_part
              where word_part.part_kind = 'word'
                and public.fold_search_text(vm.name) !~ ('(^|[^a-z0-9])' || public.fold_search_text(word_part.part_value))
                and not exists (
                  select 1
                  from cuisine_resolved cr
                  where word_part.part_value = cr.tag
                    or word_part.part_value = replace(cr.tag, '-', ' ')
                    or (
                      word_part.part_value = 'food'
                      and (
                        lower(clock.query) = cr.tag || ' food'
                        or lower(clock.query) = replace(cr.tag, '-', ' ') || ' food'
                      )
                    )
                )
            )
          )
          and not exists (
            select 1
            from query_parts term_part
            where term_part.part_kind = 'term'
              and not exists (
                select 1
                from cuisine_resolved cr
                where term_part.part_value = cr.tag
                  or term_part.part_value = replace(cr.tag, '-', ' ')
                  or term_part.part_value = cr.tag || ' food'
                  or term_part.part_value = replace(cr.tag, '-', ' ') || ' food'
              )
              and not exists (
                select 1
                from public.search_term_classifiers stc
                join public.vendor_menu_classifier_assignments a
                  on a.classifier_slug = stc.classifier_slug
                 and a.menu_id = vm.id
                where stc.term = term_part.part_value
              )
          )
        ) as cuisine
    ) match
    where (
      (
        (
          (not (select yes from has_terms) and match.existing)
          or ((select yes from has_terms) and (match.classified or match.existing))
        )
        and (
          not (select yes from goods_term_query)
          or match.classified
          or vm.product_category in (select nonfood_categories.category from nonfood_categories)
          or (
            vm.product_category is null
            and match.existing
          )
        )
      )
      or match.cuisine
    )
      and (
        (
          vm.product_category = 'pet-food'
          and (select pet_query.allow from pet_query)
        )
        or (
          vm.product_category = 'baby'
          and (select baby_query.allow from baby_query)
        )
        or (
          vm.product_category = 'alcohol'
          and (select alcohol_query.allow from alcohol_query)
        )
        or (
          vm.product_category is distinct from 'pet-food'
          and vm.product_category is distinct from 'baby'
          and vm.product_category is distinct from 'alcohol'
          and (
            match.classified
            or match.plain
            or (select nonfood.allow from nonfood)
            or vm.product_category in (
              'bread-and-bakery',
              'eggs',
              'honey',
              'cheese-and-dairy',
              'maple',
              'apples-and-fruit',
              'vegetables',
              'meat-and-turkey',
              'pies-and-sweets',
              'prepared-foods',
              'preserves-and-sauces',
              'coffee-and-tea',
              'seafood',
              'flour-and-grains',
              'nuts-and-snacks',
              'beverages',
              'spices-and-seasonings',
              'oils-and-vinegars',
              'clothing-and-accessories',
              'home-and-kitchen',
              'art-and-stationery',
              'toys-and-kids',
              'health-and-wellness',
              'services',
              'garden-and-outdoor',
              'gifts-and-sets'
            )
            or (
              vm.product_category is null
              and match.existing
            )
          )
        )
      )
      and (clock.category is null or vm.product_category = clock.category)
      and (clock.kind is null or position(lower(clock.kind) in lower(vm.name)) > 0)
      and (not clock.want_price or (vm.price_cents is not null and vm.product_category is distinct from 'alcohol' and coalesce(vm.contains_alcohol, false) = false))
      and (clock.price_min is null or (vm.price_cents is not null and vm.product_category is distinct from 'alcohol' and vm.price_cents >= clock.price_min))
      and (clock.price_max is null or (vm.price_cents is not null and vm.product_category is distinct from 'alcohol' and vm.price_cents <= clock.price_max))
      and (not clock.want_photo or mip.image_url is not null)
      and (cardinality(clock.diet) = 0 or coalesce(vm.dietary, '{}'::text[]) @> clock.diet)
      and (not clock.want_pickup or coalesce(pm.can_buy, false))
      and (not clock.want_sold or not coalesce(pm.can_buy, false))
      and (
        not clock.want_weekend
        or exists (
          select 1 from public.market_vendors mv
          join public.markets m on m.id = mv.market_id and m.status = 'published'
          join weekend_halls
            on weekend_halls.market_id = m.id
           and weekend_halls.weekday = any (mv.days)
          where mv.vendor_id = v.id
            and (clock.market_slug is null or m.slug = clock.market_slug)
        )
      )
      and (
        exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
            and m.status = 'published'
          where mv.vendor_id = v.id
            and (clock.market_slug is null or m.slug = clock.market_slug)
        )
        or (
          clock.market_slug is null
          and v.slug in (select unaffiliated.slug from unaffiliated)
        )
      )
      and (
        not clock.want_open
        or exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
            and m.status = 'published'
          join seasons
            on seasons.market_id = m.id
            and seasons.weekday = clock.today_wd
            and seasons.in_season_today
            and (
              extract(hour from seasons.closes_at)::integer * 60
              + extract(minute from seasons.closes_at)::integer
            ) >= clock.now_min
          where mv.vendor_id = v.id
            and clock.today_wd = any (mv.days)
            and (clock.market_slug is null or m.slug = clock.market_slug)
        )
      )
      and (
        clock.day_n is null
        or exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
            and m.status = 'published'
          join seasons
            on seasons.market_id = m.id
            and seasons.weekday = clock.day_n
            and seasons.in_season_day
          where mv.vendor_id = v.id
            and clock.day_n = any (mv.days)
            and (clock.market_slug is null or m.slug = clock.market_slug)
        )
      )
  ),
  vendor_spread as (
    select
      ranked.*,
      row_number() over (
        partition by ranked.vendor_id
        order by ranked.score desc, ranked.item_name, ranked.menu_id
      ) as vendor_rank
    from ranked
  )
  select
    ranked.menu_id,
    ranked.item_name,
    ranked.product_category,
    ranked.product_slug,
    ranked.price_cents,
    ranked.vendor_name,
    ranked.vendor_slug,
    (
      select coalesce(jsonb_agg(hall.obj order by hall.obj->>'name'), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'name', m.name,
          'slug', m.slug,
          'days', to_jsonb(mv.days),
          'stall', mv.stall
        ) as obj
        from public.market_vendors mv
        join public.markets m
          on m.id = mv.market_id
          and m.status = 'published'
        where mv.vendor_id = ranked.vendor_id
      ) as hall
    ) as markets,
    exists (
      select 1
      from public.market_vendors mv
      join public.markets m
        on m.id = mv.market_id
        and m.status = 'published'
      join seasons
        on seasons.market_id = m.id
        and seasons.weekday = clock.today_wd
        and seasons.in_season_today
        and (
          extract(hour from seasons.closes_at)::integer * 60
          + extract(minute from seasons.closes_at)::integer
        ) >= clock.now_min
      where mv.vendor_id = ranked.vendor_id
        and clock.today_wd = any (mv.days)
        and (clock.market_slug is null or m.slug = clock.market_slug)
    ) as selling_today,
    ranked.image_url,
    ranked.description,
    ranked.dietary,
    ranked.can_buy,
    ranked.contains_alcohol,
    (select count(*)::integer from vendor_spread) as total_count
  from vendor_spread as ranked
  cross join clock
  left join next_wait on next_wait.vendor_id = ranked.vendor_id
  -- One point per earlier hit from the same vendor. Name and classifier
  -- bonuses are at least 3, so a clearly better match still leads, and a
  -- vendor's repeats fall behind other vendors in the same score band.
  order by
    case when clock.sort_key = 'match' then ranked.score - (ranked.vendor_rank - 1) end desc nulls last,
    case when clock.sort_key = 'match' then ranked.score end desc nulls last,
    case when clock.sort_key = 'name' then ranked.item_name end asc nulls last,
    case when clock.sort_key = 'low' then ranked.price_cents end asc nulls last,
    case when clock.sort_key = 'high' then ranked.price_cents end desc nulls last,
    case when clock.sort_key = 'next' then next_wait.wait_days end asc nulls last,
    ranked.vendor_name,
    ranked.item_name,
    ranked.menu_id
  offset (select clock.off_n from clock)
  limit (select clock.lim_n from clock);
    return;
  end if;


  if not coalesce(open_today, false)
     and not coalesce(p_weekend, false)
     and (day is null or day < 0 or day > 6)
     and coalesce(p_sort, 'match') <> 'next' then
  return query
  with input as (
    select
      nullif(btrim(coalesce(market_slug, '')), '') as market_slug,
      case when day between 0 and 6 then day else null end as day_n,
      coalesce(open_today, false) as want_open,
      coalesce(p_weekend, false) as want_weekend,
      nullif(btrim(coalesce(p_category, '')), '') as category,
      case when p_price_min is null or p_price_min < 0 then null else p_price_min end as p_price_min,
      case when p_price_max is null or p_price_max < 0 then null else p_price_max end as p_price_max,
      coalesce(p_diet, '{}'::text[]) as diet,
      coalesce(p_has_price, false) as want_price,
      coalesce(p_has_photo, false) as want_photo,
      coalesce(p_pickup, false) as want_pickup,
      coalesce(p_sold, false) as want_sold,
      nullif(left(btrim(coalesce(p_kind, '')), 40), '') as kind,
      case when p_sort in ('match', 'next', 'low', 'high', 'name') then p_sort else 'match' end as sort_key,
      least(greatest(coalesce(lim, 40), 1), 40) as lim_n,
      least(greatest(coalesce(off, 0), 0), 160) as off_n,
      (timezone('America/Toronto', now()))::date as today
  ),
  clock as (
    select input.*, extract(dow from input.today)::integer as today_wd
    from input
  ),
  filtered as (
    select
      vm.id as menu_id,
      vm.name as item_name,
      vm.product_category,
      vm.product_slug,
      case
        when vm.product_category = 'alcohol' or coalesce(vm.contains_alcohol, false) then null
        else vm.price_cents
      end as price_cents,
      v.name as vendor_name,
      v.slug as vendor_slug,
      v.id as vendor_id,
      mip.image_url,
      left(coalesce(vm.description, ''), 280) as description,
      coalesce(vm.dietary, '{}'::text[]) as dietary,
      coalesce(pm.can_buy, false) as can_buy,
      coalesce(vm.contains_alcohol, false) as contains_alcohol
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    left join public.menu_item_photos mip
      on mip.menu_id = vm.id
    left join public.published_menus pm
      on pm.id = vm.id
    cross join clock
    where (clock.category is null or vm.product_category = clock.category)
      and (
        clock.kind is null
        or position(lower(clock.kind) in lower(vm.name)) > 0
      )
      and (
        not clock.want_price
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and coalesce(vm.contains_alcohol, false) = false
        )
      )
      and (
        clock.p_price_min is null
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and vm.price_cents >= clock.p_price_min
        )
      )
      and (
        clock.p_price_max is null
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and vm.price_cents <= clock.p_price_max
        )
      )
      and (not clock.want_photo or mip.image_url is not null)
      and (cardinality(clock.diet) = 0 or coalesce(vm.dietary, '{}'::text[]) @> clock.diet)
      and (not clock.want_pickup or coalesce(pm.can_buy, false))
      and (not clock.want_sold or not coalesce(pm.can_buy, false))
      and (
        exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
           and m.status = 'published'
          where mv.vendor_id = v.id
            and (clock.market_slug is null or m.slug = clock.market_slug)
            and (clock.day_n is null or clock.day_n = any (mv.days))
            and (not clock.want_weekend or 0 = any (mv.days) or 6 = any (mv.days))
            and (not clock.want_open or clock.today_wd = any (mv.days))
        )
        or (
          clock.market_slug is null
          and clock.day_n is null
          and not clock.want_weekend
          and not clock.want_open
          and v.slug in (
            'broken-stone-winery',
            'lovell-springs-trout-farm',
            'matz-fruit-barn',
            'trail-estate-winery',
            'trillium-organic-farm'
          )
        )
      )
  ),
  spread as (
    select
      filtered.*,
      row_number() over (
        partition by filtered.vendor_id
        order by (filtered.image_url is not null) desc, filtered.price_cents nulls last, filtered.item_name, filtered.menu_id
      ) as vendor_rank
    from filtered
  )
  select
    spread.menu_id,
    spread.item_name,
    spread.product_category,
    spread.product_slug,
    spread.price_cents,
    spread.vendor_name,
    spread.vendor_slug,
    (
      select coalesce(jsonb_agg(hall.obj order by hall.obj->>'name'), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'name', m.name,
          'slug', m.slug,
          'days', to_jsonb(mv.days),
          'stall', mv.stall
        ) as obj
        from public.market_vendors mv
        join public.markets m
          on m.id = mv.market_id
         and m.status = 'published'
        where mv.vendor_id = spread.vendor_id
      ) as hall
    ) as markets,
    exists (
      select 1
      from public.market_vendors mv
      join public.markets m
        on m.id = mv.market_id
       and m.status = 'published'
      where mv.vendor_id = spread.vendor_id
        and clock.today_wd = any (mv.days)
        and (clock.market_slug is null or m.slug = clock.market_slug)
    ) as selling_today,
    spread.image_url,
    spread.description,
    spread.dietary,
    spread.can_buy,
    spread.contains_alcohol,
    (select count(*)::integer from filtered) as total_count
  from spread
  cross join clock
  order by
    case when clock.sort_key = 'match' then spread.vendor_rank end asc nulls last,
    case when clock.sort_key = 'name' then spread.item_name end asc nulls last,
    case when clock.sort_key = 'low' then spread.price_cents end asc nulls last,
    case when clock.sort_key = 'high' then spread.price_cents end desc nulls last,
    spread.item_name,
    spread.menu_id
  offset (select clock.off_n from clock)
  limit (select clock.lim_n from clock);

    return;
  end if;

  return query
  with input as (
    select
      nullif(btrim(coalesce(market_slug, '')), '') as market_slug,
      case when day between 0 and 6 then day else null end as day_n,
      coalesce(open_today, false) as want_open,
      coalesce(p_weekend, false) as want_weekend,
      nullif(btrim(coalesce(p_category, '')), '') as category,
      case when p_price_min is null or p_price_min < 0 then null else p_price_min end as p_price_min,
      case when p_price_max is null or p_price_max < 0 then null else p_price_max end as p_price_max,
      coalesce(p_diet, '{}'::text[]) as diet,
      coalesce(p_has_price, false) as want_price,
      coalesce(p_has_photo, false) as want_photo,
      coalesce(p_pickup, false) as want_pickup,
      coalesce(p_sold, false) as want_sold,
      nullif(left(btrim(coalesce(p_kind, '')), 40), '') as kind,
      case when p_sort in ('match', 'next', 'low', 'high', 'name') then p_sort else 'match' end as sort_key,
      least(greatest(coalesce(lim, 40), 1), 40) as lim_n,
      least(greatest(coalesce(off, 0), 0), 160) as off_n,
      (timezone('America/Toronto', now()))::date as today
  ),
  clock as (
    select
      input.*,
      extract(dow from input.today)::integer as today_wd,
      (
        extract(hour from timezone('America/Toronto', now()))::integer * 60
        + extract(minute from timezone('America/Toronto', now()))::integer
      ) as now_min,
      to_char(input.today, 'MM-DD') as today_md,
      case
        when input.day_n is null then null
        else input.today + ((input.day_n - extract(dow from input.today)::integer + 7) % 7)
      end as day_date
    from input
  ),
  seasons as (
    select
      ms.market_id,
      ms.weekday,
      ms.closes_at,
      (
        ms.season_start is null
        or ms.season_end is null
        or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
        or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
        or (
          ms.season_start <= ms.season_end
          and clock.today_md between ms.season_start and ms.season_end
        )
        or (
          ms.season_start > ms.season_end
          and (clock.today_md >= ms.season_start or clock.today_md <= ms.season_end)
        )
      ) as in_season_today,
      (
        clock.day_n is not null
        and (
          ms.season_start is null
          or ms.season_end is null
          or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
          or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
          or (
            ms.season_start <= ms.season_end
            and to_char(clock.day_date, 'MM-DD') between ms.season_start and ms.season_end
          )
          or (
            ms.season_start > ms.season_end
            and (to_char(clock.day_date, 'MM-DD') >= ms.season_start or to_char(clock.day_date, 'MM-DD') <= ms.season_end)
          )
        )
      ) as in_season_day,
      (
        ms.season_start is null
        or ms.season_end is null
        or ms.season_start !~ '^[0-9]{2}-[0-9]{2}$'
        or ms.season_end !~ '^[0-9]{2}-[0-9]{2}$'
        or (
          ms.season_start <= ms.season_end
          and to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') between ms.season_start and ms.season_end
        )
        or (
          ms.season_start > ms.season_end
          and (
            to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') >= ms.season_start
            or to_char(clock.today + ((ms.weekday - clock.today_wd + 7) % 7), 'MM-DD') <= ms.season_end
          )
        )
      ) as in_season_weekday
    from public.market_schedules ms
    cross join clock
    where clock.want_open or clock.want_weekend or clock.day_n is not null
  ),

  open_halls as (
    select distinct seasons.market_id
    from seasons
    cross join clock
    where seasons.weekday = clock.today_wd
      and seasons.in_season_today
      and (
        extract(hour from seasons.closes_at)::integer * 60
        + extract(minute from seasons.closes_at)::integer
      ) >= clock.now_min
  ),
  weekend_halls as (
    select distinct seasons.market_id, seasons.weekday
    from seasons
    cross join clock
    where seasons.weekday in (0, 6)
      and seasons.in_season_weekday
      and (
        seasons.weekday <> clock.today_wd
        or (
          extract(hour from seasons.closes_at)::integer * 60
          + extract(minute from seasons.closes_at)::integer
        ) >= clock.now_min
      )
  ),
  day_halls as (
    select distinct seasons.market_id
    from seasons
    cross join clock
    where clock.day_n is not null
      and seasons.weekday = clock.day_n
      and seasons.in_season_day
  ),
  weekend_vendors as (
    select distinct mv.vendor_id
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    join weekend_halls
      on weekend_halls.market_id = m.id
     and weekend_halls.weekday = any (mv.days)
    cross join clock
    where clock.want_weekend
      and (clock.market_slug is null or m.slug = clock.market_slug)
  ),
  open_vendors as (
    select distinct mv.vendor_id
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    join open_halls on open_halls.market_id = m.id
    cross join clock
    where clock.want_open
      and clock.today_wd = any (mv.days)
      and (clock.market_slug is null or m.slug = clock.market_slug)
  ),
  day_vendors as (
    select distinct mv.vendor_id
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    join day_halls on day_halls.market_id = m.id
    cross join clock
    where clock.day_n is not null
      and clock.day_n = any (mv.days)
      and (clock.market_slug is null or m.slug = clock.market_slug)
  ),
  next_wait as (
    select mv.vendor_id, min((d.day - clock.today_wd + 7) % 7) as wait_days
    from public.market_vendors mv
    join public.markets m
      on m.id = mv.market_id
     and m.status = 'published'
    cross join clock
    cross join lateral unnest(mv.days) as d(day)
    where clock.sort_key = 'next'
      and (clock.market_slug is null or m.slug = clock.market_slug)
    group by mv.vendor_id
  ),
  filtered as (
    select
      vm.id as menu_id,
      vm.name as item_name,
      vm.product_category,
      vm.product_slug,
      case
        when vm.product_category = 'alcohol' or coalesce(vm.contains_alcohol, false) then null
        else vm.price_cents
      end as price_cents,
      v.name as vendor_name,
      v.slug as vendor_slug,
      v.id as vendor_id,
      mip.image_url,
      left(coalesce(vm.description, ''), 280) as description,
      coalesce(vm.dietary, '{}'::text[]) as dietary,
      coalesce(pm.can_buy, false) as can_buy,
      coalesce(vm.contains_alcohol, false) as contains_alcohol
    from public.vendor_menus vm
    join public.vendors v
      on v.id = vm.vendor_id
     and v.status = 'published'
    left join public.menu_item_photos mip
      on mip.menu_id = vm.id
    left join public.published_menus pm
      on pm.id = vm.id
    cross join clock
    where (clock.category is null or vm.product_category = clock.category)
      and (
        clock.kind is null
        or position(lower(clock.kind) in lower(vm.name)) > 0
      )
      and (
        not clock.want_price
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and coalesce(vm.contains_alcohol, false) = false
        )
      )
      and (
        clock.p_price_min is null
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and vm.price_cents >= clock.p_price_min
        )
      )
      and (
        clock.p_price_max is null
        or (
          vm.price_cents is not null
          and vm.product_category is distinct from 'alcohol'
          and vm.price_cents <= clock.p_price_max
        )
      )
      and (not clock.want_photo or mip.image_url is not null)
      and (cardinality(clock.diet) = 0 or coalesce(vm.dietary, '{}'::text[]) @> clock.diet)
      and (not clock.want_pickup or coalesce(pm.can_buy, false))
      and (not clock.want_sold or not coalesce(pm.can_buy, false))
      and (
        exists (
          select 1
          from public.market_vendors mv
          join public.markets m
            on m.id = mv.market_id
           and m.status = 'published'
          where mv.vendor_id = v.id
            and (clock.market_slug is null or m.slug = clock.market_slug)
            and (clock.day_n is null or v.id in (select day_vendors.vendor_id from day_vendors))
            and (not clock.want_weekend or v.id in (select weekend_vendors.vendor_id from weekend_vendors))
            and (not clock.want_open or v.id in (select open_vendors.vendor_id from open_vendors))
        )
        or (
          clock.market_slug is null
          and clock.day_n is null
          and not clock.want_weekend
          and not clock.want_open
          and v.slug in (
            'broken-stone-winery',
            'lovell-springs-trout-farm',
            'matz-fruit-barn',
            'trail-estate-winery',
            'trillium-organic-farm'
          )
        )
      )
  ),
  spread as (
    select
      filtered.*,
      row_number() over (
        partition by filtered.vendor_id
        order by (filtered.image_url is not null) desc, filtered.price_cents nulls last, filtered.item_name, filtered.menu_id
      ) as vendor_rank
    from filtered
  )
  select
    spread.menu_id,
    spread.item_name,
    spread.product_category,
    spread.product_slug,
    spread.price_cents,
    spread.vendor_name,
    spread.vendor_slug,
    (
      select coalesce(jsonb_agg(hall.obj order by hall.obj->>'name'), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'name', m.name,
          'slug', m.slug,
          'days', to_jsonb(mv.days),
          'stall', mv.stall
        ) as obj
        from public.market_vendors mv
        join public.markets m
          on m.id = mv.market_id
         and m.status = 'published'
        where mv.vendor_id = spread.vendor_id
      ) as hall
    ) as markets,
    exists (
      select 1
      from public.market_vendors mv
      join public.markets m
        on m.id = mv.market_id
       and m.status = 'published'
      where mv.vendor_id = spread.vendor_id
        and clock.today_wd = any (mv.days)
        and (clock.market_slug is null or m.slug = clock.market_slug)
    ) as selling_today,
    spread.image_url,
    spread.description,
    spread.dietary,
    spread.can_buy,
    spread.contains_alcohol,
    (select count(*)::integer from filtered) as total_count
  from spread
  cross join clock
  left join next_wait on next_wait.vendor_id = spread.vendor_id
  order by
    case when clock.sort_key = 'match' then spread.vendor_rank end asc nulls last,
    case when clock.sort_key = 'name' then spread.item_name end asc nulls last,
    case when clock.sort_key = 'low' then spread.price_cents end asc nulls last,
    case when clock.sort_key = 'high' then spread.price_cents end desc nulls last,
    case when clock.sort_key = 'next' then next_wait.wait_days end asc nulls last,
    spread.item_name,
    spread.menu_id
  offset (select clock.off_n from clock)
  limit (select clock.lim_n from clock);

end;
$fn$;

revoke all on function public.list_products(
  text, boolean, text, integer, integer, integer, text, boolean, integer, integer, text[], boolean, boolean, boolean, boolean, text, text
) from public, anon, authenticated;
grant execute on function public.list_products(
  text, boolean, text, integer, integer, integer, text, boolean, integer, integer, text[], boolean, boolean, boolean, boolean, text, text
) to service_role;

notify pgrst, 'reload schema';
