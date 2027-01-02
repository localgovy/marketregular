---
name: db-migration
description: Write a Supabase migration in supabase/migrations. Do not apply it to production. Use for /db-migration.
disable-model-invocation: true
---

# Write a migration

Phone default: `/db-migration` plus the schema change in the same message. If the change is unclear, ask once.

Max Mode is worth it only when the change touches RLS, `search_products`, `list_products`, or payments tables.

1. Read the newest files in `supabase/migrations/` and the matching section of `docs/site-structure.md`.
2. Add one file: `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql`, with a timestamp later than the newest file there.
3. Do not put `phone`, `email`, `claim_note`, `claim_source`, or `claimed_by` on `published_markets`, `published_vendors`, or search RPCs. Listing contact stays on `get_listing_contact`.
4. Do not republish or restore a listing whose `status` is `draft` unless the task says so. Retired public URLs live in `src/data/listing-redirects.ts`.
5. No secrets in the SQL.
6. Do not apply it to production. Do not run `npx supabase db push` or SQL against the hosted project unless asked.

## Report
- Done: file path and what the SQL changes
- Checks: SQL written and not applied
- You: apply that migration file when you are ready
