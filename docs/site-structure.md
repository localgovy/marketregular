# MarketRegular site structure

Snapshot date: 7 October 2026. This file is a map for other models. When it disagrees with the code, the code wins. It describes the product as built. It is not a redesign brief.

Brand string is `SITE_NAME` in `src/lib/constants.ts`: **MarketRegular** (one word). Operator name on Privacy, Terms, and structured data is `LEGAL_ENTITY` (`SITE_NAME`). Public site is `https://www.marketregular.com`. Inbox for account requests is `CLAIM_INBOX` (`noah@marketregular.com`).

Launch copy uses Toronto / GTA and timezone `America/Toronto` (`src/lib/launch.ts`). The live directory is every `published` listing, not a city allowlist. The homepage census counts published markets, vendors, and menu rows. The bundled seed in `src/data/directory.ts` is only the fallback when Supabase is unset.

## Facts models usually get wrong

- Sales are on. `VENDOR_SALES_OPEN` is `true` in `src/lib/selling.ts`. `APP_CHECKOUT_OPEN` is `false`, so the phone cart cannot charge. `published_menus.can_buy` is computed in `supabase/migrations/20261207102000_selling_fee_and_market.sql`: published vendor, `selling_approved`, for sale, price at least $1.00, pickup or preorder, a published roster market, and either an alcohol category, `contains_alcohol`, or an active card account. A new owner turns `selling_approved` on. Assigning that same owner again leaves an admin's off switch in place. Alcohol is reserved, not charged. Delivery is not offered. The platform fee (4% plus $0.25, and the shopper service fee) is taken on the charge. A shopper refund keeps the 4% and $0.25. A vendor-caused refund returns them. `platform_fees.flat_cents` may be any whole amount from 0 to 10000 cents. The vendor portal shows that $0.25 when the stall has no fee override.
- There is no day planner and no live “selling now” toggle. Open state is computed from `market_schedules` plus roster days. Save is the only keep action.
- There is no `market` role. A market operator is `markets.claimed_by`. Assigning a stall sets `profiles.role` to `vendor` unless the person is already `admin`.
- One owner per listing (`claimed_by`). No staff table, no invites.
- `/contact` permanently redirects to `/`. `/vendors`, `/search`, and `/kept` only redirect. `/admin/claims` redirects to `/admin/applications`.
- New shopper notes are `posts`. The `reviews` table is older rows, still shown, not written by the shopper composer.
- `claim_requests` is the older claim path. The live request is `portal_applications`. Pending rows of either kind still skip shopper onboarding.
- The “Verified” mark is a hardcoded stamp on `the-leslieville-farmers-market` (`src/components/verified-stamp.tsx`). It is not `posts.verified_on_site`. That column is always inserted `false` and the app never reads it.
- `geofence_radius_m` (default 250) only suggests the nearest hall in the review composer when the browser is inside that radius. It does not prove a visit, and it does not gate posting.
- Directory “score” is the external `rating_avg` / `review_count` stored on the listing. It is not computed from on-site posts.
- `posts` is on the `supabase_realtime` publication. `LiveFeed` subscribes to inserts (`src/components/live-feed.tsx`). The directory cache is one hour (`DIRECTORY_REVALIDATE_SECONDS` in `src/lib/directory-cache.ts`). Home and `/markets` set `revalidate = 3600`. Writes still call `revalidatePublishedDirectory`.
- Product search is food, the newer goods categories, and any classified item. Pet-food rows match only on a pet query. Unclassified rows in the older craft buckets still need a non-food word in the query.
- A season alias is a second database row that 308s onto a host. A sibling is a separate page with a cross-link. Only Leslieville’s indoor hall is an alias. The other pairs stay as two URLs.

## Actors

| Actor | How the system knows them | Surface |
| --- | --- | --- |
| Guest | No session | Public read of directory, products, events, feed, blog, find pages |
| Consumer | `profiles.role = user`, and `onboarded_at` set | Same reads, plus saves, posts, account, week email |
| Vendor | `vendors.claimed_by` is their profile. Role becomes `vendor` unless they are `admin` | `/vendor`, `/vendor/[id]` |
| Market operator | `markets.claimed_by` only. Role stays `user` unless they are also a vendor or admin | `/market`, `/market/[id]` |
| Admin | `profiles.role = admin`, set in SQL. Not an env flag | `/admin/*` |

The same account can own stalls and markets at once. `/account` lists both.

A stall a market creates has `vendors.created_by_market_id` set, `claimed_by` null, `selling_approved` false, status `published`. That market can edit the stall profile only while it created the row and nobody has claimed it and no portal request is pending. A later vendor claim removes that edit right.

### Identity gates

Shopper onboarding (`src/lib/onboarding.ts`, enforced in `src/lib/supabase/middleware.ts` on GET/HEAD): a signed-in person with no `onboarded_at` is sent to `/onboarding` until they save a handle and three markets. Skipped when `role = vendor`, or when `awaiting_vendor_portal()` / `awaiting_market_portal()` is true (owns a listing, or has a pending `portal_applications` or `claim_requests` row of that kind).

Paths exempt from that redirect: `/onboarding`, `/auth/*`, `/login`, `/signup`, `/account/password`, `/privacy`, `/terms`, `/vendor` and `/vendor/*`, `/market` and `/market/*`, and `/vendors/:slug/buy|orders/…`.

Forced password: `app_metadata.must_set_password = true` (issued one-time password) redirects every page except `/account/password` and `/auth/*` to `/account/password`. While that flag is set, `password_change_pending()` blocks `owns_vendor`, `owns_market`, and the portal RPCs.

`/account` requires a session. Unsigned `/onboarding` goes to login.

```mermaid
flowchart LR
  guest[Guest] --> browse[Directory]
  browse --> signup[Sign up]
  signup --> onboard[Handle and three markets]
  onboard --> save[Saves and posts]
  save --> account[Account]
```

```mermaid
flowchart LR
  listing[Public listing] --> apply[Portal application]
  apply --> admin[Admin assign or reject]
  admin --> portal[Vendor or market editor]
  portal --> published[Published directory]
```

## Request path

Entry is `proxy` in `src/proxy.ts` (Next.js middleware matcher, skipping static assets).

1. GET/HEAD with `{` or `}` in a query value drops those params with a 308. Search engines fetch the sitelinks template literally. Real searches such as `/markets?q=bread` stay.
2. Renamed market and vendor slugs 308 to the current path. Sources are `src/data/listing-redirects.ts` plus `listing_slug_aliases` merged at build time. Season aliases and retired slugs also 308.
3. `/auth/callback?token_hash=…` rewrites to `/auth/confirm`. `/auth/callback` with `code` or an OAuth error rewrites to `/auth/pkce`.
4. `updateSession` refreshes the Supabase cookie, then applies the password gate and the onboarding gate.

`next.config.ts` also 308s `/contact` → `/`, `/search` → `/products`, `/vendors` → `/markets`, a set of folded `/find/…` slugs, and listing slug aliases. `/kept` redirects in the page to `/saved`. `/admin/claims` redirects (not permanent) to `/admin/applications`.

## Route catalog

Shared chrome is `src/app/layout.tsx`: header, footer, guest sign-in slip, nav history, JSON-LD, Google Analytics `G-M2JJ68QT2H`, Vercel Analytics. Header nav (`src/lib/nav.ts`): Home, Calendar, Markets, Products, Blog, Saved. Footer adds Feed, About, Vendor sign in, Market sign in, Privacy, Terms. Header search posts to `/markets?q=`.

Status words used below: **live**, **paused** (built, switched off), **redirect**, **legacy**.

### Public read

| Path | Status | Who | What | Data |
| --- | --- | --- | --- | --- |
| `/` | live | Everyone | Home: census, week, map, vendors today and this week, review tape, featured blog, saved rail | Published directory. Revalidate 1 hour |
| `/markets` | live | Everyone | Directory. Query `q`, `weekday`, `tag`, `area`, `setup`, `openNow`, `lat`, `lng`, `sort`, plus `province` / `city`. Canonical is always `/markets` | Bare visit: `getBareMarketsDirectory`. Any filter: `searchDirectory` |
| `/markets/[slug]` | live | Everyone | Hours, map, vendors, tags, contact, reviews, save, claim CTA. Static params, revalidate 1h | `getMarketBySlug`, `getListingContact` |
| `/markets/day` | live | Everyone | Seven weekday cards | Schedules |
| `/markets/day/[day]` | live | Everyone | One weekday. Slugs `sunday`…`saturday` | `marketsOnWeekday` |
| `/markets/open-today` | live | Everyone | Open now, later today, already closed, tomorrow | Toronto clock |
| `/markets/tag/[tag]` | live | Everyone | Category page. Vendor list capped at 48 when scope is both | `CATEGORIES` in `src/lib/landing.ts` |
| `/products` | live | Everyone | Aisle browse and product search. Query `q`, `open=1`, `market`, `day`, `aisle`, `sort`. Filtered URLs are noindex. Bare `/products` is indexable | `searchProducts`, `searchVendorsByName`, `listProductPhotos` |
| `/find/[slug]` | live | Everyone | Fixed product page. `dynamicParams = false`. Index only if at least 5 vendors | `FIND_PAGES` in `src/data/find-pages.ts` (100 pages) |
| `/vendors/[slug]` | live | Everyone | Stall: markets, menu, reviews, save, claim CTA. Thin pages (name and halls only) are noindex, follow | `getVendorBySlug` |
| `/events` | live | Everyone | Calendar. Month grid and this week. Query `m=YYYY-MM`, `d` | Markets and schedules |
| `/feed` | live | Read: everyone. Write: signed-in | Posts and older reviews. Query `q`, `market`, `vendor`, `tag`, `sort`. Footer only, not header | `getFloorTape` |
| `/blog`, `/blog/[slug]` | live | Everyone | Nine markdown files in `content/blog/`. Stale weekend guides stay generated and are noindex | `src/lib/blog.ts` |
| `/about` | live | Everyone | Static | Constants |
| `/privacy`, `/terms` | live | Everyone | Legal. noindex, follow. Effective 7 October 2026 | Constants |
| `/saved` | live | Guests see a sign-in prompt. Signed-in see their list | noindex, robots-disallowed | `readMySaves` |

