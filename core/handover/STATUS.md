# Status

Written by the orchestrator. The implementer reads it and never edits it. How the loop works: [README.md](README.md).

Newest step first. For each step:

- **<step>, briefed <date>** (`<step>/brief.md`): what the step does, and the rules by ID. **Current step.**
  - **Decisions settled:** what the human decided for this step.
  - **Branch:** `<branch>` from `<base>` `<commit>`. **Worktree:** the folder, if not the main one.
  - **Run:** the mode, the tool and model, the session id, the date it started.
  - **Rounds:** round 0 `<commit>`; fix 1 `<commit>`, and why.
  - **Waiting on the human:** a migration to apply, a decision, a push.
  - **Then:** the next step.

_No steps yet. Start with `/plan <spec>`, or ask the orchestrator to plan one._
