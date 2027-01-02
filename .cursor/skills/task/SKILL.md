---
name: task
description: Fill-in prompt template for a phone or desktop task. Use for /task.
disable-model-invocation: true
---

# Task template

Phone default: `/task` prints this template. Fill every line and send it back. If a line is blank, ask for it before editing.

Max Mode is not worth it unless the filled task is security or payments.

```
Goal: <one sentence: what is different when done>
Where: <route such as /markets or /vendors/[slug]>. <phone / desktop / both>
Now vs wanted: <what happens now> -> <what should happen>
Constraints: preview only / don't touch <X> / no DB changes / keep existing copy
Done when: <2-4 checks>
Report: Done / Checks / You
```

Replace "make it perfect" with Done when checks.

## Report
- Done: template printed, or the filled task restated
- Checks: none until the filled task is run
- You: send the filled template