### Auth and account

| Path | Status | Who | What |
| --- | --- | --- | --- |
| `/signup` | live | Guests. Signed-in people are redirected | Password and Google. Crawlable, noindex |
| `/login` | live | Guests. Signed-in people are redirected | Password and Google. Every login URL is noindex, follow, and stays crawlable |
| `/onboarding` | live | New shoppers | Handle plus three published markets |
| `/account` | live | Signed-in, onboarded (or a portal skip) | Profile, saves, week, orders, posts, portal links, delete account |
| `/account/password` | live | Signed-in | Set or change password. Forced when `must_set_password` |
| `/auth/confirm` | live | Auth | Email OTP form so mail scanners do not consume the link. `verifyEmailOtp` |
| `/auth/pkce` | live | Auth | GET code exchange |
| `/auth/callback` | live | Auth | Client leftover for the hash / implicit flow. Middleware rewrites token and code onto the two routes above |

### Portals, buy, admin, API

| Path | Status | Who | What |
| --- | --- | --- | --- |
| `/vendor`, `/vendor/[id]` | live | Stall owner or applicant. `force-dynamic`, noindex | Portal home and editor. Unsigned editor redirects to login |
| `/market`, `/market/[id]` | live | Market owner or applicant. `force-dynamic`, noindex | Portal home and editor |
| `/vendors/[slug]/buy/[itemId]` | live | Signed-in | Checkout when the item `can_buy`. Alcohol reserves instead of charging |
| `/vendors/[slug]/orders/[orderId]` | live | Buyer | Receipt |
| `/admin` | live | `is_admin()` | Counts |
| `/admin/markets`, `/admin/markets/new`, `/admin/markets/[id]` | live | Admin | List, create, edit, hours, roster, owner, delete |
| `/admin/vendors`, `/admin/vendors/new`, `/admin/vendors/[id]` | live | Admin | List, create, edit, menu, selling switch, owner, delete |
| `/admin/updates` | live | Admin | Vendors and markets updated manually |
| `/admin/moderation` | live | Admin | Flag and restore posts and reviews |
| `/admin/applications` | live | Admin | Assign or reject portal applications and legacy claims |
| `/admin/saves` | live | Admin | Read-only saves by person |
| `POST /api/stripe/account-session` | live | Stall owner | Connect onboarding |
| `POST /api/stripe/webhook` | live | Stripe | Order pay, expire, refund, dispute, Connect `account.updated` |
| `GET /api/orders/sweep` | live | Vercel Cron | Reconcile orders and apply deadlines; bearer `CRON_SECRET` |

### Redirect only

| Path | Destination |
| --- | --- |
| `/contact` | `/` (permanent). The page file exists and is overridden |
| `/vendors` | `/markets` |
| `/search` | `/products` |
| `/kept` | `/saved` |
| `/admin/claims` | `/admin/applications` |
| Folded find slugs | lemons/oranges → citrus, mango/pineapple/bananas → tropical fruit, matcha → tea, cheesecake → cakes, corn → sweet corn, turnips → turnip, celery → vegetables |

OG images: `src/app/markets/[slug]/opengraph-image.tsx` and `src/app/vendors/[slug]/opengraph-image.tsx` (1200×630). Default site image is `/brand/marketregular-og.png`.

Leslieville halls do not publish a stall list: `publishesVendorRoster` in `src/lib/vendor-roster.ts` (`the-leslieville-farmers-market`, `leslieville-farmers-market-east-end-food-hub`). Empty schedules render “Schedule coming soon.”

## Data model

Source of truth is `supabase/migrations/`, starting at `supabase/migrations/20260818120000_init.sql`. App shapes are `src/types/database.ts`. There is no generated Supabase types file. Directory tables are revoked from `anon` and `authenticated`. The site reads `published_*` views with the service role. Owners write through security-definer RPCs. `reject_postgis_data_api` blocks direct Data API access to markets, vendors, menus, schedules, roster, orders, Stripe tables, and fees.

If Supabase env is missing, `src/lib/data/catalog.ts` falls back to `src/lib/data/local.ts` and the bundled seed. Auth, posts, saves, admin, and portals need Supabase.

### Enums

| Enum | Values |
| --- | --- |
| `user_role` | `user`, `vendor`, `admin` |
| `listing_status` | `draft`, `published` |
| `claim_status` | `pending`, `approved`, `rejected` |
| `claim_target` | `market`, `vendor` |

### Check-constraint statuses

- `orders.status`: `pending`, `paid`, `refunded`, `partially_refunded`, `expired`
- `orders.fulfillment`: `delivery`, `pickup`, `preorder`
- `saves.kind`: `market`, `vendor`, `blog`, `listing`, `product`
- `mail_sends.kind`: `claim`, `claim_ip`, `visit`, `catalog`, `signin`, `signin_ip`
- `listing_slug_aliases.kind`: `market`, `vendor`
- Weekday is `smallint` 0–6, Sunday through Saturday
- `vendor_menus.for_sale` requires `price_cents` from 50 to 1,000,000 and at least one of delivery, pickup, or preorder
- `vendor_menus.menu_section` is null or trimmed 1–40 characters. `menu_section_order` is null or 1–5. A stall may have at most 5 distinct non-null section names (`vendor_menus_section_cap`)
- Maintenance opt-out keys: vendor `about`, `logo`, `contact`, `links`, `tags`, `menu`, `halls`; market `about`, `logo`, `contact`, `links`, `tags`, `place`, `hours`, `roster`
- `upkeep` on vendors and markets: `marketregular` (default), `manual`, or `sections`. It is the seeder contract and its column comment says what to skip. Trigger `sync_listing_upkeep` keeps `maintenance_opt_outs` in step: manual holds every key, marketregular none, and sections holds the picked keys. A write that only changes the array sets `upkeep` from it. None means marketregular, every key means manual, and a subset means sections. When both are written, `upkeep` wins. A claim does not change `upkeep`

### Tables

**`profiles`** — one row per `auth.users`. `display_name`, `avatar_url`, `role` (default `user`), `username` (`^[a-z0-9_]{3,20}$`), `favorite_market_slugs` (max 3), `onboarded_at`, `visit_plan_emailed_at`. Inserted by `handle_new_user`. Google name and picture are copied when present.

**`markets`** — slug, name, about, address, city, province, postal, lat/lng, `geofence_radius_m` (default 250), website, phone, email, Instagram, TikTok, Facebook, logo, tags, status, featured, `claimed_by`, `review_count`, `rating_avg` (external aggregate, not on-site reviews), `maintenance_opt_outs`, `upkeep`.

**`market_schedules`** — weekday, opens, closes, season `MM-DD` start/end, notes, `research_notes` (admin sourcing only; public selects omit it).

**`vendors`** — same public fields as a market without place and featured, plus `claimed_by`, `created_by_market_id`, `selling_approved` (default false), `maintenance_opt_outs`, `upkeep`. Privilege columns the owner cannot write: status, slug, `claimed_by`, review stats, `selling_approved`, `created_by_market_id`. Market owners also cannot write featured, lat, lng, or geofence. `profiles.role` is protected the same way.

A direct `postgres` session with no `SET ROLE` in effect may change market `status`, `slug`, `lat`, and `lng`, and vendor `status` and `slug`. `featured`, `claimed_by`, `geofence_radius_m`, review stats, `selling_approved`, and `created_by_market_id` stay locked for that session. PostgREST sessions (`anon`, `authenticated`, and the portal RPCs) and a postgres session after `SET ROLE` to `anon` or `authenticated` are locked out of every privilege column. `service_role` can change all of them.

**`market_vendors`** — PK `(market_id, vendor_id)`. Stall label and `days smallint[]`. Days must be a subset of that market’s scheduled weekdays.

**`vendor_menus`** — name, description, `price_cents`, season, dietary, sale fields (`for_sale`, delivery / pickup / preorder, `offer_terms` ≤ 4000), `search_document`. `menu_section` and `menu_section_order` group the stall page (`/vendors/[slug]`) into up to 5 named headings. They are independent of `product_category`. `product_category`, `product_slug`, and `product_category_source` are used by search and find pages. They are live in the database and are not created by a file in `supabase/migrations/`. Rename and reorder go through `set_menu_sections` / `set_owned_menu_sections`. A single-transaction bulk `UPDATE` that fills NULL `menu_section` with up to five names per vendor is allowed.

