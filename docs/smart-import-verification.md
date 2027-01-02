# Smart Import verification

Run verification against a disposable environment with synthetic data. Do not point the test commands at a linked or live database.

## What is implemented

- Paste and CSV review in the market and vendor editors. The sheet stays in the `/owner-import` frame; `/preview/smart-import` is a development fixture. The frame gets an allowlisted snapshot, and the editor receives price updates only.
- `OWNER_IMPORT_PREVIEW` and `OWNER_IMPORT_PRICE_WRITES` are off unless set to `1`. A listing id must also be in `OWNER_IMPORT_COHORT`.
- Vendor price writes update `vendor_menus.price_cents` on existing items that are not for sale and are not alcohol. Markets do not get an Apply button.
- A new explicit price check uses a fresh operation key. Retries reuse it. A lost response can recover the same receipt without a second write. Receipts contain IDs and an original count, not the sheet or original price history.
- An owner’s price checks, commits, and receipt lookups are not charged against the old 30/10 min request slot. A signed-in caller who fails the ownership check uses a separate probe budget of 30 per actor per 10 minutes. A successful import charges one owner save and counts the actual number of changed prices against the 500/hour and 2,000/day budgets. A receipt lookup returns the saved prices and does not refresh public pages.

## Local evidence

- The compatibility migration was read back on the live database: missing revisions are accepted, supplied stale revisions are still rejected, `authenticated` can execute, and `anon` cannot. A live save through the deployed browser app still needs owner confirmation.
- PostgreSQL 17.11, separate connections on a private Unix socket: tested both orders of revision-aware manual save versus import, simultaneous imports with matching or conflicting keys and stale or disjoint rows, hourly and daily quotas shared across vendors, and ownership transfers in both orders. The transfer test changed ownership directly; it did not exercise the production transfer RPC. A blocked same-key retry succeeded after rollback; forcing a receipt insert failure rolled back both prices, census update, receipt, and quota charge.
- In the same fixture, 40 samples per size and condition: one price took 20.13 ms p95 without contention and 47.91 ms with contention (40.44 ms p95 inside the database lock wait); 80 prices took 81.69 ms and 95.04 ms respectively (41.18 ms lock wait). Client timings include local process framing and commit. The test deliberately held the competing lock after detecting contention. These are local measurements, not production latency or capacity estimates.
- Held-out English and French menu and roster fixtures: 16 correct suggestions, zero wrong suggestions, one missed match, two unmatched rows, one ambiguous row, five held rows, two excluded rows, and two sheets where the importer declined to infer a range. This is a small synthetic sample; it does not estimate accuracy on owner sheets.
- Chrome against `next build` / `next start` and a loopback Supabase HTTP fixture: opened the noindex frame from both editors, pasted and saved from the desktop vendor editor, pasted again without closing, recovered a deliberately lost commit response via its receipt, and completed another save using Tab and Enter at 390 px. At 390 px the market CSV review kept the file picker visibly focused, made no writes, and Escape returned focus to the editor trigger.
- Inspected actual browser POST bodies: the check and commit sent the allowlisted item fields, the receipt sent only listing and operation IDs, and retries reused the original key while a new check used a different key. The synthetic private marker did not appear in requests and no analytics calls were observed from the desk or either editor. Third-party requests were intercepted before transmission.
- All 547 tests passed, including 83 import tests. TypeScript, importer lint, and the production build passed. The emitted browser chunks contain no `crypto-browserify` or Diffie–Hellman polyfill markers. Whole-repo lint still reports the pre-existing `react-hooks/set-state-in-effect` error in `src/components/markets-floor.tsx`, and the later products page reports the same rule in `src/components/products-shop.tsx`; neither is part of this change.
- After the fix release, a flags-off production build hid `/owner-import` and the spreadsheet privacy paragraph, kept the analytics sentence, and a synthetic owner save left `Saved.` on screen. A flags-on rebuild served `/owner-import` and passed the same browser smoke. Receipt lookups now share the import request budget and no longer refresh public price caches.

