# Fix <n>: step <step>

Written by the orchestrator for the implementer, after `review.md` of round <n-1> (`<commit>`), both in this step's folder. Same branch, same rules as `brief.md`. Fix only what is listed here.

## Fix

1. **<the problem in a few words>.** What is wrong, where (`file:line`), and why it matters. What to do instead, exactly. The test that should catch it, citing `<ID>`.
2. …

## Leave as built

- What the review accepted, so it isn't changed back.

## Done when

- `{{commands.verify}}` passes.
- `report.md` is rewritten for this round, naming each fix above and its commit.