**`posts`** — user, market, body 1–2000, photos (max 8), `verified_on_site` forced false on insert, `flagged`. On the `supabase_realtime` publication. This is what the composer writes.

**`reviews`** — user, market and/or vendor, rating 1–5, body 1–4000, flagged. Unique per user+market and per user+vendor. Shoppers do not insert these anymore. Deleting a vendor is restricted by this FK.

**`portal_applications`** — live account request. `kind`, either `requested_target_id` or `organization_name` (1–120), never both, `assigned_target_id`, status. One pending row per `(user_id, kind)`. Trigger `guard_portal_application` forces `pending` and clears `assigned_target_id` on user writes.

**`claim_requests`** — legacy. `target_type`, `target_id` (no FK), evidence, status, `admin_note`. Nothing in `src/` inserts them. Admin can still decide them.

**`saves`** — PK `(user_id, kind, slug)`. `detail` jsonb required for `listing` and `product`. Own rows only.

**`orders`** — buyer, vendor, optional menu item, snapshotted name and price, quantity 1–20, `charge_cents` (must equal unit price × quantity), fulfillment, delivery address, `terms_snapshot`, `buyer_email`, `seller_user_id`, Stripe checkout session and payment intent, status, `refunded_cents`, `paid_at`.

**`vendor_stripe_accounts`** — `vendor_id`, `stripe_account_id`, `card_payments_active`, `payouts_active`, `owner_user_id`. No client access.

**`platform_fees`** — one row per order. Percent plus flat ($0.25 or 0), `voided`, `earned_on`. A ledger, not a Stripe application fee on the charge.

**`platform_fee_payments`** — stall fee settlements, amount ≥ 50 cents.

**`platform_fee_sessions`** — sessions this app opened, so a connected-account webhook cannot credit a fee it did not start.

**`directory_census`** — single row `id = toronto`. Counts published markets, distinct published vendors linked to a published market, and their menu rows. Refreshed by triggers and by `pg_cron` job `directory-census-nightly` at `15 5 * * *` UTC.

**`mail_sends`** — hashed rate-limit keys. Not an outbox. Rows older than 48 hours are deleted by `take_mail_slot`.

**`listing_slug_aliases`** — `(kind, from_slug)` → `to_slug`. Slug updates collapse chains so old URLs 308 in one hop. That same update moves `saves` of that kind onto the new slug. When the person already saved both slugs, the surviving row keeps the earlier `created_at`.

**`listing_traffic_daily`** — one row per market or vendor, Toronto calendar day, and event (`page_view`, `website`, `instagram`, `directions`, `apply`, `phone`, `email`). Count only. No IP address, account, or visitor id. `record_listing_traffic` is service role only, skips drafts, and ignores a repeat from the same browser within 30 minutes. Shopper visits from 8 Dec 2026 fill this table. The directory bot does not insert rows.

**`listing_traffic_seen`** — short dedupe memory for that 30-minute window. `visitor_hash` is a sha256 of a random cookie. Owners cannot read it. The directory bot does not insert rows.

`listing_audience_report` reads those daily counts plus signed-in `saves` still stored for the current slug. The bot does not insert saves to fill the scorecard. TikTok and Facebook stay on the listing and are not events in the report.

**`vendor_sign_in_secrets`** — ciphertext of an issued password, or the sentinel `chosen.v1.password-not-stored` after the person sets their own. Admin decrypts with `VENDOR_PASSWORD_KEY`.

**`product_synonyms`** — read by `search_products` (`term`, `canonical`, `category`). No `CREATE TABLE` in this repo. A specific word can point at a broader canonical (`sourdough` → `bread`). That path is separate from the general-term graph.

**`product_photos`** — aisle tiles, find-page cards, and the products hero. `(subject, slug)` is the key. `subject` is `aisle`, `product`, or `hero`. `image_url` is null or a public object in the `product-photos` bucket, and the object name is `{subject}/{slug}.jpg|jpeg|png|webp`. Service role only. The seeder manual is `docs/product-photos.md`.

**`menu_item_photos`** — one picture per menu item. `menu_id` is the key and references `vendor_menus`. `image_url` is a public object in the `menu-photos` bucket at `menu-photos/{menu_id}/{file}.jpg|jpeg|png|webp`. No row means no picture. Service role only. Writing a picture does not update `vendor_menus`, so it does not refresh the directory census. The seeder manual is `docs/menu-item-photos.md`.

**`menu_classifiers`** — allowed values. `slug` is `facet.value`. Facets are `kind`, `use`, `occasion`, `meal`, `ingredient`, `diet`, `origin`, `material`, `audience`, `format`, `production`, `style`. `kind` covers food and goods. Bots insert values. They do not add facets.

**`vendor_menu_classifier_assignments`** — `(menu_id, classifier_slug, source)`. Many rows per menu item. Cascade on menu delete.

**`vendor_menu_classifier_reviews`** — one row after a bot has judged an item, including a judgment that nothing applies. `basis` is `lower(btrim(name)) || '|' || left(coalesce(btrim(description), ''), 160)`. A name or description change puts the item back on the queue. Service role only. Not returned by `search_products`.

**`search_terms`** — general phrases (`dessert`, `sweet corn`, `gluten free`). No stemmer. If a phrase is not a term, `search_query_parts` tries `s`, `es`, and `ies`→`y`. `search_term_classifiers` links each term to classifiers with weight 3 (the thing asked for), 2 (a defining member), or 1 (related). Bots add terms and links. The bot manual is `docs/menu-classifiers.md`.

### Views and storage

Service-role selects: `published_markets`, `published_vendors`, `published_schedules`, `published_stalls`, `published_menus`. Phone and email are not on these views. Contact goes through `get_listing_contact`. `published_menus` includes `menu_section`, `menu_section_order`, and `image_url` from `menu_item_photos`. `can_buy` is computed per item (see Selling). Public stall reads use `MENU_PUBLIC` in `catalog.ts` (no `product_category`). If those section columns are not on the view yet, catalog probes once and falls back to the flat select so a deploy before the migration still builds. A missing `image_url` falls back the same way and the row stays text. `StallMenu` keeps a flat receipt list when no item has a section; otherwise it groups under `h3` kickers, with unsectioned items last. A seeded picture sits beside the name.

Storage: `post-photos` (public read, authenticated upload under `{userId}/`, JPEG/PNG/WebP, 5 MB), `listing-marks` (public read, service-role writes), `product-photos` (public read, service-role writes, JPEG/PNG/WebP, 5 MB), and `menu-photos` (public URL, no list policy, service-role writes, JPEG/PNG/WebP, 256 KB). Logos live at `vendors/{id}/{uuid}.{ext}` or `markets/{id}/`. Product photos live at `aisle/{category-id}.{ext}`, `product/{find-slug}.{ext}`, and `hero/products.{ext}`. Menu item photos live at `{menu_id}/{file}.{ext}`.

Extensions: PostGIS, `pg_trgm`, `pg_cron`. Schema `private` holds census refresh and slug-alias recording.

### Joins a model should assume

A market has many schedules and many roster rows. A vendor has many menu rows and many halls. A post belongs to a market and may name a vendor inside the encoded body. Saves point at slugs. Listing and product saves also snapshot names, hours, and items in `detail`. An order points at buyer, vendor, and menu item and keeps a copy of the item name and price. Changing `claimed_by` runs `release_stall_commercial_state`: deletes `vendor_stripe_accounts` and sets `selling_approved` false. Orders and fees stay on `seller_user_id`, so the next owner does not see them.

## How a public listing is computed

### What the public select omits

`src/lib/data/catalog.ts` reads published views and then drops private columns again. Phone, email, `claimed_by`, `selling_approved`, `created_by_market_id`, `maintenance_opt_outs`, `upkeep`, and schedule `research_notes` are not in `MARKET_PUBLIC` / `VENDOR_PUBLIC` / `SCHEDULE_PUBLIC`. Contact is `get_listing_contact` (service role). Product search throws if a payload contains `email`, `phone`, `claimed_by`, `claim_note`, `claim_source`, or `product_category_source` (`assertPublicSearchPayload`).

Auth and database failures shown to people go through `src/lib/public-error.ts`. Provider `error.message` is not returned. Wrong password, unconfirmed email, and a leaked password each have their own sentence.

### Tags the shopper did not set

`hydrateVendor` adds tags the stall never stored:

- `guessVendorTags` (`src/lib/vendor-tags.ts`) matches the vendor name (word boundaries, so “butter” does not match Butterfly). Those land on `searchTags` and are used for filters. They are not rendered as chips.
- Country tags can be stored or inferred. Stored tags are what a tag landing page lists (`hasStoredTag`). A guess does not earn a category page.

Listing tags that have a landing page are the `CATEGORIES` list. Amenity, record, and cuisine tags filter `/markets` and do not each get a URL, except indoor and year-round.

### Open state

Open and closed use the hall’s province timezone (`provinceTz` in `src/lib/schedule.ts`). A session counts when that clock’s weekday matches, the minute is between open and close (inclusive; after close is `done`, before open is `later`), and the civil date is inside `season_start`–`season_end` (`MM-DD`). A missing season means year-round. A season that wraps past New Year (`from > to`) still matches.

`visitBadge` (`src/lib/product-visit.ts`) decides the roster day in `America/Toronto`, then asks `sessionToday` in the province zone. Launch listings are Ontario, so the two clocks match. First match wins:

