## Working with agents

> This section is managed by baton. Change `baton.json` and run `{{batonCmd}} sync`; edits made here are overwritten.

Every tool shares one harness: this file, [REVIEW.md](REVIEW.md), [{{docs.dir}}/README.md]({{docs.dir}}/README.md) and the project's commands. The tool folders only point back here, so a change to a procedure goes in this file or the doc it links.

{{rolesSection}}
### Procedures

Each procedure is also a slash command of the same name in {{commandToolsInline}}: `/verify`, `/spec`, `/review` and the others below. {{codexNote}} `/setup` fills in the brand, the project rules and the architecture docs from the code: run it once after the first sync, and again after a large change.

#### Verify

Run `{{commands.verify}}` from the repository root.{{verifyE2eLine}}

- Report the first failing step, its command and the tail of its output. Don't start fixing unless asked.
- Don't commit or push on a red run.

#### Spec

Write or update the spec for the change, following [{{docs.dir}}/README.md]({{docs.dir}}/README.md):

- Read the code and the existing spec first; never invent behaviour.
- Every rule gets a permanent ID. Retire a rule; never renumber or reuse one.
- Fill in Tests, "Not covered by tests" and "Where it lives" from what exists.
- Link to the code instead of copying constants into the doc.
- Put open questions under "Decisions to confirm" for the human. Don't settle them yourself.

Then run `{{docsCheckCmd}}` and fix every error.

#### E2E

{{e2eProcedure}}

#### Review

Ask the reviewer before the pull request: `/review <scope>`. It follows [REVIEW.md](REVIEW.md), edits nothing, and reports findings most serious first. Give it the scope (the uncommitted diff, a commit, a branch) and what to focus on.

Always have the reviewer look at a change that touches {{riskAreasInline}}. A spec-only or small docs change can skip it.

{{loopSection}}
### Git

- Branch off `{{git.baseBranch}}`. Never commit to it directly.
- Commit only your own files: other sessions may share this working tree, so check `git status` first and commit with {{commitHow}}.
- Commit messages: a subject naming the rule IDs, then a body saying what changed and why.{{coAuthorLine}}
- Never push, merge or rebase unless the human asks.

### What stays with the human

{{humanOnlyList}}

Stop and ask when a spec doesn't settle something, or when a change would touch {{riskAreasInline}} beyond what was asked.
