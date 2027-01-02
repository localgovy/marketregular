---
name: db-migration
description: Write a Supabase migration file in supabase/migrations. Do not apply it to production. Report the path and what it changes.
disable-model-invocation: true
---

# Write a migration

1. Read the current schema in `supabase/migrations/` and the matching section of `docs/site-structure.md`.
2. Add one new file: `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql`. Use a timestamp later than the newest file in that folder.
3. Put the schema change in that file. No secrets in the SQL.
4. Do not apply it to production. Do not run `npx supabase db push` or SQL against the hosted project unless asked.
5. Report the file path, what it changes, and that it still needs applying.
