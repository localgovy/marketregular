---
name: design-handoff
description: Turn a ChatGPT, Stitch, or HTML design into existing MarketRegular components, then preview it. Use for /design-handoff.
disable-model-invocation: true
---

# Design handoff

Phone default: `/design-handoff` with the HTML, zip, Stitch export, or spec attached. If nothing is attached, ask once.

Max Mode is not worth it.

1. Read the attachment. Use `STITCH-BRIEF.md` only as product context.
2. Match the handoff. Adapt it to `.cursor/rules` and existing components, including marks in `src/components/marks.tsx`. Do not add an icon pack. Keep existing copy unless the handoff replaces it.
3. Put the result on a local `/preview/...` route first. Do not change the live page in this pass. Production builds hide `/preview`.
4. Follow `/preview-design` steps 3-5 for the dev server, ~390 and ~1280 screenshots, and stopping the server. Keep the work on `/preview`.
5. Wait for a go-ahead before changing the live page. Past restyles that skipped preview had to be reverted.

## Report
- Done: preview path, and where the build departed from the handoff
- Checks: phone and desktop screenshots
- You: go-ahead to ship, or the departure to change
