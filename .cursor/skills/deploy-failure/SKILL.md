---
name: deploy-failure
description: Read the failed Vercel build log, fix that error, and rerun npm run build until it passes. Use for /deploy-failure.
disable-model-invocation: true
---

# Fix a failed deploy

Phone default: `/deploy-failure` uses the latest failed Vercel build for team `local-govy`, project `marketregular`.

Max Mode is not worth it unless the log is a payments or auth failure whose cause is not in the log.

1. Read the build log. Name the failing step and quote the error. Do not start a site-wide bug hunt.
2. Fix that error at its source. Past production breaks here have been type errors and missing header-search labels.
3. Reproduce with `npm run build`. That script runs `scripts/check-segment-config.mjs`, `scripts/check-build-snapshot.mjs`, `next build`, and `scripts/check-build-output.mjs`. If the local error is `Production build is missing listing slices.`, the Supabase env is unset. Say so. Do not change app code for that.
4. If the log is a type error, also run `npm run typecheck`. If it is lint, run `npm run lint`. If `next-env.d.ts` is missing locally, run `npx next typegen` first.
5. Repeat until `npm run build` passes.
6. Do not push `main` unless asked. Do not run `vercel deploy --prod` for a commit that a `main` push already builds.
7. Do not print secrets from the log. Name the env var only.

## Report
- Done: the error and the fix
- Checks: `npm run build` and any extra check, pass or fail
- You: push `main` if you want the fix live; rotate a key if one appeared in the log
