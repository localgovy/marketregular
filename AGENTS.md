<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# MarketRegular agent guide

MarketRegular (one word) is the Greater Toronto farmers' market directory. Next.js, TypeScript, Tailwind, Supabase, Vercel team `local-govy`, project `marketregular`. Follow `.cursor/rules`. Slash workflows live in `.cursor/skills`.

## Work

- One task per chat. One git worktree per chat. If this folder already has another chat's work, `git worktree add` and work there. Never `git stash`, reset, or edit another chat's files.
- Read the matching `docs/site-structure.md` section before a broad search. Code wins if they disagree.
- Change only what the ask names. Keep existing copy unless the task is copy. List unrelated problems at the end.
- Ask one short question only when page, breakpoint, or preview-vs-live would change the result. Otherwise state the assumption and continue.
- Done means the named checks. A crash, missing config, or skipped check is not a pass. "Make it perfect" is not a finish line.
- UI: screenshot ~390 and ~1280. A redesign or mockup goes to a local `/preview` first. `/preview` works under `next dev` only. Stop a preview server you started.

## Checks

Run `npm run typecheck`, `npm run lint`, and the tests for the area. Full suite: once, `--test-concurrency=1`, and only one heavy test run at a time on this machine. A PGlite/V8 crash is not a pass. `npm run build` when routes, server components, config, or data loading can break production. Missing Supabase env is missing config, not a code bug. A new user-session `.rpc(` must pass `scripts/data-api-allowlist.test.ts`.

## Git and data

- Branch for anything beyond a trivial edit. Do not push `main` unless asked. A `main` push is the production deploy. Do not also run `vercel deploy --prod`. Do not push `main` to see if it builds.
- Migrations: `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql`. Apply with Supabase MCP `apply_migration`, `name` = filename without `.sql`. Never apply through `execute_sql`. Never `npx supabase db push`. Match hosted migrations by `name`. Hosted `version` is the apply time, not the filename timestamp. Apply in filename order. Code that needs a migration waits until that migration is live.
- Ask Noah before `DROP`, `DELETE`, `TRUNCATE`, renaming a used column, an overwriting backfill, or tightening a constraint existing rows may violate.
- Do not restore a `draft` or removed listing. Public lists and search must not include `phone`, `email`, `claim_note`, `claim_source`, or `claimed_by`. Listing pages show phone and email only through `getListingContact`. Authenticated writes call `requireWritableUser`. Do not bulk-edit directory data unless asked. Schedules use `America/Toronto`.
- Replacing `take_mail_slot` must keep every live mail kind. Do not re-apply an older mail-kind file after a newer one.

## Secrets and model

Never print, paste, or commit keys or tokens. Name the env var only. If a secret appears, say it should be rotated.

Default model: Grok 4.7. Use xhigh with 500k context for security, payments, or a multi-area audit. Max Mode only for those. Skip Max Mode for copy, UI, `/ship-check`, and small fixes. An outside second reviewer is worth it only for consequential auth, payments, RLS, or allowlist changes.

## Report

- Done: files changed, or findings if read-only. Include the tested commit.
- Checks: each command and pass, fail, or skipped
- You: go-ahead, destructive-migration approval, env var name, or nothing
