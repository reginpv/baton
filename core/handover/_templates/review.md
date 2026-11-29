# Review: step <step>, round <n>

Written by the orchestrator. Commit `<commit>` on `<branch>`. Rounds are added newest first.

The orchestrator ran: `{{commands.verify}}` (the result), and the end-to-end specs (the result).

## Must fix

1. **<the problem in a few words>.** What is wrong, where (`file:line`), why it matters, and what to do instead. Each item here becomes part of `fix-<n>.md`.

## Should fix

- Worth doing in this step if the fix round happens anyway.

## Accepted as built

- Choices the implementer made that hold, so a later round doesn't undo them.

## Verdict

Done, or a fix round (`fix-<n>.md`), or a stop for the human, and why.
