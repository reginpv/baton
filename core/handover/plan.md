# <Feature>: implementation plan

This plan is for a coding agent. It covers the steps in `<spec>`, "Implementation plan".

The spec says what to build; this file says how to build it in this codebase. Where the two disagree, the spec wins: stop and ask.

Do one step at a time, each on its own branch, made from the last step's branch when they build on each other. Start a step only when its brief is in `{{handover.dir}}/<step>/brief.md` and [STATUS.md](STATUS.md) names it. How work passes between the roles: [README.md](README.md).

---

## Ground rules (read every time)

1. **Read before you write.** Open the files a step lists under "Read first" before you change anything. Copy the style of the code around you: names, comments, how errors are returned.
2. **The spec is the contract.** Build the rules the step names, exactly. Don't add behaviour the spec doesn't describe. If the code makes a rule impossible, stop and say so.
3. **Small diffs.** Change only the files the step lists, plus their tests and docs. Don't reformat files.
4. **Tests cite rule IDs.** A test title contains the rule it checks (`'XX-7: …'`), and the spec's Tests list names each test file with its rules.
5. **Verify before you commit:** `{{commands.verify}}`. If anything fails, report the first failure, its command and the end of its output. Don't commit on a red gate.
6. **Git:** branch off `{{git.baseBranch}}`. Commit only your own files, with {{commitHow}}. Never push. Never commit to `{{git.baseBranch}}` or `{{git.mainBranch}}`: `{{git.mainBranch}}` changes only through a pull request from `{{git.baseBranch}}`.
7. _Add the rules this codebase needs: how data access is checked, how migrations are written, what the UI must do on every action._

---

## Step 1: <name>

**Rules:** XX-1, XX-2. **Depends on:** nothing.

**Read first:** the files.

**Build:** what changes, file by file.

**Tests:** which, citing which IDs.

**Leaves for later:** what this step doesn't do.