1. Roster day is today and the hall is open → `Open now`.
2. Roster day is today and the hall has not opened yet → `Later today`. A hall that already closed is not “open today”.
3. Otherwise, if they sell Saturday or Sunday still ahead this week → `Selling this weekend`. Sunday has no weekend badge left. Saturday’s weekend is Sunday only.

“Next open” sort uses the same season-aware weekday offset. “Score” sort is external `rating_avg`, then `review_count`. “Closest” needs `lat`/`lng` in the URL (haversine, `src/lib/geo.ts`). Near me does not write the account.

```mermaid
flowchart TD
  schedules[market_schedules] --> inSeason[In season today]
  roster[market_vendors.days] --> onRoster[Vendor works that weekday]
  inSeason --> badge[Open now or Later today or Selling this weekend]
  onRoster --> badge
```

### Seasons, siblings, and folds

`SEASON_ALIASES` in `src/lib/listing-siblings.ts` has one row: `leslieville-farmers-market-east-end-food-hub` 308s to `the-leslieville-farmers-market`. The alias stays in the database. Its hours still count on the host (`season-fold.ts`). Admin market counts skip season aliases. Both Leslieville slugs hide the stall roster (`publishesVendorRoster`).

Siblings are real second pages, with a qualifier and a cross-link (`MarketSeasons`): Leslieville outdoor/indoor (the indoor URL still redirects), Sorauren park vs Henderson Brewery, Uxbridge summer vs holiday, Whitby vs Brooklin, St. Lawrence South Market vs the Saturday farmers’ market. Do not merge a sibling into its partner.

`UNAFFILIATED_VENDOR_SLUGS` (`broken-stone-winery`, `lovell-springs-trout-farm`, `matz-fruit-barn`, `trail-estate-winery`, `trillium-organic-farm`) stay searchable with no hall. A portal owner who removes their last hall disappears from the public page unless they are on that list.

### Cache and revalidation

Next’s data cache rejects one entry over 2 MB. Published vendors no longer fit in one entry, so markets, vendors, stalls, schedules, and menu ids are stored as separate ranges under 1.25 MB (`DIRECTORY_CACHE_BUDGET` in `src/lib/directory-cache.ts`), still tagged `directory`, revalidate 1 hour. A range that does not fit is not stored; its halves are. Census, the bare directory page, and the floor tape stay one entry each. Portal and admin writes call `revalidatePublishedDirectory`: drop the tag, then `/`, `/markets` (layout), `/vendors` (layout), `/events`, `/feed`, `/sitemap.xml`, plus the edited path.

Page ISR on top of that: home and the markets index 1 hour; day hub, day pages, and open-today 900s; market, vendor, tag, find, and blog 3600s. A market page itself is 86400s. `dynamicParams = false` on market, vendor, day, tag, find, and blog slugs. Portals, account, auth, and admin are `force-dynamic` or session-gated. A slug that is not generated 404s. `not-found.tsx` offers search. `error.tsx` only offers retry. Retired slugs 308 before the page (`listing-redirects` plus `listing_slug_aliases`).

### Product search gate

`menuInProductSearch` is true for every stored `product_category` and for a null category. `search_products` still gates pet-food behind a pet word and gates `baby` behind a baby word the same way. `gifts-and-sets` is always allowed, not gated. The function always allows people-food plus spices, oils, and the new goods categories, and lets a classified item through whatever its category. Query max is 80 characters. Page size is 40. Alcohol prices are stripped (`visiblePriceCents`). A hit links to `/find/{slug}` when that product slug has a find page, otherwise `/products?q={item name}`.

`flour-and-grains` is searchable and has no browse chip. Find-page browse groups are `FIND_CATEGORIES`. Empty groups (pet food) stay hidden until they have pages. Food-scope find pages skip `pet-food`, `baby`, and `gifts-and-sets`. Goods-scope find pages include `baby` and `gifts-and-sets`. Any-scope find pages include `gifts-and-sets`. The Baby goods find page lists category `baby`. The Gift sets find page lists category `gifts-and-sets`.

## Consumer pipeline

Actor → action → data → side effect.

### Browse and filter

Home (`src/app/page.tsx`) loads the published directory, groups the week with `upcomingByDay`, and shows vendors selling today and this week. The first 10 markets put open ones first. Mosaic panels: census ticket, quick finder, Toronto week, featured blog, map, saved rail, vendors today, vendors this week. The left rail is the review tape.

`QuickFind` and the directory `SearchForm` build `/markets?…`. Filters: text, weekdays, tags (product, amenity, record, cuisine), areas, setup (`indoor`, `outdoor`, `year-round`, `seasonal`), open now, Near me (`lat`/`lng` from the browser, stored in the URL, not on the account). Sorts (`DIRECTORY_SORTS`): name, next open (default), closest (only with a location), score. Results page in slices of 10 markets and 15 vendors (`getDirectorySlice`). Typeahead is `suggestListings` (min 2 characters, up to 6 markets and 6 vendors).

`holiday` is an amenity tag (label Holiday), not a setup value. The markets directory shows it as a chip and in the When filters (`?tag=holiday`). A market can carry both `seasonal` and `holiday`. Year-round and seasonal still share the single `setup` parameter, so those two stay alternatives. Holiday does not get a tag landing page. Do not infer the tag from a December weekend on a year-round hall; only a stored `holiday` tag matches.

Tag pages (`/markets/tag/…`): produce, organic, vegan, bakery, prepared-food, crafts, meat, cheese, flowers, honey, coffee, caribbean (markets and vendors); indoor and year-round (markets only).

Open now / later today / selling this weekend follow the rules in “How a public listing is computed”. Nobody toggles them. Listing pages also link out through `ListingAlsoLinks`: the weekdays this hall or stall works, and up to six tags that have a category page. Blog posts pull a three-stall peek and the external score for markets they mention (`src/lib/blog-market-peeks.ts`).

Market detail joins schedules, stalls, vendors, posts, and reviews. Contact phone and email come from `get_listing_contact`, not the public row. Sibling halls cross-link. The Leslieville indoor slug redirects onto the outdoor host. Vendor detail joins menus, halls, schedules, reviews, and posts that mention the stall. Halls are ranked by `rankVendorMarkets`. The stall menu groups by `menu_section` when any item has one. A menu item with a picture shows that square beside the name. Buy links render when `VENDOR_SALES_OPEN`, Stripe is configured, and `can_buy` is true. Alcohol rows offer Reserve instead of Buy.

### Products and find pages

Empty `/products` is an aisle page: six tiles, chips for the other aisles plus Breakfast, a find-page grid (featured or A–Z, six at a time), and a collapsed directory. Cards link to `/find/{slug}`. Slugs in `FIND_SLUGS_AT_PRODUCTS` stay in `FIND_PAGES` for search and are not linked, because they 308 back to `/products`. `?aisle=` and `?sort=name` filter that directory. A query calls Postgres `search_products`, cached 60s, page size 40, and replaces the aisle page with the vendor lists. Filters: selling today, market slug, weekday. Those need a query. Sorts on the results: best match, next open, price, name. Name matches that are not already product hits show as vendors. Alcohol prices are hidden. A pickup filter is a comment only. It is not in the UI. Photos come from `product_photos` when a row exists; otherwise the card is a paper plate. A product row wins over the aisle row.

When the query is a `search_terms` row, that term is used whole (`sweet corn` stays corn). Otherwise the query is split left to right into the longest known phrases. Singular/plural variants (`s`, `es`, `ies`→`y`) are tried when the typed phrase is not a term. Each term must match (AND). Classifiers on one term are alternatives (OR). Words that are not a term must appear in the item name. A query that matches no term stays on the name, synonym slug, category-only-when-the-query-is-the-category, and trigram path. A classifier hit may include a null `product_category` and a non-food category. When the query has terms, a weight-3 tag match ranks above a name that merely contains the query. Find pages still match exact slugs and do not read this graph. `search_products` also returns `image_url` for the menu row. Find rows read the same column from `published_menus`. The home sample and saved products use it too. The bytes stay on Supabase. The page only puts the public URL in an `img`.

Each find page matches exact `vendor_menus.product_slug` values on `published_menus`.

Three search layers: directory text (`searchDirectory`, name bands in `src/lib/search-rank.ts`, product and cuisine nouns expand to tags), product search (`/products`), and find pages.

### Feed

Home tape and `/feed` share `FloorItem`s from posts and reviews. Filters are client-side (`filterFeed`): text, market, vendor, tag, sort new/old/score. Composer `composeFloorNote` → `createPost`. Body is encoded by `encodeFloorBody`: text, `#tags`, `@vendorSlug`, `★rating` (1–5), `$:priceLevel` (1–3). A vendor tag must be on that market’s roster. Limit 10 posts per user per 24 hours, body under 2000 characters, up to 8 photos. Guests see a sign-in overlay and cannot submit. Users delete their own posts. Flag and unflag are admin-only. Flagged notes stay out of public reads.

### Saves

Kinds: `market`, `vendor`, `blog`, `listing` (blog hour chips), `product`. Signed-in clicks call `persistSave`, `persistListingSaves` / `persistListingSave`, or `persistProductSave`. Unsaving a blog also deletes its listing saves. A product save requires the vendor to be in `published_vendors`. `mergeSaves` caps 200 new rows.

