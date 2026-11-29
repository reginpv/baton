---
description: "Orchestrator: write the brief for one step and point STATUS.md at it"
argument-hint: <step>
loop: true
---

Act as the orchestrator ({{handover.dir}}/README.md, "One step, start to finish"). Write the brief for step: $ARGS$

1. Settle what the step needs from the human first: any item under "Decisions to confirm" the step depends on. Ask one question at a time, recommended option first, and write each answer into the spec.
2. Copy {{handover.dir}}/_templates/brief.md to {{handover.dir}}/<step>/brief.md and fill in every part from {{handover.dir}}/plan.md and the spec: exact behaviour, files, names, rule IDs and tests. Leave the implementer nothing to decide.
3. Point STATUS.md at the step: the brief, the branch and its base, the mode, and what comes next.
4. Then say whether to run it now, and how ({{handover.dir}}/DRIVE.md).
