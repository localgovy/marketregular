---
name: fix-plan
description: Plan-mode follow-up to /audit or pasted findings. Plan verified fixes with regression tests, then review and run /ship-check.
disable-model-invocation: true
---

# Fix plan

Phone default: `/fix-plan` uses the last `/audit` list in this chat. If there is none, ask Noah to paste findings. Do not build until the plan is approved.

Max Mode is worth it for security or payments findings. Not for copy or a small UI fix.

1. Drop every `suspected` item unless it is now verified. Give an unverified high-impact item one deciding check before proposing a change.
2. For each chosen finding: root cause, fix, and a regression test that fails before the fix and passes after. A source-scan test is a guard, not the regression test for a gate, allowlist, or retry path.
3. Group fixes so parallel groups do not touch the same files. Name the files. Work in a worktree if this folder already has another chat's files.
4. Tests are `node:test` in `scripts/*.test.ts`. SQL/RLS uses `scripts/<name>-db.test.ts` with PGlite. Add each new file to the `test` script in `package.json`.
5. Do not restore a `draft` listing, and do not add contact fields to public lists or search.
6. After approval, build. Show each new test failing before its fix and passing after.
7. A fresh reviewer checks each fix against its test only when the change is auth, payments, RLS, or the Data API allowlist.
8. Run `/ship-check`. Do not push `main` unless asked.

## Report
- Done: fixes built, grouped by area
- Checks: each regression test before/after, reviewer result if one ran, `/ship-check`
- You: approve a destructive migration or set an env var if the plan named one; push `main` only if you asked to ship