## Release order

The compatibility migration restores normal saves on the older web app without accepting a mismatched revision from the new app. It has been applied to the live database. Requiring a revision again must follow deployment of the revision-aware editor, not precede it.

1. Apply `20261221234456_enforce_owner_import_price_budgets.sql` and deploy the app with import flags off. Confirm normal edits and adds. These are separate release actions, not part of local verification.
2. Retire callers that omit `p_expected_revision`. Promote `scripts/require-owner-menu-revision.sql` to a new migration and apply it. Verify the resulting function still allows creation and denies an existing-item save without its current revision.
3. Keep price writes off until the disposable Supabase checks and owner preview sessions below are complete. Then enable preview for the approved listing before separately enabling price writes for the same vendor. Do not infer approval from a successful test run.
4. To suspend writes, turn off `OWNER_IMPORT_PRICE_WRITES`; leave preview and cohort in place while owners may need to recover a receipt. Do not roll back to the old web app while revisions are required: suspend price writes and restore the compatibility clause first.

## What this checkout cannot prove

The migration history does not contain every column the live schema uses. `scripts/fixtures/import-schema-baseline.sql` is a note, not a reconstructed database. PGlite tests do not include Auth, PostgREST, or the live password trigger. They are regression checks only.

Before enabling price writes:

1. Start a clean local Supabase from `supabase/config.toml`. Do not point it at production.
2. Replay a trusted schema, including the out-of-history columns, from a source other than a production dump.
3. Apply the import migrations through `20270102120000_owner_import_receipt_guards.sql` on that disposable database, then simulate cutover with `scripts/require-owner-menu-revision.sql`.
4. Run `OWNER_IMPORT_SUPABASE_TEST=1 SUPABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node --experimental-strip-types scripts/import-supabase.integration.ts`. It must print that the schema check passed. A skip, or a script that exits 0 without connecting, is not evidence.
5. If `pg_cron` is installed after that migration, schedule `public.purge_import_receipts()` daily. The schema check fails when cron exists and that job is missing.
6. Exercise real Auth and PostgREST for owner, non-owner and service roles, including the forced-password flow. Verify anonymous and signed-in RPC grants, price-only writes, cross-listing denial, recovery after disabling writes, and the 14-day receipt retention job. Confirm that the owner editor can manually save an alcohol-classified item whose stored alcohol flag is false: the revision uses that raw flag, which the editor retrieves through PostgREST. Real Postgres alone does not establish Supabase parity.

`scripts/check-google-oauth-host.ts` calls a production authorize URL. Do not run it for this work. Use `scripts/google-oauth-host.test.ts`.

## Preview evidence still required

The automated checks use synthetic rows. They do not measure owner trust. Before a pilot, review paste and CSV on a phone-width window and a desktop window with two operators and two vendors, using sanitized layouts only. Record counts. Do not keep the sheets.

## Commands

```sh
npm run test:imports
npm run typecheck
npm run lint
npm test
npm run build
git diff --check
```

For the separate-connection test on macOS with Homebrew PostgreSQL 17:

```sh
PG_BINDIR="$(brew --prefix postgresql@17)/bin" node --experimental-strip-types \
  --import ./scripts/register-test-alias.mjs scripts/import-postgres.integration.ts
```

For browser verification, run `node scripts/import-browser-fixture.mjs --help` for the synthetic environment and production-build setup. Use `--app-port 3468` for both fixture commands. The smoke uses headed Chrome because the production proxy blocks HeadlessChrome. With the fixture on port 54329 and the app on port 3468, pass an installed Playwright Core module path (and a Chromium executable path if needed):

```sh
IMPORT_SMOKE_PLAYWRIGHT=/path/to/playwright-core/index.mjs \
  node scripts/import-browser-smoke.mjs
```

Price writes stay off until the disposable schema check and a separate approval.
