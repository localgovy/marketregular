---
name: design-handoff
description: Turn a ChatGPT, Stitch, or HTML design into existing MarketRegular components, then preview it. Use for /design-handoff.
disable-model-invocation: true
---

# Design handoff

Phone default: `/design-handoff` with the HTML, zip, Stitch export, or spec attached. If nothing is attached, ask once.

Max Mode is not worth it.

1. Read the attachment. Match the handoff to `.cursor/rules` and existing components, including marks. Do not add an icon pack. Keep existing copy unless the handoff replaces it.
2. Put the result on a local `/preview/...` route first. Do not change the live page in this pass.
3. Follow `/preview-design` for the dev server, ~390 and ~1280 screenshots, and stopping the server.
4. Wait for a go-ahead before changing the live page.

## Report
- Done: preview path, and where the build departed from the handoff
- Checks: phone and desktop screenshots
- You: go-ahead to ship, or the departure to change
