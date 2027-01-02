---
name: fix-plan
description: Plan-mode follow-up to /audit or pasted findings. Plan verified fixes with regression tests, then review and run /ship-check.
disable-model-invocation: true
---

# Fix plan

Phone default: `/fix-plan` uses the last `/audit` list in this chat. If there is none, ask Noah to paste findings. Do not build until the plan is approved.

Max Mode is worth it when the findings are security or payments. It is not worth it for copy or a small UI fix.

1. Drop every `suspected` item unless it is now verified.
2. For each chosen finding: root cause, fix, and a regression test that fails before the fix and passes after. Add an `AGENTS.md` rule only when it would prevent a repeat.
3. Group fixes so parallel groups do not touch the same files. Name the files.
4. Tests: this repo uses `node:test` in `scripts/*.test.ts`. There is no Vitest, Jest, or Playwright suite.
   - Logic or route: `scripts/<name>.test.ts`
   - SQL, RLS, `search_products`, or `list_products`: `scripts/<name>-db.test.ts` with PGlite
   - Add the new file to the `test` script in `package.json`. `npm test` runs that list, not every `scripts/*.test.ts`
   - One file: `node --experimental-strip-types --import ./scripts/register-test-alias.mjs --import ./scripts/helpers/shift-clock.mjs --test scripts/<name>.test.ts`
   - UI that `node:test` cannot assert: keep the original proof as a manual check
5. Do not restore a `draft` listing, and do not add contact fields to `MARKET_PUBLIC`, `VENDOR_PUBLIC`, or search payloads.
6. After approval, build. Show each new test failing before its fix and passing after.
7. A fresh reviewer subagent checks each fix against its test and original proof.
8. Run `/ship-check`. It applies any new migration per `AGENTS.md`. Do not apply that migration again. Do not push `main` unless asked. Do not print secrets.

## Report
- Done: fixes built, grouped by area
- Checks: each regression test before/after, reviewer result, `/ship-check`, and migration apply plus verify if any
- You: approve a destructive migration or set an env var if the plan named one; push `main` only if you asked to ship
