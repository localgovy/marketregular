---
name: audit
description: Read-only parallel audit of a named area such as security or search. Use for /audit search or /audit security.
disable-model-invocation: true
---

# Audit

Phone default: `/audit search` or `/audit security`. If no area is named, propose a split and wait.

Max Mode is worth it for `security` and payments. Not for `search` or a small UI area.

Read-only. Do not edit files, apply migrations, or print secrets.

1. Split into 3-6 non-overlapping sub-areas from `docs/site-structure.md`. Stay inside the named area.
2. Give each sub-area to a read-only explore subagent. Run them in parallel. No repo-wide rescan.
3. If the area includes a user-session `.rpc(`, list every such call and check it against `reject_postgis_data_api()`.
4. Each finding: file, issue, severity, proof, root cause, proposed fix. Mark unverified items `suspected`.
5. Always check, inside the named area only: contact or claim fields on public lists or search; a `draft` listing treated as public; a secret in code or logs.
6. Merge, drop duplicates, rank by severity. No fixes.
7. An outside second reviewer is worth it only after a consequential security or payments audit, not after a small UI audit.

## Report
- Done: ranked findings
- Checks: sub-areas covered; say if a finding could not be verified
- You: switch to Plan mode and run `/fix-plan`
