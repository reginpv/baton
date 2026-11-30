## Working with agents

> This section is managed by baton. Change `baton.json` and run `{{batonCmd}} sync`; edits made here are overwritten.

Every tool shares one harness: this file, [REVIEW.md](REVIEW.md), [{{docs.dir}}/README.md]({{docs.dir}}/README.md) and the project's commands. The tool folders only point back here, so a change to a procedure goes in this file or the doc it links.

{{rolesSection}}
### Procedures

Each procedure is also a slash command of the same name in {{commandToolsInline}}: `/verify`, `/spec`, `/review` and the others below. {{codexNote}}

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

#### Setup

Fill in this project's docs from its code: once after the first sync, and again after a large change. It runs as the setup role, {{roles.setup.label}}: `{{batonCmd}} setup` starts it, or run `/setup` in that tool. It writes docs only, never app code. Write down only what the code shows: never invent a rule, a token, a path or a name. Where the code doesn't settle something, ask the human, one question at a time, with your recommendation first.

1. **Read the project.** `package.json` and its scripts, `docker-compose.yml`, `next.config.*`, `components.json`, the root layout and `globals.css` (under `src/app/` or `app/`), `prisma/schema.prisma`, the route tree, and the folders that hold server actions, the UI kit, hooks and stores. Read every doc under `{{docs.dir}}/` before writing one.
2. **Brand** (`{{docs.dir}}/rules-brand.md`). From `globals.css`: every `--brand-*` token with its light value, what it's for and its utility; the status colour sets; the shadcn token layer, if any; how the dark theme is switched on and what has a dark value; the fonts and how they load; the type and radius scales; the units and their px exceptions; and the hard-coded colours that stay on purpose. Replace each "_To fill in_" note. Ask what a colour is for when its name doesn't say.
3. **Project rules** (the "Project rules" section of `{{docs.dir}}/rules-frontend.md` and `{{docs.dir}}/rules-backend.md`). The project's own names for what the stack rules describe: where actions live, the access guards, the exact result type, the shared schema module, the session helper, the error logger, the audit log, the toast hook and action wrapper, the UI kit, which models soft-delete, the public-ID scheme. Add the rules the code clearly follows that the stack rules don't cover. Where the project deliberately does something else, write it there and name the stack rule it replaces. Remove what only repeats a stack rule. Never edit between the `baton:begin` and `baton:end` markers.
4. **This file.** Fill in "Project" and "Architecture" where they still say "_To fill in_": what the project is and who uses it; the main folders, the data model in a few lines, how a request flows. Put the detail in `{{docs.dir}}/architecture-<topic>.md` and link it. Add a "Local development" section: how to start it (the dev scripts), the Docker services and their host ports, which env file each way of running loads (by file name only, never its contents), and how to migrate and seed a fresh database. Where the project differs from "Local development" in the backend rules, say so in "Project rules" there.{{deploySetupNote}}
5. **The docs index.** In `{{docs.dir}}/README.md`, list every doc, and add each spec's prefix to "Rule prefixes". Specs are `feature-<name>.md` (can be switched off or sold separately) or `core-<name>.md` (every user gets it).
6. Run `{{docsCheckCmd}}` and fix every error. Report what you filled in, what you asked, and what's still open.

{{loopSection}}
### Secrets

Whatever you read or print goes into the chat, and from there to the model's provider. So never read, print, search or copy a `.env*` file, and never print environment variables (`env`, `printenv`, `echo $VAR`, a dump of `process.env`). If a task needs a secret's value, stop and ask the human. Never write a secret into code, a doc, a commit or a handover file.

### Database

{{dbProcedure}}

### Git

- `{{git.mainBranch}}` changes only through a pull request from `{{git.baseBranch}}`. Nobody commits or pushes to `{{git.mainBranch}}` directly, and no other branch opens a pull request into it. If asked to, quote this rule and stop.
- Branch off `{{git.baseBranch}}`. Never commit to it directly: a branch reaches `{{git.baseBranch}}` through a pull request.
- Commit only your own files: other sessions may share this working tree, so check `git status` first and commit with {{commitHow}}.
- Commit messages: a subject naming the rule IDs, then a body saying what changed and why.{{coAuthorLine}}
- Never push, merge or rebase unless the human asks.

### What stays with the human

{{humanOnlyList}}

Stop and ask when a spec doesn't settle something, or when a change would touch {{riskAreasInline}} beyond what was asked.
