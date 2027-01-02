---
name: ship-check
description: Run typecheck, lint, the relevant tests, and a production build, then summarize before any push to main.
disable-model-invocation: true
---

# Ship check

Run these in order. Stop and fix the first failure. Do not push.

1. `git status` and `git diff --stat`
2. `npm run typecheck`
3. `npm run lint`
4. Tests for the area touched:
   - import work: `npm run test:imports`
   - otherwise `npm test`, or one file:  
     `node --experimental-strip-types --import ./scripts/register-test-alias.mjs --import ./scripts/helpers/shift-clock.mjs --test scripts/<name>.test.ts`
5. `npm run build`

Report each command as pass or fail, with the failing line if any. Say if a check was skipped and why.

Do not push `main`. Do not run `vercel deploy --prod`. A push to `main` is the production deploy. The pre-push hook runs typecheck only.
