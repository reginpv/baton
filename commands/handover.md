---
description: "Orchestrator: rewrite HANDOVER.md so a new session can pick the work up"
loop: true
---

Act as the orchestrator. Rewrite {{handover.dir}}/HANDOVER.md for a new session that knows nothing of this one. $ARGS$

- Check every claim against git and the files first: the branches and their commits, what is pushed, what runs, which worktrees exist.
- Say where the work stands, what waits on the human, the open decisions with your recommendation for each, and the next step.
- Add any lesson that cost a round, so the next session doesn't repeat it.
- Date it. Keep the step-by-step log in STATUS.md, not here.
