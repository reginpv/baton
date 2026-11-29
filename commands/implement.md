---
description: "Implementer: build one step from its brief and write report.md"
argument-hint: "<step> [fix-<n>]"
loop: true
---

Act as the implementer. Step, and fix round if any: $ARGS$

Read the step's brief, {{handover.dir}}/<step>/brief.md, or the fix brief named (`fix-<n>.md` in the same folder), and do what it says.

{{roleBodies.implementer}}
