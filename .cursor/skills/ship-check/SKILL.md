---
name: ship-check
description: Run typecheck, lint, tests, and a production build, then summarize. Use for /ship-check before any push to main.
disable-model-invocation: true
---

# Ship check

Phone default: `/ship-check` with no arguments. Check the current branch.

Max Mode is not worth it.

Run in order. Stop on the first failure. Do not push.

1. `git status` and `git diff --stat`. Confirm the candidate includes current `main`.
2. If `next-env.d.ts` is missing, run `npx next typegen`, then `npm run typecheck`
3. `npm run lint` (warnings alone are not a failure)
4. Tests: `npm run test:imports` for import-only work; otherwise `npm test`. A narrow change may run one file. Full suite: one run, concurrency 1, no other heavy test run on this machine. On a crash, isolate that file once, record the cause, and leave the suite incomplete until a clean full run.
5. If the diff adds a user-session `.rpc(`, `scripts/data-api-allowlist.test.ts` must pass.
6. `npm run build`. Missing Supabase env fails with `Production build is missing listing slices.` That is missing config.
7. If the diff adds `supabase/migrations/`, apply with the Supabase MCP per `AGENTS.md` after the checks above. Match hosted rows by `name`. Ask Noah first if destructive. If applying fails, stop and do not push.

## Report
- Done: branch and files in the diff
- Checks: each command, pass or fail; each migration applied and verified by `name`, or the apply error
- You: approve a destructive migration if one is waiting; push `main` only if you asked to ship
