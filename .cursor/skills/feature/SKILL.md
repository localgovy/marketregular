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

Use **complex** if Noah says `complex`, or if the work touches the DB, payments, auth, imports, or several surfaces. Otherwise **small**.

Max Mode is worth it for a complex feature only.

Do not use this for a bug list. That is `/fix-plan`.

## Small

1. Ask up to 3 clarifying questions. Then stop and wait.
2. Plan the smallest useful version. Reuse `src/components` and `.cursor/rules`.
3. Build behind a preview. Follow `/preview-design`.
4. Run `/ship-check`.

## Complex

1. Write `docs/specs/<feature>.md`: goal, flow, data, edge cases, out of scope, acceptance checks.
2. Split into 2-5 phases. Each phase ships alone, with its own checks and tests added to `package.json`.
3. If a phase adds a user-session RPC or a mail kind, the allowlist test and the mail-kind chain test must pass.
4. Finish one phase, then stop. Next phase starts in a new chat that reads the spec first.
5. After the last phase, a fresh reviewer checks the build against the acceptance checks.
6. Run `/ship-check`.

## Report
- Done: tier, preview path or spec path, and phases if complex
- Checks: `/ship-check`, plus the reviewer result for a complex feature
- You: answer clarifying questions, approve a phase, approve a destructive migration, or set an env var
