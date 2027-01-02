---
name: feature
description: Build a feature from three lines, scaled to small or complex. Use for /feature.
disable-model-invocation: true
---

# Feature

Phone default: `/feature` plus three lines. If a line is missing, print the template and wait.

```
Feature: <what to add>
For: <who uses it>
Done when: <2-4 checks>
```

The agent picks the tier. Use **complex** if Noah says `complex`, or if the three lines touch the DB, payments, auth, imports, or several surfaces. Otherwise use **small**.

Max Mode is worth it for a complex feature. It is not worth it for a small one.

Do not use this for a bug list. That is `/fix-plan`. Do not restate `/ship-check` or `/preview-design`; call them.

## Small

1. Ask up to 3 clarifying questions. Then stop and wait.
2. Plan the smallest useful version. Reuse `src/components` and `.cursor/rules`.
3. Build it behind a preview. Follow `/preview-design`.
4. Run `/ship-check`.

## Complex

Smart Import is the local example: market and vendor editors, `/owner-import`, `/preview/smart-import`, flags `OWNER_IMPORT_PREVIEW`, `OWNER_IMPORT_PRICE_WRITES`, and `OWNER_IMPORT_COHORT`, plus `docs/smart-import-verification.md` and `npm run test:imports`.

1. Write `docs/specs/<feature>.md` with: goal and users, user flow, data model and migrations, edge cases and failure states, out of scope, acceptance checks. Create `docs/specs/` if needed.
2. Split into 2-5 phases. Each phase ships on its own, with its own Done-when checks and regression tests (`scripts/<name>.test.ts`, or `scripts/<name>-db.test.ts` for SQL; add the file to the `test` script in `package.json`).
3. Finish one phase, then stop. Tell Noah to start the next phase in a new chat that reads `docs/specs/<feature>.md` first. Update the spec when a decision changes. The spec is the source of truth. Do not push `main` unless asked.
4. After the last phase, a fresh reviewer subagent checks the build against the spec's acceptance checks.
5. Run `/ship-check`. It applies any new migration per `AGENTS.md` before code that depends on it is pushed to `main`. Do not apply that migration again.

## Report
- Done: tier, preview path or spec path, and phases if complex
- Checks: `/ship-check`, plus the reviewer result for a complex feature, and migration apply plus verify if any
- You: answer the clarifying questions, approve a phase, approve a destructive migration, or set an env var such as `OWNER_IMPORT_PREVIEW`
