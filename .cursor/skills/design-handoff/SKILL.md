---
name: design-handoff
description: Turn a ChatGPT, Google Stitch, or HTML design into existing MarketRegular components and rules, then preview it before going live.
disable-model-invocation: true
---

# Design handoff

1. Read the attached HTML, zip, Stitch export, or spec. Use `STITCH-BRIEF.md` only as product context.
2. Match the handoff. Adapt it to `.cursor/rules` and existing components, including marks in `src/components/marks.tsx`. Do not add an icon pack.
3. Keep existing copy unless the handoff replaces it.
4. Put the result on a local `/preview/...` route first. Production builds hide `/preview`.
5. Screenshot phone (~390) and desktop (~1280).
6. Stop any preview server you started.
7. Report where you departed from the handoff and why. Wait for a go-ahead before changing the live page.
