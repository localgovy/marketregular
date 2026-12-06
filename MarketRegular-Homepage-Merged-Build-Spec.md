# MarketRegular merged homepage: build spec

Snapshot: Sunday Dec 6, 2026, 2:45 PM America/Toronto. Merges ChatGPT v2 and Stitch v2. Mobile-first, 2px radius, brand tokens from `brand/brand-tokens.md`.
Files: `MarketRegular-Homepage-Merged.html` (self-contained: images downsized and embedded, fonts embedded), `-remote-images.html` (same page, live Supabase image URLs), `build/` (build.py, template.html, assets.json to regenerate).

## Section order

| # | Section | Came from | Components | Data it needs |
|---|---|---|---|---|
| 1 | Header: chalkboard, MR icon + white wordmark, Markets / Products / Events / Saved, "Claim a listing" disclosure | ChatGPT | sticky header, details menu with `/vendor` and `/market` | static |
| 2 | Hero: "Find your next market.", lede, search, popular-search chips, census, two photo links (Vegetables aisle, Mushroom tortellini $12) | ChatGPT (photo hero, search, census); Stitch (popular chips) | search form (GET `/products?q=`), chips to `/find/*`, census (Barlow Condensed 800, nowrap), 2 image tiles | `directory_census` (markets, vendors, menus); aisle photo; one menu item photo + price |
| 3 | Markets this weekend: logo cards with tabs Open now / Later today / This weekend / Near me | Stitch (tabs, logo row); ChatGPT (weekend session cards) | tablist + card rail (swipe on mobile, 5 across desktop), status chips, "See every market open today" | `markets.logo_url`, name, city; `market_schedules` (weekday, opens_at, closes_at, season window) for the session text and tab counts |
| 4 | Find it at the stalls: 11 product cards | ChatGPT (11-item rail, prev/next, snap); Stitch (card anatomy: price, vendor mark, market, stall, day) | photo + price chip, title, vendor mark, market link + stall, open/next chip, "See menu" + "Notify me (Jan 2027)" | `vendor_menus` + `menu_item_photos` (name, price_cents, image), `vendors.logo_url`, vendor-to-market stall, next `market_schedules` occurrence |
| 5 | Pickup and Pre-Order band (Coming January 2027): 3 steps, email field, alcohol disclosure | ChatGPT (band, alcohol copy); Stitch (waitlist form) | board panel, email form, details disclosure, shared notify dialog | waitlist endpoint (mock: nothing saved) |
| 6 | Shop by aisle: 8 photo tiles | Stitch (tiles); ChatGPT (`/products?aisle=` routes) | 4x2 desktop, 2x4 mobile | `product-photos/aisle/*.webp`, aisle slugs |
| 7 | Featured market vendors: 6 receipts with rating, market, day, 2 menu photos with prices | ChatGPT (receipts); Stitch (top picks) | vendor card, 2 photo links, "See all N menu items" | `vendors.rating_avg`, `review_count`, `logo_url`; menu count; 2 photos each |
| 8 | Markets across Ontario: 6 count tiles | Stitch (city atlas, real counts) | tile grid linking `/markets?area=` (Toronto links `/markets`) | `count(markets) group by city` where published |
| 9 | Claim your listing (two panels) + footer | ChatGPT + Stitch | `/vendor`, `/market` buttons; footer nav | static |

Dropped as duplicates: ChatGPT's "Top 5 vendors" and "Vendors on the floor", the vendor filter disclosure (the Section 3 tabs do the filtering), Stitch's separate top-picks list (folded into Section 7).

## Fixes to the Stitch v2 issues
- Census never wraps: Barlow Condensed 800, `white-space:nowrap`, tabular nums, sized with clamp so it fits 390px. Checked in Chrome at 390 and 1440 (single line, 43px and 33px tall).
- Filter counts are real, read from Supabase (project pxsndrlptceafhsxfays) on Dec 6, 2:45 PM: Open now 49, Later today 1, This weekend 107 (published markets whose `market_schedules` rows match Sun Dec 6 / Sat Dec 5 and the season window). Near me has no count. City tiles are real `markets.city` counts (Toronto 89, Hamilton 17, Mississauga 14, Ottawa 9, Niagara Falls 4, Burlington 4).
- All 11 products render as cards, with real photos, prices and vendor marks. Market logos in the row are real market marks (Stitch had reused vendor logos).

## Copy and link rules
- No checkout, no "buy now". CTAs are "See menu" and "Notify me (Jan 2027)"; the band says "Reserve when Pickup opens" and "Pickup ordering launches January 2027". Waitlist/dialog is preview only.
- Claim links go to `/vendor` and `/market` only. No `/contact`, no em or en dashes, no Trinity Bellwoods.
- Links used: `/markets/<slug>`, `/vendors/<slug>`, `/products`, `/products?aisle=<slug>`, `/find/{sourdough,butter-tarts,cheese,honey,tea,soups}-toronto`, `/markets?area=`, `/markets/open-today`, `/events`, `/saved`, `/about`, `/blog`, `/login`, `/privacy`, `/terms`. Vendor and market slugs were confirmed published in Supabase. `/find/kombucha`, `/find/babka`, `/find/meat`, `/find/prepared-foods`, `/cities/*` 404ed in my check, so they are not used.

## Implementation notes
- Today and next-day labels (Today, Sat Dec 12) must be computed from `market_schedules` at render time; the mockup hardcodes the Dec 6 snapshot.
- Tab counts and the Near me sort need server-side occurrence logic plus the browser geolocation prompt.
- Product rail is plain scroll-snap with two buttons; no carousel library.
