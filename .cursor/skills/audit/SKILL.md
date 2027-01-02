---
name: audit
description: Read-only parallel audit of a named area such as security or search. Use for /audit search or /audit security.
disable-model-invocation: true
---

# Audit

Phone default: `/audit search` or `/audit security`. If no area is named, propose a split and wait.

Max Mode is worth it for `security` and payments. It is not worth it for `search` or a small UI area.

Read-only. Do not edit files, apply migrations, or print secrets.

1. Split into 3-6 non-overlapping sub-areas:
   - `security`: auth and sessions (`src/proxy.ts`, `src/lib/supabase/middleware.ts`, `src/app/actions/auth.ts`); RLS and policies in `supabase/migrations/`; server actions in `src/app/actions/` and `src/app/api/` except the payment routes named next; payments (`src/app/api/stripe/webhook/route.ts`, `src/app/api/stripe/account-session/route.ts`, `src/app/api/orders/sweep/route.ts`, `src/lib/selling.ts`); secrets and config (`.env.example` names only).
   - `search`: query and ranking (`src/lib/header-search-rank.ts`, `src/lib/data/product-search.ts`); filters and tags (`src/lib/vendor-tags.ts`, `/markets` query params); `search_products` and `list_products`; UI and empty states (`src/components/header-search.tsx`, `/markets`, `/products`, `/api/suggest`); performance.
   - Any other area: split from `docs/site-structure.md`. Stay inside that area.
2. Give each sub-area to a read-only explore subagent. Run them in parallel. No repo-wide rescan.
3. Each finding: file, issue, severity (`critical`, `high`, `medium`, `low`), proof or repro, root cause, proposed fix. Mark unverified items `suspected`.
4. Always check, inside the named area only: `phone`/`email`/`claim_note`/`claim_source`/`claimed_by` on public lists or search payloads; a `draft` listing treated as public; a secret value in code or logs.
5. Merge, drop duplicates, rank by severity. No fixes.

## Report
- Done: ranked findings
- Checks: sub-areas covered; say if a subagent could not verify a finding
- You: switch to Plan mode and run `/fix-plan`
