# Products redesign: live page

The live `/products` page now uses the approved design on directory data. The preview route and its sample snapshot stay out of the production commit.

## What shipped in the working tree

- Landing, category, search, filters, sort, quick view, and Save.
- Category pages stay on the daily cache. A search or an applied filter is one guarded read.
- A plain text search still uses `search_products`, then one lookup for the 40 listings on the page. The new `list_products` function handles category browsing and filters.
- `list_products` was applied to the linked Supabase project as migration `20261222034500`. The current production site does not call it. One later local migration, `20261221234456_enforce_owner_import_price_budgets`, is still unapplied and was left alone.
- Stored photos were not changed.

## Measured query times

On the linked database, after the browse path was added:

| Read | Time |
| --- | --- |
| `search_products('honey')` | about 0.37 s |
| Honey category, first 40 | about 0.05 s |
| Jewellery category, first 40 | about 0.18 s |
| Honey category with a price range | about 0.05 s |
| Weekend browse, first 40 | about 1.3 s |
| Text search through the first `list_products` version | about 3.7 s |

Plain text search therefore stays on `search_products`. Weekend browsing is cached on the landing page and is a live read on the results page.

## Still separate

- Small card photos and cache-header repair.
- Production release of the new page.
- Vercel Spend Management and the Supabase spend cap, which only the account owner can confirm.
- Usage comparison one day and one week after release.

## Before release

Confirm Vercel Spend Management and the Supabase spend cap, and record the Supabase plan and current usage. Then check one hosted build and release once. Leave the preview files out of that commit.
