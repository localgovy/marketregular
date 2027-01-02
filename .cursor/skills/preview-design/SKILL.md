---
name: preview-design
description: Preview a UI change locally, screenshot phone and desktop, stop the preview server, and wait before a redesign goes live. Use for /preview-design.
disable-model-invocation: true
---

# Preview a design change

Phone default: `/preview-design` with the page or change already in the chat. If the page is unclear, ask once.

Max Mode is not worth it.

1. A redesign or mockup goes on a local route under `src/app/preview/`. A named fix on a live page, such as `/`, `/markets`, `/products`, or `/vendors/[slug]`, is previewed on that page with `next dev`. `/preview` is rewritten away when `NODE_ENV=production`, including Vercel.
2. Follow `.cursor/rules`. Reuse components in `src/components` and marks in `src/components/marks.tsx`. Do not restyle unrelated chrome.
3. Start `npm run dev` only if the app is not already served. Note the pid.
4. Screenshot ~390 and ~1280. Use the changed control.
5. Stop the server you started. Leave a server that was already running.
6. If this was a redesign, wait for a go-ahead before changing the live page.

## Report
- Done: preview path and what changed
- Checks: phone and desktop screenshots; say if a width was skipped
- You: go-ahead to ship a redesign, or nothing
