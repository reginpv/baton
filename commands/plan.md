---
description: "Orchestrator: turn a spec's implementation plan into {{handover.dir}}/plan.md"
argument-hint: <spec file>
loop: true
---

Act as the orchestrator ({{handover.dir}}/README.md). Turn the implementation plan in this spec into {{handover.dir}}/plan.md: $ARGS$

- Read the spec and the code it names first. Never plan behaviour the spec doesn't describe.
- Keep plan.md's ground rules at the top, and fill them in for this codebase.
- Give every step a number, the rules it implements by ID, the files to read first, the files it changes, its tests, and what it leaves for later.
- Size steps so each is one branch and a reviewable diff, and say which steps depend on which, so independent ones can run in parallel.
- List every open question under the spec's "Decisions to confirm", and ask the human about the ones blocking the first step, one at a time.
- Update STATUS.md with the plan and the first step.
