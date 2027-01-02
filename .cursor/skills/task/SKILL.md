---
name: task
description: Fill-in prompt template for a phone or desktop task. Use for /task.
disable-model-invocation: true
---

# Task template

Phone default: `/task` prints this template. Fill every line and send it back. If a line is blank, ask for it before editing.

Max Mode is not worth it for a filled template. Use it only if the filled task is security or payments.

```
Goal: <one sentence: what is different when done>
Where: <route such as /markets or /vendors/[slug]>. <phone / desktop / both>
Now vs wanted: <what happens now> -> <what should happen>
Constraints: preview only / don't touch <X> / no DB changes / keep existing copy
Done when: <2-4 checks, e.g. label reads "Booth X-35" on /markets/the-leslieville-farmers-market; npm run build passes>
Report: Done / Checks / You
```

Replace "make it perfect" or "no bugs" with Done when checks. An element-picker path still needs Where and Now vs wanted.

## Report
- Done: template printed, or the filled task restated
- Checks: none until the filled task is run
- You: send the filled template
