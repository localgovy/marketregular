---
name: db-migration
description: Write a Supabase migration, test it, run ship-check, then apply it to production with the Supabase MCP. Use for /db-migration.
disable-model-invocation: true
---

# Write and apply a migration

Phone default: `/db-migration` plus the schema change in the same message. If the change is unclear, ask once.

Max Mode is worth it only for RLS, `search_products`, `list_products`, or payments tables.

1. Read the newest files in `supabase/migrations/` and the matching `docs/site-structure.md` section.
2. Add one file: `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql`, later than the newest file there.
3. Do not put contact or claim fields on published views or search RPCs. Listing contact stays on `get_listing_contact`.
4. Do not republish or restore a `draft` or removed listing.
5. No secrets in the SQL.
6. A user-session RPC needs a `reject_postgis_data_api()` allowlist patch in the same change, and the allowlist test must pass.
7. A `take_mail_slot` replacement must keep every live mail kind.
8. Run the migration tests, then `/ship-check`. Match hosted migrations by `name`. Do not apply twice. Never replay a file to find out whether it landed. Ask Noah first if destructive.

## Report
- Done: file path, what the SQL changes, and whether it is applied
- Checks: tests and `/ship-check`, including apply and the read-only verify query
- You: approve a destructive migration, or nothing
