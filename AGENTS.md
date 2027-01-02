<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# MarketRegular agent guide

MarketRegular (one word) is the Greater Toronto farmers' market directory at https://www.marketregular.com. Next.js App Router, TypeScript, Tailwind, Supabase, Vercel team `local-govy`, project `marketregular`. Design and copy rules are in `.cursor/rules`. Follow those files.

Slash workflows: `/preview-design`, `/ship-check`, `/deploy-failure`, `/db-migration`, `/design-handoff`, `/task`, `/audit`, `/fix-plan`, `/feature`.

## Start

- Read the matching section of `docs/site-structure.md` before a broad search. If it disagrees with the code, the code wins.
- Releases: `README.md`. DNS: `DOMAIN.md`.
- One task per chat. If the topic changes, stop and ask for a new chat.
- Change only what the ask names. List unrelated problems at the end.
- Keep existing site copy unless the task is copy.
- If page, breakpoint, or preview-vs-live would change the result, ask one short question. Otherwise state the assumption and continue.
- An element-picker path with no instruction is not a task. Ask what to change.
- "Make it perfect", "100%", or "check again" is not a finish line. Use Done when checks, or ask for them.

## Preview

- A redesign or attached mockup goes to a local preview first. A named fix on a live page can change that page.
- `/preview/...` works under `next dev` only. `NODE_ENV=production` (including Vercel) rewrites `/preview` away.
- For UI changes, screenshot phone width (~390) and desktop (~1280).
- Stop a preview server you started. Leave servers that were already running.
- After a redesign preview, wait for a go-ahead before changing the live page.

## Checks

Before calling a task done, run and report:

1. `npm run typecheck`
2. `npm run lint`
3. Tests for the area touched: `npm test`, or `npm run test:imports` for import work, or one file with  
   `node --experimental-strip-types --import ./scripts/register-test-alias.mjs --import ./scripts/helpers/shift-clock.mjs --test scripts/<name>.test.ts`
4. `npm run build` when the change can break the production build (routes, server components, config, data loading)

If a check was skipped or could not run, say so.

## Git and deploys

- Use a branch for anything beyond a trivial edit. Do not push `main` unless asked.
- A push to `main` starts the production deploy. Do not also run `vercel deploy --prod` for that commit.
- Do not push `main` to see if it builds. Run typecheck and build locally first. The pre-push hook runs typecheck only.
- A failed deploy: read the Vercel build log and fix that error. Do not start a general bug hunt.

## Database and data

- Schema changes are files in `supabase/migrations/`, named `YYYYMMDDHHMMSS_short_name.sql`.
- Apply a migration to production project `pxsndrlptceafhsxfays` with the Supabase MCP `apply_migration` after the file is written, its tests pass, and `/ship-check` passes, and before code that depends on it is pushed to `main`. Apply in filename order. A migration the code depends on must be live before that push.
- Call `apply_migration` with `name` set to the repo filename without `.sql`, and `query` set to the file contents. Never apply through `execute_sql` or `npx supabase db push`. After applying, confirm with `list_migrations` and a read-only `execute_sql` query that the function or column exists and the policy is in place, then report it.
- Stop and ask Noah first, with a one-line explanation, before a destructive or irreversible migration: `DROP TABLE`, `DROP COLUMN`, `DROP FUNCTION`, `DELETE`, `TRUNCATE`, renaming a column used by code, a data rewrite or backfill that overwrites values, or tightening a constraint that existing rows might violate. Additive changes, and `CREATE OR REPLACE` of a function, policy, or trigger that keeps the same signature, apply automatically.
- If the MCP is unavailable or applying fails: stop, do not push, and report the exact error and which migrations are and are not applied.
- A migration must not restore a `draft` or removed listing, and must not put `phone`, `email`, `claim_note`, `claim_source`, or `claimed_by` on public lists or search payloads.
- Directory lists and search payloads must not include `phone`, `email`, `claim_note`, `claim_source`, or `claimed_by`. A listing page may show phone and email only through `getListingContact`.
- Authenticated writes call `requireWritableUser`. An owed one-time password is not enough.
- Do not delete, unpublish, re-link, or re-seed listings unless the task says so. Do not bulk-edit directory data in a code task.
- Schedules and "today" use `America/Toronto`.

## Secrets

- Never print, paste, or commit keys or tokens. Name the env var only.
- If a secret appears in chat, do not repeat it. Say it should be rotated.

## Report

- Done: files changed, or findings if the task was read-only
- Checks: each command and pass, fail, or skipped
- You: go-ahead, destructive-migration approval, env var name, or nothing
