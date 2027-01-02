---
name: preview-design
description: Preview a UI change locally, screenshot phone and desktop, stop the preview server, and wait for a go-ahead before a redesign goes live.
disable-model-invocation: true
---

# Preview a design change

1. For a redesign or mockup, build it on a local `/preview/...` route under `src/app/preview/`. For a named fix on a live page, preview that page under `next dev`. `/preview` is rewritten away when `NODE_ENV=production`, including Vercel.
2. Follow `.cursor/rules`. Reuse existing components and marks.
3. Start `npm run dev` only if the app is not already being served. Note the pid.
4. Screenshot phone width (~390) and desktop (~1280). Use the changed control, not only a still frame.
5. Stop the server you started. Leave a server that was already running.
6. Report the preview path and both screenshots.
7. If this was a redesign, stop and wait for a go-ahead before changing the live page.
