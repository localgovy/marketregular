---
name: db-migration
description: Write a Supabase migration, test it, run ship-check, then apply it to production with the Supabase MCP. Use for /db-migration.
disable-model-invocation: true
---

# Write and apply a migration

Phone default: `/db-migration` plus the schema change in the same message. If the change is unclear, ask once.

Max Mode is worth it only when the change touches RLS, `search_products`, `list_products`, or payments tables.

1. Read the newest files in `supabase/migrations/` and the matching section of `docs/site-structure.md`.
2. Add one file: `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql`, with a timestamp later than the newest file there.
3. Do not put `phone`, `email`, `claim_note`, `claim_source`, or `claimed_by` on `published_markets`, `published_vendors`, or search RPCs. Listing contact stays on `get_listing_contact`.
4. Do not republish or restore a listing whose `status` is `draft`, and do not restore a removed listing. Retired public URLs live in `src/data/listing-redirects.ts`.
5. No secrets in the SQL.
6. Run the migration's tests, then `/ship-check`. `/ship-check` applies the file with the Supabase MCP. Do not apply it a second time. If the change is destructive, `/ship-check` stops and asks Noah first.

## Report
- Done: file path, what the SQL changes, and whether it is applied
- Checks: tests and `/ship-check`, including apply and the read-only verify query
- You: approve a destructive migration, or nothing
