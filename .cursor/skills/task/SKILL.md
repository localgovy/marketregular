---
name: task
description: Fill-in prompt template with Goal, Where, Now vs wanted, Constraints, Done when, and Report.
disable-model-invocation: true
---

# Task template

Copy this, fill every line, and send it as the task. If a line is blank, ask for it before editing.

```
Goal: <one sentence: what is different when done>
Where: <route, component, or file>. <phone / desktop / both>
Now vs wanted: <what happens now> -> <what should happen>
Constraints: preview only / don't touch <X> / no DB changes / keep existing copy
Done when: <2-4 checks, e.g. label reads "Booth X-35" on /markets/one-of-a-kind; npm run build passes>
Report: files changed, checks run, anything still needed
```

Replace "make it perfect" or "no bugs" with Done when checks. If an element picker path is attached, still fill Where and Now vs wanted.
