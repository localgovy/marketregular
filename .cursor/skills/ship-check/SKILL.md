---
name: ship-check
description: Run typecheck, lint, tests, and a production build, then summarize. Use for /ship-check before any push to main.
disable-model-invocation: true
---

# Ship check

Phone default: `/ship-check` with no arguments. Check the current branch.

Max Mode is not worth it.

Run in order. Stop on the first failure. Do not push. Do not run `vercel deploy --prod`.

1. `git status` and `git diff --stat`
2. If `next-env.d.ts` is missing, run `npx next typegen`, then `npm run typecheck`
3. `npm run lint` (warnings alone are not a failure)
4. Tests: `npm run test:imports` for import work; otherwise `npm test`. A narrow change may run one file:  
   `node --experimental-strip-types --import ./scripts/register-test-alias.mjs --import ./scripts/helpers/shift-clock.mjs --test scripts/<name>.test.ts`
5. `npm run build`. A local production build needs the Supabase env names in `.env.example`. Without them it fails with `Production build is missing listing slices.` That is missing config, not a code change.
6. If the diff adds files in `supabase/migrations/`, apply them with the Supabase MCP per `AGENTS.md` after the checks above pass and before any push to `main`. Apply in filename order. Verify each one. If a migration is destructive, stop and ask Noah first. If applying fails, stop and do not push.

A push to `main` is the production deploy. The pre-push hook runs typecheck only. Do not push `main` to see if it builds.

## Report
- Done: branch and files in the diff
- Checks: each command, pass or fail, failing line if any; each migration applied and verified, or the apply error
- You: approve a destructive migration if one is waiting; push `main` only if you asked to ship; otherwise nothing
