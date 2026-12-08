-- Fill blank published fee, contact, requirement, deadline, and market-date
-- fields out of research notes already stored on each opening.
-- A single published price is stored in cents. A range, a starting
-- price, a per-square-foot rate, or two prices stay as words only.
-- Nothing here is guessed. A listing phone stays off the organizer
-- phone. Deadline basis is set only when this row already has closes_on.
-- A later run fills only columns that are still empty, so a newer seeder value stays.

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'events@ajax.ca'),
  requirements = coalesce(requirements, '$2 million liability insurance, naming the Town, or the Town''s event insurance.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['insurance'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2027-02-15'),
  event_venue = coalesce(event_venue, 'Audley Recreation Centre')
where source_key = 'ajax-winterfest:2027:town-of-ajax';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$250 for an indoor 8 by 8 space'),
  fee_amount_cents = coalesce(fee_amount_cents, 25000),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  requirements = coalesce(requirements, 'Applications are juried.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2027-02-05'),
  event_ends_on = coalesce(event_ends_on, date '2027-02-06'),
  event_venue = coalesce(event_venue, 'Ancaster Fairgrounds')
where source_key = 'ancaster-winter-market:2027-artisan:ace';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$293 for an indoor 8 by 8 space'),
  fee_amount_cents = coalesce(fee_amount_cents, 29300),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  requirements = coalesce(requirements, 'Food is prepared in an inspected facility. Liability insurance names the organizer.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['food-permit', 'insurance'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2027-02-05'),
  event_ends_on = coalesce(event_ends_on, date '2027-02-06'),
  event_venue = coalesce(event_venue, 'Ancaster Fairgrounds')
where source_key = 'ancaster-winter-market:2027-food-drink:ace';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@angasfarm.ca'),
  organizer_phone = coalesce(organizer_phone, '416-839-2111')