Guests stash one pending save in `sessionStorage` (`mr-pending-save`) and open `GuestSignInSlip`. After login, `SavesHydrator` merges leftover `localStorage` `mr-saves` (legacy key `mr-keeps`) and flushes the pending save. Guest saves do not last as a list. There is no day-plan ticket. `src/lib/day-plan.ts` only formats hours.

### Auth, onboarding, account

Signup: display name, email, password (min 8, must match), or Google (`guardGoogleAuthorize`; consent host must be `auth.marketregular.com`). Confirm email if no session comes back. Login: password, Google, forgot password (`requestPasswordReset` → `/auth/callback` → `/account/password`). `safePath` limits `next`. Bot check can reject signup and posts. Sign-in is rate-limited (`takeSignInSlot`). Nothing in the app calls `signInWithOtp`. Magic-link types are accepted by `verifyEmailOtp` if a link arrives. SMS, passkeys, and MFA are off in local `supabase/config.toml`.

Onboarding writes `profiles.username` (reserved words in `src/lib/username.ts`: admin, api, help, localgovy, marketregular, support, www), `favorite_market_slugs`, three market saves, and `stamp_onboarded_at`. Step 3 can email the week plan.

Header, once the session cookie is present (`src/components/header-account.tsx`): display name → `/account`; “Your market” when `has_owned_market()`; “Your stall” when `has_owned_vendor()`; “Admin” when `is_admin()`. Those RPCs are not the same as `profiles.role`. A market operator stays `user` and still sees “Your market”. Guests see “Sign in”, `rel="nofollow"`, with `next` set to the current path.

Account sections, in order: Orders (up to 40, status paid / partially refunded / refunded), This week (saved markets), Selling today (saved vendors), Saved, Leave a review, Your reviews (delete own post), Name and sign-in (display name, handle, password, sign out), Your vendors this week, Portals (applications and owned listings), Delete account. Delete must type `delete`, plus the current password or a sign-in within 10 minutes. It removes the auth user and post photos. Order rows stay. `buyer_id` is set null.

The home walkthrough (`HomeWalkthrough`) dismisses into `localStorage` `mr-home-walkthrough`. It is not account state.

Week email (`emailVisitPlan`): up to 3 slugs, else `favorite_market_slugs`. Resend. Subject “This week’s markets — MarketRegular”. Cooldown 1 hour on the profile, plus mail slots 1/hour and 3/day. Returns “not set up yet” without Resend env.

Google’s consent screen must use `https://auth.marketregular.com/auth/v1/callback`. `guardGoogleAuthorize` allows that host and the hosted project `pxsndrlptceafhsxfays.supabase.co`, plus loopback outside production. Checkout return URLs use `originFromHost` and fall back to the public site unless the host is localhost, `127.0.0.1`, `marketregular.com`, or a subdomain of it (`src/lib/site-host.ts`). Analytics drops `/auth` URLs and strips `code`, `token_hash`, `id_token`, `access_token`, and `refresh_token`. An inline script moves the OAuth hash into `sessionStorage` `mr-oauth-hash` before analytics runs.

BotID: signup, posts, and portal forms require `isHumanRequest` (production also requires the `x-is-human` header). Sign-in uses `isBlockedBot`, which fails open if the check throws, so an outage does not lock accounts. Development bypass still passes.

### Browser state

| Key | Store | What it holds |
| --- | --- | --- |
| `mr-saves` | localStorage | Client save snapshot. Merged to the server after sign-in |
| `mr-keeps` | localStorage | Legacy save key. Read once, then removed |
| `mr-saves-dropped` | sessionStorage | Unsave tombstones until the server write lands |
| `mr-pending-save` | sessionStorage | One guest save across the login redirect |
| `mr-home-walkthrough` | localStorage | Walkthrough dismissed |
| `mr-nav-cur`, `mr-nav-prev`, `mr-nav-auth` | sessionStorage | Back button history. Auth crossings do not count as a previous page |
| `mr-oauth-hash` | sessionStorage | OAuth fragment, scrubbed from the URL |
| `mr-auth-next` | cookie | Safe `next` path |
| `mr-password-recovery` | cookie | User id that opened a recovery link |
| `mr-portal-org` | cookie | Organization name for a portal signup, 1 hour |
| `mr-auth-cookie`, `mr-signin-slip` | window events | Header and the guest slip react without a reload |

### Buy path

The shopper path is: signed-in `/vendors/{slug}/buy/{itemId}` → `placeStallOrder` checks the shown price and `parseCheckoutDetails` (pickup or preorder, quantity 1–20, note ≤ 500) → `startStallCheckout` inserts `orders` status `pending` and redirects to Stripe Checkout on the stall’s connected account → success lands on `/vendors/{slug}/orders/{orderId}?session_id=cs_…`, where `confirmStallCheckout` marks it paid. The webhook is the durable path. Cancel returns `?cancelled=1`. Alcohol skips the card and inserts `reserved`. Delivery is refused. Buyer email is snapshotted on the order for the stall.

```mermaid
flowchart LR
  menu[Menu row] --> buy[Buy page]
  buy --> order[orders pending]
  order --> stripe[Stripe Checkout on connected account]
  stripe --> webhook[Webhook]
  webhook --> paid[orders paid]
  paid --> fee[platform_fees ledger]
```

## Vendor pipeline

### Claim

1. Public `ListingPortalCta` on `/vendors/[slug]`. If someone else owns it, the page says so. Otherwise the link is `/vendor?request={id}`.
2. Signed-out `/vendor` shows `PortalSignupForm` (`signUpForPortal`) and login. Email signup collects name, password, and either the listing id or an organization name. An immediate session calls `filePortalApplication`. If email confirmation is required, intent is stored as `app_metadata.portal_signup` plus an `mr-portal-org` cookie (1 hour). `verifyEmailOtp` then files the application.
3. Google sign-in sets `next` to `/vendor?request={id}` (or `/market?request={id}`). The PKCE callback files that listing with `fileRequestedListing`, and files `app_metadata.portal_signup` with `completePortalSignup`. Email confirmation files the same stored intent from `verifyEmailOtp`. The portal page does not file a request while it renders.
4. `submitPortalApplication` → `filePortalApplication`: published listing, not owned by someone else. Rate limits `claim` (3/hour, 10/day) and `claim_ip` (20/hour, 40/day). One pending row per user and kind. The insert checks signup replay history in the same transaction, so automated retries cannot reopen a decided request. Applicants can still reapply from the form.
5. Notice email goes to `CLAIM_INBOX`. The applicant is told they will be emailed when the listing is assigned.
6. Admin `/admin/applications`: intent `find` searches listings. Intent `assign` calls `assign_portal_application` (service role). When the stall has no owner, it sets `claimed_by`, then sets `selling_approved` in a second statement (the ownership trigger clears it when `claimed_by` changes). Assigning the same owner again leaves `selling_approved` as it is. It sets `profiles.role = vendor` unless the profile is `admin`, and marks the application approved. Intent `create` makes a published vendor from the organization name and assigns it. Then `sendVendorPortalMail` links to `/vendor/{id}?view=payments`. A one-time password signs in through `/account/password` and returns to that Payments page. Intent `reject` calls `reject_portal_application` and `sendPortalDeclineMail`.
7. Direct assign from the vendor editor: `assignVendorOwner` calls the `assign_vendor_owner` RPC. The person must already have signed up. The RPC assigns the vendor and approves any pending vendor request together. Selling turns on only when the stall gains an owner. Then the portal email.
8. Legacy `decideClaim` can still issue a one-time password. The login link returns to Payments after the password is chosen. Approving a vendor claim with no previous owner also sets `selling_approved`.

A pending request for a market-created stall freezes its profile (`stall_request_pending`).

### Editor (`/vendor/[id]`)

Shown only when `my_vendor_portal()` includes that id. Otherwise 404.

### Spreadsheet import

The market and vendor editors can open a spreadsheet check when `OWNER_IMPORT_PREVIEW=1` and the listing id is in `OWNER_IMPORT_COHORT`. The cells stay in the noindex `/owner-import` frame; `/preview/smart-import` is a development fixture. Vendor price writes also require `OWNER_IMPORT_PRICE_WRITES=1`. They update the price on an existing item that is not for sale and is not alcohol. They do not add items or change a market roster. See `docs/smart-import-verification.md`.

| Section | Action | Writes | Limits |
| --- | --- | --- | --- |
| Updates | `saveOwnedMaintenanceOptOuts` | Upkeep choice. “I update this myself” saves every vendor key, “I pick the sections” saves the picked keys, MarketRegular saves none | — |
| Profile | `saveOwnedVendor` | Name (1–200, unique case-insensitive), about ≤ 4000, phone, public email, website, Instagram, TikTok, Facebook, tags | Tags cap 24, pattern `[a-z0-9]+(-[a-z0-9]+)*`, each ≤ 40. Slug stays |
| Logo | `uploadOwnedLogo` / `clearOwnedLogo` | `listing-marks` | JPEG/PNG/WebP, ≤ 5 MB, magic-byte check |
| Menu | `saveOwnedMenuItem` / `deleteOwnedMenuItem` / `renameOwnedMenuSection` / `moveOwnedMenuSection` | Name ≤ 160, description ≤ 2000, price 0–$10,000 or empty, season ≤ 120, dietary cap 12, section (existing name, new name ≤ 40, or none). An existing item also sends the revision loaded in the form. Rename and reorder call `set_owned_menu_sections` | Cap 80 items. At most 5 named sections. Sale columns are written while `VENDOR_SALES_OPEN` is true. Delivery is stored false |
| Markets | `saveOwnedStall` / `deleteOwnedStall` / `searchPortalMarkets` | Stall label ≤ 80 and days the market is actually open | Cap 40 halls. Removing the last hall hides the public page unless the slug is in `UNAFFILIATED_VENDOR_SLUGS` |

