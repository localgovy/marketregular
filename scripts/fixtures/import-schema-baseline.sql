-- This is not a production schema and it is not a substitute for migration history.
-- Product columns such as product_slug are referenced by migrations that were
-- applied outside this repository's history. Do not invent those columns here
-- and do not replay this file against a linked or production database.
-- The disposable PGlite fixture in scripts/fixtures/import-db-fixture.ts creates
-- only the tables needed to exercise the new import functions. A green PGlite
-- run is not release evidence. Run scripts/check-import-schema.sql on a clean
-- disposable Supabase stack after a trusted migration replay before enabling
-- OWNER_IMPORT_PRICE_WRITES.
select 'import schema baseline is documentation only' as note;
