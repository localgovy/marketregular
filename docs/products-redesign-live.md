# Products redesign: live page

The live `/products` page uses the approved design on directory data. The preview route stays hidden in production.

## What the page does

- Landing, category, search, filters, sort, quick view, and Save.
- Category pages stay on the daily cache. A search or an applied filter is one guarded read.
- A plain text search still uses `search_products`, then one lookup for the 40 listings on the page. `list_products` handles category browsing and filters.
- Shared links keep sort, weekend, page, and quick view. Breakfast addresses redirect to `/products`.
- `list_products` was first applied as migration `20261222034500`. The follow-up `20261222160000` makes today and weekend respect season and closing time, and makes Next open sort. The earlier function definition stays in `20261222034500` if it needs to be restored. One unrelated local migration, `20261221234456_enforce_owner_import_price_budgets`, is still unapplied and was left alone.
- Stored photos were not changed.

## Measured query times

On the linked database, after the season and Next open follow-up:

| Read | Time |
| --- | --- |
| Honey category, first 40 | about 0.06 s |
| Jewellery category, first 40 | about 0.17 s |
| Weekend browse, first 40 | about 0.44 s |
| Selling today, first 40 | about 0.15 s |
| Honey category, Next open | about 0.08 s |

Plain text search stays on `search_products`. Weekend browsing is cached on the landing page and is a live read on the results page.

## Still separate

- Small card photos and cache-header repair.
- Usage comparison one day and one week after release.

## Release

Vercel Spend Management and the Supabase spend cap were confirmed on. Release by pushing `main` once, then verify the Vercel deployment that push starts. Do not also run `vercel deploy --prod`.
