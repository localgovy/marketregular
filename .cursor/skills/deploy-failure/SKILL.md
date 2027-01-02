---
name: deploy-failure
description: Read the failed Vercel build log, fix that error, and rerun npm run build until it passes. Use for /deploy-failure.
disable-model-invocation: true
---

# Fix a failed deploy

Phone default: `/deploy-failure` uses the latest failed Vercel build for team `local-govy`, project `marketregular`.

Max Mode is not worth it unless the log is a payments or auth failure whose cause is not in the log.

1. Read the build log. Name the failing step and quote the error. Do not start a site-wide bug hunt.
2. If production is up but a signed-in action returns a generic failure, check runtime errors for `42501` and the Data API allowlist before editing UI.
3. Fix that error at its source.
4. Reproduce with `npm run build`. If the local error is `Production build is missing listing slices.`, the Supabase env is unset. Say so.
5. If the log is a type error, also run `npm run typecheck`. If it is lint, run `npm run lint`.
6. Repeat until `npm run build` passes. Do not push `main` unless asked. Do not print secrets.

## Report
- Done: the error and the fix
- Checks: `npm run build` and any extra check, pass or fail
- You: push `main` if you want the fix live; rotate a key if one appeared in the log