where source_key = 'angas-winter-market:rolling:vendor-application';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@barriefarmersmarket.ca'),
  requirements = coalesce(requirements, 'Primary producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'barrie:2027:primary-producers';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths from $480 to $1,060'),
  requirements = coalesce(requirements, 'Juried. You design and make the work.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried', 'producer-only'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-06-19'),
  event_ends_on = coalesce(event_ends_on, date '2027-06-20'),
  event_venue = coalesce(event_venue, 'Kew Gardens')
where source_key = 'beaches-arts-and-crafts-show:2027:signatures';

update public.market_opportunities set
  event_starts_on = coalesce(event_starts_on, date '2027-06-05'),
  event_ends_on = coalesce(event_ends_on, date '2027-10-09')
where source_key = 'bracebridge-farmers-market:2027:google-form';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths $150, $200, or $250 plus tax'),
  organizer_email = coalesce(organizer_email, 'jackie@theartisanbazaar.ca'),
  organizer_phone = coalesce(organizer_phone, '905 516-9678'),
  requirements = coalesce(requirements, 'Juried. The maker attends with handmade work.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried', 'producer-only'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-05-08'),
  event_venue = coalesce(event_venue, 'Ancaster Fairgrounds')
where source_key = 'christmas-in-ancaster-craft-show:2027-spring:artisan-bazaar';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths $150, $200, or $250 plus tax'),
  organizer_email = coalesce(organizer_email, 'jackie@theartisanbazaar.ca'),
  organizer_phone = coalesce(organizer_phone, '905 516-9678'),
  requirements = coalesce(requirements, 'Juried. The maker attends with handmade work.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried', 'producer-only'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-03-26'),
  event_venue = coalesce(event_venue, 'Burlington Holiday Inn')
where source_key = 'christmas-in-burlington-craft-show:2027-spring:artisan-bazaar';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$525 + HST for 14 weeks, or $270 + HST for 6 weeks'),
  organizer_email = coalesce(organizer_email, 'sales@connon.ca'),
  organizer_phone = coalesce(organizer_phone, '905-689-7433'),
  requirements = coalesce(requirements, 'Food must come from a commercial kitchen.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['food-permit'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2027-01-09'),
  event_ends_on = coalesce(event_ends_on, date '2027-04-10')
where source_key in (
  'connon-nurseries-makers-market-newmarket:2027-winter:connon',
  'connon-nurseries-makers-market-waterdown:2027-winter:connon'
);

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$150 per day. Multi-date discounts are also published.'),
  organizer_email = coalesce(organizer_email, 'shoppingitlocal@gmail.com'),
  organizer_phone = coalesce(organizer_phone, '647.448.9029'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2026-12-12'),
  event_ends_on = coalesce(event_ends_on, date '2026-12-13'),
  event_venue = coalesce(event_venue, 'Club Carib, Oshawa')
where source_key = 'durham-region-holiday-pop-up-marketplace:2026:shoppingitlocal';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths $40 to $175 plus 13% HST'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-04-17'),
  event_venue = coalesce(event_venue, 'Ground Control')
where source_key = 'gothic-garden-market-toronto:2027:tdam';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Standard frontage $26.40 per square foot per year, premium $29.65, plus HST'),
  organizer_email = coalesce(organizer_email, 'farmers.market@hamilton.ca')
where source_key = 'hamilton-farmers-market:rolling:annual-stall';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Fridays $50 or Saturdays $70, plus HST'),
  organizer_email = coalesce(organizer_email, 'farmers.market@hamilton.ca')
where source_key = 'hamilton-farmers-market:rolling:local-showcase';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$312 + HST for a 10 by 10 booth per weekend, or $624 + HST for a 10 by 20'),
  organizer_email = coalesce(organizer_email, 'apply@handmademarket.ca'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end)
where source_key = 'holiday-handmade-market-niagara-falls:2027:handmademarket';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'vendors@creativehub1352.ca'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-05-30'),
  event_ends_on = coalesce(event_ends_on, date '2027-10-31'),
  event_venue = coalesce(event_venue, 'Small Arms Inspection Building')
where source_key = 'lakeview-farmers-market:2027:early-bird-farm';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$185 for an indoor 10 by 10 space'),
  fee_amount_cents = coalesce(fee_amount_cents, 18500),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  requirements = coalesce(requirements, 'Desserts are made in an inspected facility.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['food-permit'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2027-03-06')
where source_key = 'london-winter-market:2027-bakers:ace';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$160 for an indoor 10 by 10 space'),
  fee_amount_cents = coalesce(fee_amount_cents, 16000),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  event_starts_on = coalesce(event_starts_on, date '2027-03-06')
where source_key = 'london-winter-market:2027-marketplace:ace';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$40 per spot'),
  fee_amount_cents = coalesce(fee_amount_cents, 4000),
  fee_unit = coalesce(fee_unit, 'per-table'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-12-04'),
  event_ends_on = coalesce(event_ends_on, date '2027-12-18')
where source_key = 'made-by-me-market-peterborough:2027:weebly';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths from $620 to $1,785 plus tax'),
  organizer_email = coalesce(organizer_email, 'debra@homefortheholidays.ca'),
  requirements = coalesce(requirements, 'Juried.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-11-19'),
  event_ends_on = coalesce(event_ends_on, date '2027-11-21')
where source_key = 'markham-home-for-the-holidays:2027:exhibitor-pdf';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@memorialcentremarket.ca')
where source_key = 'memorial-centre-farmers-market:rolling:google-form';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths $40 to $200'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-02-13'),
  event_venue = coalesce(event_venue, 'Ground Control')
where source_key = 'my-bloody-valentine-market-toronto:2027:tdam';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$55 for the booth'),
  fee_amount_cents = coalesce(fee_amount_cents, 5500),
  fee_unit = coalesce(fee_unit, 'per-table'),
  organizer_email = coalesce(organizer_email, 'holistichub.hamont@gmail.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-01-23'),
  event_venue = coalesce(event_venue, 'Cotton Factory')
where source_key = 'need-to-nourish-midseason-market-hamilton:2027:google-form';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@newmarketfarmersmarket.com'),
  requirements = coalesce(requirements, 'Farm and food vendors.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'newmarket-main-street-farmers-market:2027:interest-form';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths $40 to $175 plus 13% HST'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-12-04'),
  event_venue = coalesce(event_venue, 'Ground Control')
where source_key = 'northern-noir-market:2027-merry-creepmas:tdam';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'apply@oneofakindshow.com'),
  requirements = coalesce(requirements, 'Juried.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-04-01'),
  event_ends_on = coalesce(event_ends_on, date '2027-04-04'),
  event_venue = coalesce(event_venue, 'Enercare Centre')
where source_key = 'one-of-a-kind-christmas-show:2027-spring:ooak';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'applications@orilliafairgroundsfarmersmarket.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end)
where source_key = 'orillia-fairgrounds-farmers-market:2026-holiday:fairgrounds';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$360 or $380 for the season, or $35 a day'),
  organizer_email = coalesce(organizer_email, 'marketmanager@orillia.ca'),
  organizer_phone = coalesce(organizer_phone, '705-238-7955'),
  event_starts_on = coalesce(event_starts_on, date '2027-01-09'),
  event_ends_on = coalesce(event_ends_on, date '2027-05-17')
where source_key = 'orillia-farmers-market:2027-winter:orillia';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '2026 full season 10 by 10 is $877.35, or $53.45 a day. Prices include HST.'),
  requirements = coalesce(requirements, 'Agricultural producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'ottawa-farmers-market-barrhaven:rolling:ofm-agricultural';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '2026 indoor full season $797.33 or $78.49 a day. Outdoor full season $1,596.44 or $86.54 a day. Prices include HST.'),
  requirements = coalesce(requirements, 'Agricultural producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'ottawa-farmers-market-lansdowne:rolling:ofm-agricultural';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '2026 full season 10 by 10 is $1,220.40, or $78.49 a day. Prices include HST.'),
  requirements = coalesce(requirements, 'Agricultural producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'ottawa-farmers-market-main-street:rolling:ofm-agricultural';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '2026 full season 10 by 10 is $1,007.19, or $59.21 a day. Prices include HST.'),
  requirements = coalesce(requirements, 'Agricultural producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'ottawa-farmers-market-orleans:rolling:ofm-agricultural';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '2026 full season 10 by 10 is $1,354.49, or $86.54 a day. Prices include HST.'),
  requirements = coalesce(requirements, 'Agricultural producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end
where source_key = 'ottawa-farmers-market-westboro:rolling:ofm-agricultural';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$160 for an indoor or outdoor space'),
  fee_amount_cents = coalesce(fee_amount_cents, 16000),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  requirements = coalesce(requirements, 'Juried.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-05-22'),
  event_venue = coalesce(event_venue, 'Paris Fairgrounds')
where source_key = 'paris-christmas-market-stocking-stuffer:2027-spring-market:ace';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$290 for an indoor 8 by 4 space'),
  fee_amount_cents = coalesce(fee_amount_cents, 29000),
  fee_unit = coalesce(fee_unit, 'per-event'),
  organizer_email = coalesce(organizer_email, 'info@allcanadianevents.com'),
  requirements = coalesce(requirements, 'Juried.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['juried'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-03-13'),
  event_ends_on = coalesce(event_ends_on, date '2027-03-14'),
  event_venue = coalesce(event_venue, 'Paris Fairgrounds')
where source_key = 'paris-christmas-market-stocking-stuffer:2027-winter-carnival:ace';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'parkdale@bmda.ca'),
  organizer_phone = coalesce(organizer_phone, '(613) 244-4410'),
  requirements = coalesce(requirements, '$2 million liability insurance is required before a permit.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['insurance'] else requirement_flags end
where source_key = 'parkdale-public-market:rolling:marketspread';

update public.market_opportunities set
  fee_label = coalesce(fee_label, '$924.78 + HST for the indoor season stall'),
  fee_amount_cents = coalesce(fee_amount_cents, 92478),
  fee_unit = coalesce(fee_unit, 'seasonal'),
  organizer_email = coalesce(organizer_email, 'vendors@farmersmarketpeterborough.com'),
  organizer_phone = coalesce(organizer_phone, '1-888-413-4020')
where source_key = 'peterborough-and-district-farmers-market:2026-27-indoor:pfm';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@ptboregionalfarmersmarket.com')
where source_key = 'peterborough-regional-farmers-market:2026-27-indoor:prfm';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'jodipaul@hotmail.com'),
  organizer_phone = coalesce(organizer_phone, '(416) 508-3708'),
  event_starts_on = coalesce(event_starts_on, date '2027-06-25'),
  event_ends_on = coalesce(event_ends_on, date '2027-09-10')
where source_key = 'rosseau-farmers-market:2027:guest-vendor';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'soraurenfarmersmarket@gmail.com')
where source_key = 'sorauren-farmers-market:2027:sorauren';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Daily $58 Tuesday, $70 Thursday, $85 Saturday, and $58 in winter. Weekly outdoor rates run $107.80 to $164.10.'),
  organizer_email = coalesce(organizer_email, 'marketoffice@stjacobsmarket.com'),
  organizer_phone = coalesce(organizer_phone, '(519) 747-1830')
where source_key = 'st-jacobs-farmers-market:rolling:vendor-application';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Full season $1,120 to $3,712, or $40 to $136 a day'),
  organizer_email = coalesce(organizer_email, 'info@sudburymarket.ca'),
  requirements = coalesce(requirements, 'Producers.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['producer-only'] else requirement_flags end,
  event_starts_on = coalesce(event_starts_on, date '2026-10-17'),
  event_ends_on = coalesce(event_ends_on, date '2027-05-29')
where source_key = 'sudbury-market:2026-27-winter:google-form';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'info@oshawamarkets.ca'),
  organizer_phone = coalesce(organizer_phone, '365-886-5552')
where source_key = 'the-oshawa-markets:rolling:vendor-application';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'farmersmarket@thestop.org')
where source_key = 'the-stops-farmers-market:rolling:popup-prepared-foods';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-11-06'),
  event_venue = coalesce(event_venue, 'The Bentway')
where source_key = 'toronto-art-crawl-christmas-market:2027-christmas-market:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-12-05'),
  event_venue = coalesce(event_venue, 'The Great Hall')
where source_key = 'toronto-art-crawl-christmas-market:2027-christmas-pop-up:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-06-12'),
  event_venue = coalesce(event_venue, 'The Bentway')
where source_key = 'toronto-art-crawl-christmas-market:2027-liberty-village-art-crawl:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-04-18'),
  event_venue = coalesce(event_venue, 'The Great Hall')
where source_key = 'toronto-art-crawl-christmas-market:2027-spring-pop-up:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-02-21'),
  event_venue = coalesce(event_venue, 'The Great Hall')