The owner cannot publish, unpublish, change the slug, or set `selling_approved`.

### Selling

The selling block renders because `VENDOR_SALES_OPEN` is true. It shows admin approval, Connect onboarding, the fee taken on each order, and recent orders.

The live gate:

1. Assigning a new owner sets `selling_approved`. Assigning the same owner again does not turn it back on. The admin checkbox on `/admin/vendors/[id]` can turn it off. Owners cannot set it.
2. `beginStallPayments` → `createStallAccount`. Stripe v2 account, country CA, currency CAD, dashboard `express`, card payments requested. Stripe collects card-processing fees and losses. The platform takes its fee as `application_fee_amount` on the direct charge. Row in `vendor_stripe_accounts`.
3. Embedded Connect (`StallConnect`) uses `POST /api/stripe/account-session`. Capabilities refresh via `refreshStallCapabilities` and webhook `account.updated`.
4. `can_buy` is: published vendor, `selling_approved`, `for_sale`, price ≥ $1.00, pickup or preorder, a published roster market, and either an alcohol category, `contains_alcohol`, or `card_payments_active`.
5. The platform fee is the application fee on that charge. See Money pipeline.

## Market pipeline

Claim is the same shape as a stall, with `/market?request={id}`, `sendMarketPortalMail`, and `assignMarketOwner`. Assigning a market does not change `profiles.role`.

### Editor (`/market/[id]`)

| Section | Action | Writes | Limits |
| --- | --- | --- | --- |
| Updates | `saveOwnedMaintenanceOptOuts` | Upkeep choice. “I update this myself” saves every market key, “I pick the sections” saves the picked keys, MarketRegular saves none | — |
| Profile | `saveOwnedMarket` | Name, about, phone, email, links, tags | Address, city, province, and postal are shown and not written. The pin is admin-only |
| Logo | `uploadOwnedMarketLogo` / `clearOwnedMarketLogo` | `markets/{id}/` | Same file rules as a stall |
| Hours | `saveOwnedSchedule` / `deleteOwnedSchedule` | Weekday, open before close (`HH:MM`), optional season `MM-DD`–`MM-DD` (29 Feb allowed), notes ≤ 500 | Cap 24. Cannot drop a weekday a roster stall still uses |
| Roster | `saveMarketRoster` / `deleteMarketRoster` / `searchPortalVendors` | Stall label and days on `market_vendors` for a published vendor | Cap 200 |
| New stall | `createMarketVendor` | Published vendor, slug from `portal_vendor_slug`, `created_by_market_id` set, unclaimed, `selling_approved` false | Cap 80 created stalls |
| Edit created stall | `saveMarketVendorProfile`, logo upload/clear | Profile only while unclaimed and no pending request | Blocked once claimed |
| Remove | `deleteMarketRoster` | Returns `kept`, `kept:market`, `kept:order`, `kept:request`, `kept:review`, or `deleted` | A market-created unclaimed stall with no other hall, order, pending request, or review is deleted. Claimed or directory stalls only lose the roster row |

Both sides can write the same roster row: the vendor through `save_owned_stall`, the market through `save_market_roster`. The market portal has no products, orders, Stripe, or selling switch.

## Admin pipeline

Gate: `src/app/admin/layout.tsx` → `requireAdmin()` (`src/lib/admin.ts`): session, `rpc('is_admin')`, then the service-role client. Non-admins redirect to `/`. Missing Supabase shows a setup note.

Nav: Overview, Markets, Vendors, Updates, Moderation, Applications, Saves.

| Page | Action | Effect |
| --- | --- | --- |
| `/admin` | Read | Counts published markets (season aliases excluded), published vendors, unflagged posts, pending applications plus pending claims |
| Markets | `saveMarket`, `deleteMarket`, `saveSchedule`, `deleteSchedule`, `linkVendorToMarket`, `unlinkVendorFromMarket`, `assignMarketOwner` | Full listing including address, pin, geofence, featured, status, slug, external rating. Slug edits record aliases |
| Vendors | `saveVendor`, `deleteVendor`, `saveMenuItem`, `assignMenuItemSection`, `renameMenuSection`, `moveMenuSection`, `deleteMenuItem`, `assignVendorOwner`, `setVendorSelling` | Same without place and featured. Menu items can be grouped into at most 5 named sections (`set_menu_sections`, service role). Selling checkbox writes `selling_approved`. Checkout still needs `can_buy` |
| Updates | Read, `manualListings` and `sectionListings` in `src/lib/maintenance-sections.ts` | Vendors and markets updated manually, and listings that picked sections. Directory upkeep skips a manual listing and skips a picked section. The listing forms set the same choice. Admin saves refuse a kept section unless the form checks a maintenance override |
| Moderation | `flagItem` / `unflagItem` | Latest 50 posts and reviews plus every flagged row |
| Applications | `decideApplication`, `decideClaim` | Assign or reject. Failed claim mail used to redirect to `/admin/claims`, which now redirects to this page |
| Saves | Read | Grouped by person, email from `auth_emails_for_users` |

Owner assignment looks up `auth_user_id_for_email`. The person must already have an account.

## Money pipeline

Website checkout is available to claimed vendors. Assigning a new owner turns selling on. Assigning the same owner again leaves an admin's off switch in place. The admin checkbox on `/admin/vendors/[id]` can still turn one stall off. The default commission is 4% of the item subtotal (`DEFAULT_COMMISSION_BPS`) plus $0.25. A stall override can change the basis points and the flat amount from 0 to 10000 cents. The shopper also pays a service fee of 50 cents under $15, or 99 cents at $15 and up. Those three amounts are the Stripe application fee on a direct charge. The order records the actual Stripe fee, and the ledger acknowledges the outstanding work atomically. A vendor-caused full refund voids the fee, including a vendor cancellation after confirmation. A shopper-requested refund keeps the 4% and $0.25. The platform fee is returned only after the card refund has stayed succeeded for 15 minutes, because Stripe can report success and then fail the refund. `startFeeCheckout` does not open a second Checkout. `earned_on` is the Toronto date of payment. The hourly cron is `0 * * * *` on `/api/orders/sweep` (`vercel.json`, `CRON_SECRET`).

Same-day pickup needs a rostered, in-season window at the selected market. The buyer sees the window before payment and Checkout expires by its close. A preorder needs a pickup time during the selected stall's market hours before confirmation. An unconfirmed order is cancelled at its pickup close or after 24 hours, whichever comes first. The same submitted checkout attempt reuses its order and Checkout Session. Pausing in Admin stops new sessions and expires open ones; the sweep retries interruptions and still reconciles payments that completed before they could be closed.

Webhook `POST /api/stripe/webhook` verifies the raw body with `STRIPE_WEBHOOK_SECRET` or `STRIPE_CONNECT_WEBHOOK_SECRET`. Signed deliveries in the wrong mode and handler failures return 500 so Stripe retries.

| Event | Effect |
| --- | --- |
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | Dispatch to web order, cart charge, and legacy fee checkout handlers; each checks its own session |
| `checkout.session.expired`, `checkout.session.async_payment_failed` | Expire matching pending web or cart orders |
| `charge.refunded` | `applyStallRefund` → `refunded` or `partially_refunded`, adjust the fee |
| `refund.updated`, `refund.failed`, legacy `charge.refund.updated` | `applyRefundUpdate` reconciles successful refunds and handles failed or canceled ones |
| `charge.dispute.created`, `charge.dispute.funds_withdrawn`, `charge.dispute.closed` | Record or clear the dispute; a lost dispute reconciles the returned amount |
| `account.updated`, `capability.updated`, supported Accounts v2 thin notifications | `syncAccountEvent` refreshes `card_payments_active` and `payouts_active` |

Checkout and refund handlers bind events to stored sessions or payment intents. Currency must be CAD. Admin `setVendorSelling` flips `selling_approved`. Checkout still needs `can_buy`.

The hourly sweep reconciles stale `refund_pending` orders against Stripe, retries outstanding application fee work regardless of refund status, sends confirmation reminders, and applies confirmation and pickup deadlines. It checks up to 200 card-inactive accounts in least-recently-checked order. The route returns 500 for a sweep failure and logs the error. A missing or rejected Stripe key triggers an ops email; the route still attempts the sweep and returns 503 if the sweep itself does not fail.

### Website cart

The market, products and vendor pages share one cart. Checkout stays off until `checkout_settings.mode` is `test` or `open`. `off` stops new cart payments without a deploy. Open Stripe sessions still settle. Each vendor, market and pickup date is its own payment on that vendor's Stripe account. Guests check out with a name and email. The order page opens from a signed link. Phone app checkout stays closed.

