# Brief: step <step>, <title>

Written by the orchestrator for the implementer. Read [../README.md](../README.md) (your rules), [../STATUS.md](../STATUS.md), the ground rules at the top of [../plan.md](../plan.md) and its "Step <step>" section. **This brief wins where they differ.**

## Before you start

1. `git status`. If `<spec>` has uncommitted changes, **stop** and say so in `report.md`. Never stage anything under `{{handover.dir}}/`.
2. Make branch `<branch>` from `<base>`.
3. Read: the rules by ID in `<spec>`, the other docs the step relies on, and the code it touches (`<files>`).

## What to build

One commit per part where the hunks allow.

### 1. <part>

- The exact behaviour, the file, the names, and the rule IDs it implements.
- The edge cases, and what happens on each.
- Tests in `<test file>`, citing `<IDs>` in their titles.

### 2. <part>

- …

## Not in this step

- What to leave alone, even if it looks related.

## Done when

- `{{commands.verify}}` passes.
- The tests above exist and cite their rule IDs, and the spec's Tests list names them.
- `report.md` is written from [../_templates/report.md](../_templates/report.md).

## Stop, and say so in report.md, when

- The spec and the code disagree, or a rule looks impossible.
- You'd need a command you're denied, or one under "What stays with the human".
- The step would touch something outside the files above.
