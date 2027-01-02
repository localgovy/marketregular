---
name: deploy-failure
description: Read the failed Vercel build log, fix the actual error, and rerun the production build locally until it passes.
disable-model-invocation: true
---

# Fix a failed deploy

1. Open the failed Vercel build for team `local-govy`, project `marketregular`. Read the log. Name the failing step and quote the error.
2. Fix that error at its source. Do not start a site-wide bug hunt.
3. Reproduce locally with `npm run build`. That script runs `check-segment-config`, `check-build-snapshot`, `next build`, and `check-build-output`.
4. If the log is a type error, also run `npm run typecheck`. If it is lint, run `npm run lint`.
5. Repeat until `npm run build` passes.
6. Report the error, the fix, and the local build result. Do not push `main` unless asked. Do not run `vercel deploy --prod` for a commit that a `main` push already builds.