`resolveOffers` is the only availability answer. Buy controls use `BuyAction`. Cart orders confirm, refund and hand over on `vendor_charges`. Refund cents are recalculated from Stripe's full refund list. A finished refund stays finished: later checks do not reopen it or send another email. `claim_cart_refund_mail` sends one letter for each higher refunded total. Guest links use `/orders/{id}/open?t=` and an HMAC cookie.

`supabase/migrations/20261230060000_cart_order_fixes.sql` adds `refund_actor`, `refund_mailed_cents`, `refund_failed_at` and `dispute_lost_cents`, plus `expire_cart_charge`, `abandon_cart_payment`, `cancel_cart_reservation` and `claim_cart_refund_mail`. `supabase/migrations/20261230070000_cart_mail_outbox.sql` queues each cart email in `cart_mail_jobs` in the same transaction as the charge change. The hourly sweep sends unfinished jobs, retries a failed whole-order refund once a day, and reads pending, refund pending, fee pending, unconfirmed, and pickup reminders after 5 PM Toronto. Pay retrieves the Checkout Session after create and never expires a session another request already linked.

### App checkout (closed)

`APP_CHECKOUT_OPEN` is `false`. `POST /api/app/checkout`, `POST /api/app/purchases/{id}/confirm`, and `POST /api/app/charges/{id}/cancel` return 503. Catalog and purchase reads stay open. Do not flip the flag until these cart bugs are fixed:

- Recording a paid cart charge is two writes. A retry sees `vendor_charges.status = paid` and skips the order lines, so a captured charge can stay `pending` forever.
- The hourly sweep only reconciles `orders.stripe_checkout_session_id`. Cart sessions live on `vendor_charges`, so a missed webhook is not repaired.
- Cart application-fee refunds ignore `refund_cause`. A shopper cancel returns the 4% and $0.25. A partial refund returns none of the 4% on that line.
- Cancelling a cart charge marks it `expired` without expiring the Stripe Checkout Session, so a later completion can mark it paid.
- Checkout has no client idempotency key, so a retried POST opens a second charge.
- Order rows store a $0 service fee. The paid email and the vendor page then show $0. The real fee is on `vendor_charges`.
- An app reservation does not email the stall.
- Two cart lines whose remainder is the same amount, with or without the service fee, can take each other's refund. The sweep then records the line instead of refunding it.

### Payment release

1. Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. A Stripe sandbox can be used to rehearse the manual checks without a live charge.
2. Record the current production deployment ID as the app rollback point. Production already records `atomic_vendor_assignment` and `web_refund_recovery` as `20261204004620` and `20261204004624`. Do not replay them or the earlier `assign_approves_selling` and `selling_on_new_owner` migrations. For the pilot, verify the existing schema, then apply `vendor_selling_requires_admin_opt_in`, `web_checkout_pilot_order_state`, and `allow_portal_signup_rpc` in that order. Verify the migrations before promoting the new app. Existing vendor approvals are preserved; check the approved cohort before enabling new offers.
3. Confirm Production has the intended Stripe `STRIPE_SECRET_KEY` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, the matching destination secrets `STRIPE_CONNECT_WEBHOOK_SECRET` and `STRIPE_WEBHOOK_SECRET` for configured endpoints, and `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM`, and the Supabase server credentials and Data API gate from `.env.example`. Use sensitive environment variables for server-side secrets; do not put their values in code, logs, or release notes.
4. In Stripe Workbench verify the enabled connected-account snapshot destination points to `https://www.marketregular.com/api/stripe/webhook`. Keep `charge.refunded` and legacy `charge.refund.updated`, and add `refund.updated` and `refund.failed` alongside existing Checkout, dispute, and account subscriptions. With the intended `STRIPE_SECRET_KEY` loaded securely, run `node --experimental-strip-types scripts/check-stripe-live.ts`. For Production, confirm `key: live`, a CA platform, an enabled connected-account snapshot destination reporting `missing=none`, and a passing preview API check. The checker reads Stripe configuration; it does not test the deployed signing secrets or cron.
5. Promote the release with `APP_CHECKOUT_OPEN` still `false`. Verify successful signed webhook delivery and the authenticated hourly sweep (`200` with `ok: true`) in Stripe/Vercel. All three app payment POSTs should still return 503 with CORS, while catalog and purchase reads remain available.

Manual smoke expectations:

- In an isolated Supabase database with synthetic listings and users, use a Stripe sandbox with test-mode keys and its own connected-account webhook signing secret, and use controlled buyer and vendor inboxes. Do not mix the sandbox with production Supabase, Stripe or mail credentials. Set `NEXT_PUBLIC_SITE_URL` to the environment under test so Checkout returns there.
- Test a newly assigned stall: selling stays off until an admin approves it. Complete embedded Connect onboarding and verify both card and payout readiness. Publish an eligible offer. Disable selling while a checkout is open; verify new purchases stop, the open session expires, and already-paid orders can still be refunded. Reassigning the same owner leaves selling off. An eligible alcohol item reserves without a card charge.
- Complete a small CAD web checkout with a controlled stall and shopper. Verify the paid receipt, vendor order, buyer/vendor email, and one fee entry. Resend the same signed event in the sandbox and verify it does not create another order or fee. Abandon a session and check that expiry does not mark it paid.
- Test shopper cancellation, vendor decline, and both refund reasons after confirmation on separate eligible orders. Match Stripe’s refund and application-fee refund to the order and fee ledger. In the sandbox also exercise partial, pending, and failed refunds; verify recovery after an interrupted fee write and a missed webhook. Retrying or replaying one purchase must leave one charge, one order, and one fee entry.
- Test an out-of-season or closed market, the closing-time boundary, and a scheduled preorder. Check that the pickup time on screen is the one stored with the order and that the buyer can report a vendor no-show during the confirmed window.

Agree on a live smoke test separately after the sandbox checks pass. Choose one consenting vendor and confirm they can fulfill the offer. Confirm the vendor's tax treatment and the platform service fee against the terms and the receipt: Checkout does not add tax automatically. With default fees, a CAD $1.00 item charges $1.50 and produces a $0.79 application fee. Save the order reference and check the Stripe charge and signed delivery, the paid order and single fee entry, vendor confirmation, and payout to the vendor. A confirmed shopper-requested refund returns $1.50 to the shopper and retains $0.29 in the fee ledger. A vendor decline returns $1.50 and retains no application fee. Don't invite additional vendors until the deployed flow, hourly sweep, and payout pass.