where source_key = 'toronto-art-crawl-christmas-market:2027-urban-exhibit-feb:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booths start at $265 + HST'),
  organizer_email = coalesce(organizer_email, 'info@torontoartcrawl.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'estimate' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-09-11'),
  event_venue = coalesce(event_venue, 'The Bentway')
where source_key = 'toronto-art-crawl-christmas-market:2027-urban-exhibit-sep:jotform';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Full booth $169.50 or half booth $90.40 per date, tax included'),
  organizer_email = coalesce(organizer_email, 'hello@torontosundaymarket.com'),
  event_starts_on = coalesce(event_starts_on, date '2027-01-17'),
  event_ends_on = coalesce(event_ends_on, date '2027-06-27')
where source_key = 'toronto-sunday-market-parkdale-hall:2027:zoho';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Weekly booths $50, $70, or $100'),
  organizer_email = coalesce(organizer_email, 'uxbridgefm.manager@gmail.com'),
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2027-02-07'),
  event_ends_on = coalesce(event_ends_on, date '2027-04-18'),
  event_venue = coalesce(event_venue, 'Uxbridge Arena')
where source_key = 'uxbridge-farmers-market-holiday:2027-winter:google-form';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Daily $40.68, or $291.54 to $934.51 for the year'),
  organizer_email = coalesce(organizer_email, 'market@welland.ca')
where source_key = 'welland-farmers-market:2027:yearly-and-daily';

update public.market_opportunities set
  fee_label = coalesce(fee_label, 'Booth $50. An 8 ft rental is $50 + HST.'),
  organizer_email = coalesce(organizer_email, 'market@woodstockfairgrounds.com'),
  organizer_phone = coalesce(organizer_phone, '+1 (519) 537-8212'),
  requirements = coalesce(requirements, '$2 million liability insurance.'),
  requirement_flags = case when requirement_flags = '{}'::text[] then array['insurance'] else requirement_flags end,
  deadline_basis = coalesce(deadline_basis, case when closes_on is not null then 'organizer' else null end),
  event_starts_on = coalesce(event_starts_on, date '2026-12-19'),
  event_venue = coalesce(event_venue, 'Oxford Auditorium')
where source_key = 'woodstock-farmers-market:2026-christmas:jotform';

update public.market_opportunities set
  organizer_email = coalesce(organizer_email, 'market@woodstockfairgrounds.com'),
  organizer_phone = coalesce(organizer_phone, '+1 (519) 537-8212')
where source_key = 'woodstock-farmers-market:rolling:jotform';