For the Dec 3 payments release (`abdf7e4`), the prior production deployment was [80079fa](https://vercel.com/local-govy/marketregular/4uS3fvpoDcLnnGmFAyEcpYbNMzBC).

If the web checkout, signed deliveries, or cron regress, promote the recorded known-good app deployment and verify deliveries and cron again. Leave the forward migrations in place; correct any database issue with a new migration. Check for pending refunds and fee work before rollback or manual intervention. Legacy pending orders without an attempt ID and attempts past the Stripe replay window are reconciled from Stripe history but do not trigger a new automated refund; investigate those alerts before issuing money manually.

## Content, SEO, mail, and services

### Content

Blog: nine files in `content/blog/`. Frontmatter `title`, `description`, `date`, optional `kicker`. Weekend guides whose slug or title matches “this weekend” drop off the public list and the sitemap after 9 days. The post URL still generates with `index: false`. In-article market chips save listings.

Find pages: 100 static routes, each `*-toronto`. Food categories only.

Tag vocabulary for filters (not all of these have a landing page): `PRODUCT_TAGS`, `AMENITY_TAGS`, `RECORD_TAGS`, `COUNTRY_TAGS` in `src/lib/constants.ts`.

### SEO

Sitemap (`src/app/sitemap.ts`, `publicSitemapEntries`, revalidate 1h): `/`, `/markets`, `/products`, day hub, open today, 7 days, every category, every find page that does not 308 to `/products`, `/events`, `/feed`, `/about`, `/blog` and public posts, each published market, each vendor that `vendorHasSubstance` would index (about, menu, feed, review count, phone, email, or a social/website link). Privacy, terms, and `/login` stay off it. Drops robots-disallowed paths and redirect sources.

Robots (`src/lib/robots-policy.ts`): allow `/`, `/markets`, `/vendors`. Disallow exact `/admin`, `/account`, `/vendor`, `/market`, `/auth`, `/onboarding`, `/saved`, `/kept` using `$` plus a trailing slash and `?`, so `/vendors` and `/markets` stay open. Signup, login, privacy, and terms stay crawlable and noindex.

`X-Robots-Tag: noindex` from `next.config.ts` on `/admin`, `/account`, `/vendor`, `/market`, `/signup`, `/onboarding`, `/auth`, `/saved`, `/kept`, `/owner-import`, `/app/return`. `/login` uses `noindex, follow`. Privacy and terms use `noindex, follow` from the same header list.

JSON-LD: Organization, WebSite, homepage WebPage, breadcrumbs, ItemList, market LocalBusiness, vendor, BlogPosting. Google site verification when `GOOGLE_SITE_VERIFICATION` is set.

### Mail

| Mail | When | To |
| --- | --- | --- |
| Supabase confirm and reset | Signup, password reset | The account |
| `sendPortalApplicationNotice` | Application filed | `CLAIM_INBOX` |
| `sendVendorPortalMail` | Stall assigned or claim approved | Applicant. Subject “Welcome to MarketRegular, {Vendor Name}!” Reply-To `noah@marketregular.com` |
| `sendMarketPortalMail` | Market assigned or claim approved | Applicant. Subject “Welcome to MarketRegular, {Market Name}!” Reply-To `noah@marketregular.com` |
| `sendPortalDeclineMail` | Application rejected | Applicant |
| `sendOrderMail` | Paid, reserved, confirmed, declined, refunded, reminder, pickup | Shopper and stall, depending on the kind |
| `sendRefundFailedAlert` | A refund failed or needs manual review | `CONTACT_EMAIL` |
| `emailVisitPlan` | Account or onboarding asks | The signed-in user |

Resend uses `RESEND_API_KEY` and `RESEND_FROM`. A failed portal email is reported to admin after the database change is already committed. No push, SMS, or in-app inbox. Order mail is sent from this app. Stripe may also receipt the buyer.

### Rate limits (`mail_sends`)

| Kind | Hour | Day | Used by |
| --- | --- | --- | --- |
| `claim` | 3 | 10 | Portal application, per key |
| `claim_ip` | 20 | 40 | Portal application, per IP |
| `visit` | 1 | 3 | Week email |
| `catalog` | 60 | 400 | Directory slices, product search, and paging |
| `signin` | 15 | 40 | One email |
| `signin_ip` | 60 | 300 | One address |

### Services

| Service | Use |
| --- | --- |
| Supabase | Auth, Postgres, storage, Realtime, `pg_cron`. URL in `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_URL`. Publishable key (`sb_publishable_...`) in `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_ANON_KEY`. Secret key (`sb_secret_...`) in `SUPABASE_SERVICE_ROLE_KEY`. Legacy JWT anon and service-role keys are disabled. Service-role HTTP calls also send `MARKETREGULAR_DATA_API_GATE` |
| Vercel | Host, region `yul1` only (`vercel.json`). Analytics. IP header `x-vercel-forwarded-for` for rate limits. Hourly cron `GET /api/orders/sweep` |
| Stripe | Connect and Checkout. Sales are on when the stall `can_buy` |
| Resend | Transactional mail |
| Google | OAuth through Supabase at `https://auth.marketregular.com/auth/v1/callback`. Search Console verification. Analytics. Directions are Google Maps URLs. No Maps API key. `GOOGLE_OAUTH_CLIENT_ID` is documented and not read by app code |
| BotID | Signup and portal forms (`src/lib/bot-check.ts`). Sign-in only blocks a positive bot verdict |
| MapLibre / OpenFreeMap | Map rendering (`src/lib/maps.ts`) |

The only HTTP webhook in the app is Stripe’s. Vercel cron hits `/api/orders/sweep` hourly. The database also runs the nightly census, plus triggers that refresh it on directory writes.

Directory data path: live reads go through `published_*`. `scripts/import-toronto-markets.ts` (`npm run seed:import`) rewrites the bundled TypeScript seed from JSON. `scripts/generate-seed-sql.ts` (`npm run seed:sql`) emits `supabase/seed.sql` for launch-city rows. Those files are not a mirror of the live catalog. `scripts/tag-vendor-countries.ts` emits SQL to append country tags and skips vendors updated manually or vendors that picked the tags section.

## Status ledger

| Feature | Status | Where |
| --- | --- | --- |
| Directory, market and vendor pages, day, tag, open today | live | `src/app/markets`, `src/app/vendors/[slug]` |
| Calendar | live | `src/app/events` |
| Product search and find pages | live | `src/app/products`, `src/app/find` |
| Feed and posts | live | `src/app/feed`, `src/app/actions/presence.ts` |
| Older reviews table | legacy | Shown. Composer writes `posts` |
| Saves | live | `src/app/actions/saves.ts` |
| Day planner / “add to ticket” | absent | Do not add one. `src/lib/day-plan.ts` is hour formatting |
| Shopper onboarding | live | `/onboarding` |
| Google and password auth | live | `src/app/actions/auth.ts` |
| Magic-link form | absent | OTP confirm accepts the type if a link is sent |
| Week email | live | Needs Resend |
| Vendor and market portals | live | `/vendor`, `/market` |
| Portal applications | live | `portal_applications` |
| Legacy claims | legacy | `claim_requests`. Admin can still decide them |
| Upkeep choice | live | Portal and admin listing forms, admin Updates. The seeder reads `upkeep` |
| Menu and roster editing | live | Sale flags follow `VENDOR_SALES_OPEN` |
| Public Buy, Connect onboarding | live | `can_buy` and an active card account. Alcohol reserves |
| Separate fee checkout | absent | The fee is taken on the paid order |
| Order fulfillment states beyond paid/refunded | live | Confirm, decline, refund, and pickup time. `ready_at` is set when the vendor confirms |
| Order email from this app | live | `src/lib/order-mail.ts` |
| Live “selling now” toggle | absent | Computed from schedules |
| Market address and pin in the portal | absent | Admin only |
| Staff accounts | absent | One `claimed_by` |
| `/contact` | redirect | `/` |
| `/vendors`, `/search`, `/kept` | redirect | `/markets`, `/products`, `/saved` |
| Pickup filter on products | absent | Comment only |
| Leslieville roster on the hall page | absent | `publishesVendorRoster` |
| Thin vendor pages in the index | absent | noindex, follow |
| Find pages under 5 vendors | absent | noindex |
| Stale weekend blog posts | legacy | URL stays, noindex, off the sitemap |
| Guest save list | absent | One pending save survives the login redirect |
| Age gate | absent | Privacy copy says not for under 13. No check in code |
| iOS app | absent | Catalog routes under `/api/app` are open. Checkout, confirm, and cancel return 503 while `APP_CHECKOUT_OPEN` is false |
| On-site verified posts | absent | `verified_on_site` is always false. The Leslieville stamp is separate |
| Geofence as a visit proof | absent | Composer suggestion only. Default radius 250 m, admin-editable |
| Realtime tape | live | `LiveFeed` subscribes to `posts` inserts. Directory cache is 1 hour |
| Product search outside food categories | live | Classified items of any category. Pet-food needs a pet query |
| Sibling halls merged into one URL | absent | Only the Leslieville indoor slug is a season alias |

## File index

| Pipeline | Files |
| --- | --- |
| Request and session | `src/proxy.ts`, `src/lib/supabase/middleware.ts`, `next.config.ts` |
| Directory reads | `src/lib/data/catalog.ts`, `src/lib/data/local.ts`, `src/lib/directory-page.ts`, `src/lib/directory-cache.ts`, `src/lib/revalidate-directory.ts`, `src/lib/find-paths.ts`, `src/lib/landing.ts`, `src/lib/schedule.ts`, `src/lib/open-state.ts`, `src/lib/product-visit.ts`, `src/lib/vendor-week.ts`, `src/lib/vendor-tags.ts`, `src/lib/listing-siblings.ts`, `src/lib/season-fold.ts` |
| Product search | `src/lib/data/product-search.ts`, `src/data/find-pages.ts`, `src/app/products/screen.tsx` |
| Saves | `src/app/actions/saves.ts`, `src/lib/saves.ts`, `src/components/save-button.tsx` |
| Posts | `src/app/actions/presence.ts`, `src/lib/floor-note.ts`, `src/lib/feed-filter.ts` |
| Auth and onboarding | `src/app/actions/auth.ts`, `src/app/actions/onboarding.ts`, `src/lib/onboarding.ts`, `src/lib/password-gate.ts`, `src/lib/username.ts` |
| Vendor portal | `src/app/actions/vendor-portal.ts`, `src/components/vendor-portal-editor.tsx`, `src/lib/vendor-portal.ts`, `src/lib/menu-sections.ts`, `src/components/menu-section-fields.tsx`, `src/components/menu-sections-board.tsx` |
| Market portal | `src/app/actions/market-portal.ts`, `src/components/market-portal-editor.tsx`, `src/lib/market-portal.ts` |
| Applications | `src/app/actions/portal-application.ts`, `src/lib/portal-application-mail.ts`, `src/lib/vendor-portal-mail.ts`, `src/lib/market-portal-mail.ts` |
| Admin | `src/app/actions/admin.ts`, `src/app/admin/`, `src/components/admin/vendor-menu.tsx`, `src/lib/admin.ts`, `src/lib/maintenance-sections.ts` |
| Money | `src/lib/selling.ts`, `src/lib/stall-payments.ts`, `src/lib/stripe.ts`, `src/app/actions/selling.ts`, `src/app/api/stripe/` |
| Week email | `src/app/actions/visit-plan.ts`, `src/lib/visit-plan.ts`, `src/lib/visit-plan-limit.ts` |
| SEO | `src/lib/seo.ts`, `src/lib/sitemap-entries.ts`, `src/lib/robots-policy.ts`, `src/app/sitemap.ts`, `src/app/robots.ts` |
| Blog | `content/blog/`, `src/lib/blog.ts` |
| Rate limits | `src/lib/mail-limit.ts` |
| Constants | `src/lib/constants.ts`, `src/lib/launch.ts` |
| Public errors and hosts | `src/lib/public-error.ts`, `src/lib/site-host.ts`, `src/lib/google-oauth-host.ts`, `src/lib/analytics.ts` |
| Behavior locks | `npm test` runs the `scripts/*.test.ts` files (schedules, saves, portals, selling, passwords, OAuth host, robots, redirects, claims, opt-outs). `npm run check:google-oauth` checks the consent host |
