# baton

One agent harness for every AI coding tool, for apps built with **Next.js, Postgres with Prisma, and Tailwind**, generated from one config file.

Baton ships the rules for that stack: server actions, caching, Prisma migrations and deletes, Tailwind tokens, forms, page speed. Each project adds its own on top. You write your project's rules, review rubric and docs conventions once. `baton sync` turns them into the files each tool reads: Claude Code, OpenCode, Codex CLI, Cursor, Gemini CLI and GitHub Copilot. It also sets up a three-role loop that works across tools: an **orchestrator** plans and reviews, an **implementer** builds one step at a time, and a **reviewer** checks the result. To change which tool or model plays a role, edit one line and sync again.

```text
baton.json ──► baton sync ──► AGENTS.md (managed section)   REVIEW.md   docs/README.md
                                     ├─► handover/  the loop: README, DRIVE.md, templates, deny files
                                     └─► .claude/  .opencode/  .codex/  .cursor/  .gemini/  .github/prompts/
```

- **Built for one stack.** The frontend and backend rules for Next.js, Prisma and Tailwind come with baton and update when baton does. `/setup` reads your code and fills in what's yours: the brand, your helpers' names, the architecture.
- **Agnostic about everything else.** The stack is fixed, but the host, the coding tool, the provider and the model are yours to choose, for each role separately: planner (orchestrator), implementer, reviewer and setup, each with its own effort level. Rules live in `AGENTS.md`, and every tool folder only points back to it, so no rule is written twice.
- **Pluggable.** Put your own commands and roles in `.baton/`, and they're generated for every tool.
- **Safe on existing projects.** Sync only touches what it wrote. It won't replace your files unless you pass `--adopt`, and then it keeps a backup.
- **No dependencies.** Plain Node.js 20 or later. `baton db` uses the project's own `pg` package.

## Contents

- [Quick start](#quick-start) (and the [tutorial](TUTORIAL.md))
- [What you get](#what-you-get)
- [The loop](#the-loop)
- [Day to day](#day-to-day)
- [The config](#the-config)
- [Deploying](#deploying)
- [Adding it to an existing project](#adding-it-to-an-existing-project)
- [Your own commands and roles](#your-own-commands-and-roles)
- [How sync treats your files](#how-sync-treats-your-files)
- [Tool support](#tool-support)
- [Commands](#commands)
- [FAQ](#faq)
- [Developing the template](#developing-the-template)

## Quick start

New to baton? [TUTORIAL.md](TUTORIAL.md) walks a sample shop from adding baton to a feature built and reviewed, with the real output of each step.

Add baton to your project as a git submodule. Nothing is installed globally, and everyone on the team runs the same pinned version.

```bash
cd my-project
git submodule add https://github.com/reginpv/baton .tools/baton
node .tools/baton/bin/baton.mjs init
```

`init` writes `baton.json`, adds baton's scripts to `package.json` (below), and stops. It notes it if `package.json` lacks Next.js, Prisma or Tailwind. It also points `db.envFile` at the env file that sets `DATABASE_URL`, so agents can query the database without seeing the URL ([Secrets and the database](#secrets-and-the-database)).

**Keep your tools out of `.tools/`.** baton's own files sit inside your project now, so Jest or Vitest would run its tests, ESLint would lint it, and Tailwind would scan it for class names. `init` names each config it finds and what to add:

| Tool | Add |
| --- | --- |
| Jest | `'<rootDir>/.tools/'` to `testPathIgnorePatterns` |
| Vitest | `'.tools/**'` to `test.exclude` |
| ESLint | `'.tools/**'` to `ignores` |
| Tailwind | `@source not "../../.tools";` after `@import 'tailwindcss'` in `src/app/globals.css` (the path is from that file) |

That `node …` line is the only one you type. From then on, use the scripts `init` added (with `pnpm run`, `yarn` or `bun run` if that's your package manager):

| Script | Runs |
| --- | --- |
| `npm run baton:sync` | `baton sync`. Add `-- --dry-run` to see what it would write. |
| `npm run baton:setup` | `baton setup`, which syncs first when needed |
| `npm run baton:check` | `baton check` |
| `npm run baton:docs-check` | `baton docs-check` |
| `npm run baton:db -- read '<SQL>'` | `baton db` |
| `npm run baton -- <command>` | anything else |

A script your project already has under one of those names is left alone. The scripts are for people: the generated files tell agents to run baton by its path, because the permission rules (such as approving every `db write`) match that exact command.

Then check `commands.verify` (the one command that runs your whole local gate) and `roles` (which tool and model plays each part). The config has a JSON schema, so VS Code completes and explains every key. Then:

```bash
npm run baton:setup
```

It syncs first, which writes the files in [What you get](#what-you-get), then starts the tool, model and effort set in `roles.setup` (Claude Code on Opus at high effort, unless you change it) and runs `/setup` there. You can also run `/setup` yourself in any tool. It reads the code (`globals.css`, the root layout, `prisma/schema.prisma`, the route tree, where actions and the UI kit live) and fills in `docs/rules-brand.md`, the "Project rules" in `docs/rules-frontend.md` and `docs/rules-backend.md`, and AGENTS.md's Project, Architecture and Local development sections. It asks you only about what the code doesn't settle, and it changes no app code. Read what it wrote, then commit everything, including `.gitmodules`, `package.json` and `.baton/state.json`.

**Teammates** clone with `git clone --recurse-submodules`, or run `git submodule update --init` in an existing clone.

**To update baton:**

```bash
git submodule update --remote .tools/baton
npm run baton:sync
```

`init` records how you ran it in `commands.baton`, so the generated `AGENTS.md`, `REVIEW.md` and `handover/` files tell people and agents to run `node .tools/baton/bin/baton.mjs sync` and `… docs-check`, not a global `baton`.

The rest of this README writes `baton …` for `npm run baton:…` (or `node .tools/baton/bin/baton.mjs …`). If you'd rather install it once for all projects, clone the repo and `npm link` it, and `baton` is on your PATH. `init` adds no scripts then.

## What you get

| Path | Owned by | What it is |
| --- | --- | --- |
| `AGENTS.md` | you, except one section | The rulebook every tool reads. Its "Working with agents" section is managed: the roles, the procedures (Verify, Spec, E2E, Review, Setup), the rules for secrets and the database, git rules, and what stays with the human. |
| `REVIEW.md` | you (seeded) | The reviewer's rubric: correctness, rules and tests, docs drift, risk areas, house rules. |
| `docs/README.md` | you (seeded) | How docs are organised: specs with permanent rule IDs, each mapped to a test. |
| `docs/rules-frontend.md`, `docs/rules-backend.md` | you, except one block | The stack's rules in a managed block at the top, updated by every sync. The backend rules include local development (a Docker Postgres started by `npm run dev:docker`) and deploying. Your own rules go under "Project rules" and win where the two differ. |
| `docs/rules-brand.md` | you (seeded) | The brand's tokens, fonts, dark theme, radius and units, with `globals.css` as the source of truth. `/setup` fills it in. |
| `docs/architecture-hosting.md`, and `vercel.json` or a `Dockerfile` | you (seeded) | With `deploy.host` set: the host's deploy files, and a doc on how the app is hosted ([Deploying](#deploying)). |
| `handover/README.md` | generated | The loop: roles, files, rules for the implementer, one step start to finish. |
| `handover/DRIVE.md` | generated | The exact prompt (RELAY) and headless command (DRIVE) for your implementer's tool, its deny list, and how to recover a hung run. |
| `handover/_templates/` | generated | Brief, fix, report and review templates. |
| `handover/STATUS.md`, `HANDOVER.md`, `plan.md` | you (seeded) | The orchestrator's working files. |
| `handover/*.drive.json` | generated | Deny rules for unattended runs. |
| Tool folders | generated | See [Tool support](#tool-support). |

Each tool gets the same slash commands. Codex has no project commands, so you ask it for the procedure by name.

| Command | Who | What it does |
| --- | --- | --- |
| `/setup [area]` | orchestrator | Fill in the brand, project rules and architecture docs from the code |
| `/spec <area>` | anyone | Write or update a spec, with rule IDs and tests |
| `/verify` | anyone | Run the gate, and report the first failure |
| `/e2e <specs>` | anyone | Run end-to-end specs (only when `commands.e2e` is set) |
| `/review <scope>` | reviewer | Read-only review against `REVIEW.md` |
| `/plan <spec>` | orchestrator | Turn a spec's implementation plan into `handover/plan.md` |
| `/brief <step>` | orchestrator | Settle decisions, write the step's brief, update STATUS |
| `/implement <step>` | implementer | Build the step from its brief, write `report.md` |
| `/orchestrate [step]` | orchestrator | Pick up the current step and move it on |
| `/handover` | orchestrator | Rewrite `HANDOVER.md` for the next session |

The last five are left out when the loop is personal (`handover.committed: false`).

## The loop

```mermaid
flowchart LR
  H([Human]) -- decisions --> O[Orchestrator]
  O -- brief.md --> I[Implementer]
  I -- commits + report.md --> O
  O -- branch --> R[Reviewer]
  R -- findings --> O
  O -- "review.md, fix-n.md (at most 2 rounds)" --> I
  O -- "done, or: needs you" --> H
```

The roles pass work through files in `handover/`, not pasted prompts. That makes every handoff readable, reviewable and resumable:

1. **Decisions.** The orchestrator settles what the step needs from you: open items in the spec's "Decisions to confirm". It asks one question at a time, with its recommendation first.
2. **Brief.** It writes `handover/<step>/brief.md`: exact behaviour, files, rule IDs, tests, and when to stop.
3. **Build.** The implementer builds on the step's branch, runs the gate, commits, and writes `report.md`.
4. **Review.** The orchestrator reads the report and the diff, runs the gate itself, and writes `review.md`. On risky steps it also has the reviewer look. Problems go in `fix-<n>.md`, and after `loop.maxFixRounds` it stops and asks you.
5. **Done.** It reports what's left for you, such as a migration to apply or a push.

There are three ways to run the implementer (`roles.implementer.mode`):

| Mode | Who runs the implementer | Good for |
| --- | --- | --- |
| `relay` | You paste the prompt from `DRIVE.md` into it | Trying a new model; tools with no headless mode |
| `drive` | The orchestrator, headless, in the background | A cheap model doing the typing while a strong one plans and reviews |
| `subagent` | An agent inside the orchestrator's own tool | One tool, two models (e.g. Opus plans, Sonnet builds) |

## Day to day

**Start a session:** in the orchestrator's tool, run `/orchestrate`, or say "Read handover/README.md and handover/STATUS.md, and carry on as the orchestrator."

**New feature:**

```text
/spec checkout refunds            → docs/feature-refunds.md, with rules RF-1… and an implementation plan
/plan docs/feature-refunds.md     → handover/plan.md, steps 1..n
/brief 1                          → asks you what's open, then writes handover/1/brief.md
```

The orchestrator then runs the implementer (DRIVE), or you paste the prompt (RELAY). It reviews and either reports the step done or writes a fix round.

**Small change, no loop:** work as usual in any tool, then `/verify` and `/review`.

**Questions about the data:** ask in plain words ("how many orders were refunded this week?", "mark order 123 as refunded"). The agent writes the SQL and runs it with `baton db read`, or with `baton db write`, which asks you first. `baton db log` shows what ran.

**Switch providers:** edit `roles` and run `baton sync`. For example, to move the implementer from OpenCode to Codex:

```jsonc
"implementer": { "tool": "codex", "model": "gpt-5.5-codex", "mode": "drive" }
```

`DRIVE.md` now holds the `codex exec` command, `.codex/` gets an implementer profile and command rules, and `handover/opencode.drive.json` is deleted.

**Before a pull request:** `baton check` exits 1 if someone changed the config without syncing. Put it in CI next to your docs check. In GitHub Actions, give `actions/checkout` `submodules: true` so `.tools/baton` is there.

## The config

A full example, as `init` writes it:

```jsonc
{
  "$schema": ".tools/baton/schema/baton.schema.json",
  "preset": "nextjs-prisma",
  "project": { "name": "shop", "description": "One paragraph for AGENTS.md." },
  "harnesses": ["claude", "opencode", "codex", "cursor", "gemini", "copilot"],
  "roles": {
    "orchestrator": { "tool": "claude",   "model": "claude-opus-5-5" },
    "implementer":  { "tool": "opencode", "model": "opencode-go/deepseek-v4.1-flash", "mode": "drive" },
    "reviewer":     { "tool": "claude",   "model": "claude-sonnet-5-5" },
    "setup":        { "tool": "claude",   "model": "claude-opus-5-5", "effort": "high" }
  },
  "commands": {
    "baton": "node .tools/baton/bin/baton.mjs", // how this project runs baton
    "dev": "npm run dev:docker",           // the local database and dev server; only you run it
    "verify": "npm run verify",            // required: the whole local gate
    "test": "npm test",
    "lint": "npm run lint",
    "docsCheck": "node .tools/baton/bin/baton.mjs docs-check",
    "e2e": "npm run test:e2e",
    "e2eOne": "npx playwright test {spec}"
  },
  "git": { "mainBranch": "main", "baseBranch": "dev", "branchPattern": "step-<step>", "commitOnly": true, "coAuthoredBy": false },
  "loop": { "maxFixRounds": 2 },
  "handover": { "dir": "handover", "committed": true },
  "docs": { "dir": "docs", "rulesDocs": ["docs/rules-frontend.md", "docs/rules-backend.md", "docs/rules-brand.md"] },
  "review": {
    "riskAreas": ["authentication and sessions", "access control", "billing", "Prisma migrations", "data deletion"],
    "extraChecks": ["**Prisma**: a schema change comes with a hand-written migration; …"]
  },
  "humanOnly": ["any push, merge or pull request", "applying a migration", "deploying"],
  "permissions": {
    "interactive": { "allow": [], "ask": ["shell:git push*"], "deny": ["shell:rm -rf *", "read:**/.env*"] },
    "unattended": {
      "allow": ["shell:git add*", "shell:git commit*", "shell:npx prisma validate*"],
      "deny": ["shell:git push*", "shell:*prisma migrate*", "shell:npm run db:*", "read:**/.env*"]
    }
  },
  "db": { "envFile": ".env.docker", "urlVar": "DATABASE_URL", "allowRemoteWrites": false },
  "deploy": { "host": "vercel" },
  "mcp": { "playwright": { "command": ["npx", "-y", "@playwright/mcp"] } }
}
```

| Key | What it controls |
| --- | --- |
| `harnesses` | The tools to generate files for. Dropping one deletes what sync generated for it and takes back its JSON entries. |
| `roles.<role>.tool` / `.model` | Who plays each role: orchestrator, implementer, reviewer and setup. The model is written in the tool's own spelling, which also names the provider where the tool needs it (`opencode-go/deepseek-v4.1-flash`). Leave out `setup` and it's the orchestrator. |
| `roles.<role>.effort` | How hard the model thinks, in the tool's own words. Claude Code uses `--effort` (low to max), OpenCode a model variant (`provider/model#high`), and Codex `model_reasoning_effort`. It applies to headless runs, `baton setup`, Codex profiles, and the `/setup` command in the setup role's tool. Cursor, Gemini and Copilot have no setting for it, so sync warns and leaves it out. |
| `roles.implementer.mode` | `relay`, `drive` or `subagent` ([the loop](#the-loop)). |
| `commands` | What the procedures run. `baton` is how the generated instructions call baton itself (`init` sets it to the path you ran it from; empty means `baton` on PATH). `dev` starts the local database and the dev server (`init` looks for a `dev:docker` script, then `dev`). Only you run it: agents ask you to, and unattended runs are denied it. `e2e` empty leaves out the E2E procedure and `/e2e`. `e2eOne` must contain `{spec}`. |
| `git` | `mainBranch` is the production branch. Nobody commits or pushes to it, and it changes only through a pull request from `baseBranch` (`dev`), which work branches off. `init` takes `mainBranch` from the remote's default branch and `baseBranch` from a `dev` or `develop` branch. If there isn't one, it says to make `dev`. Sync warns when the two are the same. Also: step branch names, `git commit --only` for shared working trees, and Co-Authored-By trailers. |
| `loop.maxFixRounds` | Fix rounds per step before the orchestrator stops and asks. |
| `handover.committed` | `true`: the loop is the team's. `false`: it's personal, git-excluded and kept out of AGENTS.md and the tool folders. |
| `docs.rulesDocs` | The convention docs the reviewer checks against. `rules-frontend.md` and `rules-backend.md` get the stack's rules and `rules-brand.md` the brand layout; any other name is seeded as a stub. |
| `review.riskAreas` | Always reviewed, flagged for a check by hand, and a reason to stop and ask. |
| `review.extraChecks` | Numbered checks added to a new REVIEW.md. |
| `humanOnly` | What agents never do. "A fix round past the limit" is added for you. |
| `permissions` | One rule language for every tool ([below](#permissions)). |
| `db` | The database agents may query ([below](#secrets-and-the-database)). `init` sets `envFile` to the env file the dev script loads (`dotenv -e .env.docker`), or else the first of `.env.local`, `.env.development.local`, `.env.development` and `.env` that sets `urlVar`. It also notes which file it chose. `allowRemoteWrites` (off) lets `baton db write` change a database that isn't on this machine. An empty `urlVar` switches it off. |
| `deploy.host` | `vercel`, `coolify`, or empty for another host. Adds that host's deploy files, the hosting doc and its deploy rules ([below](#deploying)). |
| `mcp` | MCP servers, written into each tool's MCP config. |

### Permissions

A rule is `shell:<command glob>`, `read:<path glob>` or `edit:<path glob>`. A bare string is a shell rule.

- **`interactive`** is for sessions a person is watching, and is written to `.claude/settings.json` and `opencode.json`. In Codex, `ask` becomes a `prompt` rule and `deny` becomes `forbidden`.
- **`unattended`** is for headless runs. `deny` should list everything only a human does. Each tool gets the list in its own format (see [Tool support](#tool-support)). Cursor and Gemini have no "ask", so their project config gets the unattended deny list for every session.
- Claude Code in `-p` mode refuses anything not allowed. Its drive file allows your `commands` plus `unattended.allow`.
- With `db` set, sync adds the database rules to both lists ([below](#secrets-and-the-database)). You don't write them in `baton.json`.
- Sync denies a push to `git.mainBranch` in both lists (`git push origin main`, `git push -u origin main`, `git push origin HEAD:main`), so even a yes in a watched session can't push there. A prefix rule can't catch every way to write a push, so also protect the branch on your git host: pull requests only, from `dev`.

**A deny rule counts only once tested.** `DRIVE.md` gives a test: deny a harmless `echo`, start a run that's asked to run it, and check it's refused.

### Secrets and the database

Whatever an agent reads goes into the chat and to the model's provider. A comment at the top of a `.env` file can't prevent that, because the agent sees the comment only after it has read the secrets. So baton keeps agents away from the file and gives them another way to reach the database:

- **`.env*` files can't be read.** The preset denies `read:**/.env*` in watched sessions too, not just unattended runs. An "ask" rule wouldn't be enough: a single yes in a busy session puts every secret in the chat. Note that this also blocks `.env.example`.
- **AGENTS.md says it too.** Its Secrets section tells agents never to read, print or search `.env*` files or environment variables. That covers the shell (`cat .env`, `printenv`), which a `read:` rule doesn't stop, and Codex and Copilot, which have no rule for reading files.
- **The database goes through baton.** `baton db read '<SQL>'` and `baton db write '<SQL>'` read `db.urlVar` from `db.envFile` themselves, so no agent ever sees the URL. Postgres only, through the project's own `pg` package.
  - **Read** runs one statement in a read-only transaction that is always rolled back. The statement can't commit early or switch the transaction to read-write. It runs without asking.
  - **Write** runs one statement and commits it. It asks every time in a watched session, and is denied in unattended runs. In Cursor and Gemini, which have no "ask", it's denied in every session. It only changes a database on this machine (localhost, a loopback address, a Unix socket or `host.docker.internal`), so an approved write can't land on a shared or production database through a wrong env file. `db.allowRemoteWrites: true` lifts that.
  - **The database is your local one**, the Docker Postgres that `commands.dev` starts (see "Local development" in `docs/rules-backend.md`). When it's down, agents ask you to start it rather than starting it themselves.
  - **Every run is logged** in `.baton/db-audit.log`, one JSON line each: the time, read or write, `host:port/database` (never the user or password), the branch, the SQL, and the result or error. `baton db log` shows the latest. The log stays out of git, since SQL can hold customer data, and agents are denied edits to it. It's a record, not a lock: anything with shell access could still delete it.
  - For a hard read-only guarantee, point `db.urlVar` at the URL of a database role with `SELECT` rights only.
- **Sync warns** when:
  - an `.env` file is committed or not ignored
  - agents may read `.env*` files after a yes, or at all
  - a configured tool can't enforce `read:` rules
  - `db.envFile` doesn't set `db.urlVar`
  - `pg` is missing

Keeping production secrets out of local `.env` files matters more than any of this. If a development key leaks, it's cheap to rotate.

## Deploying

Set `deploy.host` to where the app runs, and sync adds what that host needs, with the database migrations wired in. `init` sets it for you when it finds `vercel.json` (Vercel) or a `Dockerfile` (Coolify).

```jsonc
"deploy": { "host": "vercel" }   // or "coolify", or "" for another host
```

| | Vercel | Coolify |
| --- | --- | --- |
| **Files sync adds** | `vercel.json` | `Dockerfile`, `.dockerignore`, `scripts/migrate-on-start.mjs` |
| **Migrations run** | In the build: `buildCommand` runs `prisma migrate deploy` on production builds, before `npm run build`. A failed migration fails the build. | As the container starts: `migrate-on-start.mjs`, then `next start`. A failed migration stops the new container before it serves. |
| **Over** | `DATABASE_URL_UNPOOLED`, else `DATABASE_URL` | The same; the script refuses a URL that goes through a pooler |
| **Crons** | `crons` in `vercel.json` | Scheduled Tasks, added by hand in Coolify, each a `curl` to `localhost:3000/api/cron/<name>` |
| **Build-time variables** | Every variable | Only those marked "Available at Buildtime", each an `ARG` in the Dockerfile |
| **Agents may not run** | `vercel` | `coolify`, `docker push` |

Either way you also get:

- **`docs/architecture-hosting.md`**, the hosting doc: environments, how a deploy and its migrations work, every environment variable by name with whether the build reads it, the crons, and the limits. `/setup` fills in the "_To fill in_" parts from the code and asks you the rest (the plan, the providers, the URLs).
- **"Deploying" in `docs/rules-backend.md`**, part of the stack rules. The build never reads the database. Migrations run on deploy, over a direct connection. Every migration must work with the build that's still serving (add a column before code uses it, drop it a deploy later). `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` stays fixed. A cron route checks `CRON_SECRET`. Then the rules for your host only, such as "a new cron route gets its `vercel.json` entry in the same change".

The samples come from two production apps: one on Vercel with Neon, and one on a VPS running Coolify. They're in [core/deploy/](core/deploy/).

**These are seeded files**, written once if missing and then yours. Sync never changes or deletes them, including when you switch hosts. A file you already had is left alone, and sync checks it for what a deploy relies on:

- `vercel.json`'s `buildCommand` doesn't run `prisma migrate deploy` (a note)
- the `Dockerfile` never runs a migration (a note)
- `.dockerignore` doesn't list `.env*`, so your env files would go into the image (a warning)
- `pg`, which `migrate-on-start.mjs` needs, is missing (a warning)
- the project installs with pnpm, yarn or bun, but the new `Dockerfile` uses `npm ci` (a note, the first time)

**Another host** (Netlify, Fly.io, Railway, …): leave `deploy.host` empty. The general deploy rules still apply, and the rules doc asks you to write under "Project rules" how migrations and crons run there.

## Adding it to an existing project

```bash
cd existing-project
baton init              # notes what already exists
baton sync --dry-run    # "warn" lines are files it will leave alone
baton sync --adopt      # take them over, with backups in .baton/backup/<time>/
```

- **An existing `## Working with agents` section in AGENTS.md** is replaced by the managed one only with `--adopt`. The managed section is generic, so move anything project-specific out of it first: "there is no CI", a special e2e command, a branch flow. Put it in your own sections (Commands, or a "Project rules" section). Another tool's markers right after the section, such as `<!-- BEGIN:nextjs-agent-rules -->`, are left in place.
- **Existing `docs/rules-frontend.md` and `docs/rules-backend.md`** are left alone until you pass `--adopt`. That puts the stack's rules in a managed block under the title, above what you had, with a backup, followed by an empty "Project rules" section if the doc has none. Then remove what your sections repeat, or run `/setup` to do it, and keep only what's specific to the project. An existing `docs/rules-brand.md` is never touched.
- **Existing tool files** (`.claude/commands/*.md`, `.opencode/agents/*.md`, `handover/README.md`) are taken over only with `--adopt`. A file that already matches what sync would write is taken over silently.
- **JSON settings** (`.claude/settings.json`, `opencode.json`, …) are merged, never replaced. Your entries stay, and baton adds its own. If your rules are spelled differently from the preset's (`git push *` against `git push*`), you'll get both: change the config to match yours.
- **A personal loop.** If `handover/` is git-ignored (even before the folder exists), `init` sets `handover.committed: false`. The loop then stays out of AGENTS.md and the team's tool folders, and baton lists `/handover/` and `/.baton/` in `.git/info/exclude`.
- **Line endings** are kept: a CRLF file stays CRLF.

## Your own commands and roles

Put markdown files in your project's `.baton/` folder, and sync generates them for every tool:

```markdown
<!-- .baton/commands/ui-check.md -->
---
description: Open a page in a real browser and report console and network errors
argument-hint: <url or route>
---

Use the Playwright MCP server to open $ARGS$, take a screenshot, and report any console
or network errors. Then run `{{commands.verify}}` if you changed anything.
```

- `$ARGS$` becomes each tool's argument token: `$ARGUMENTS`, `{{args}}`, `${input:args}`.
- `{{dotted.keys}}` fill in from the config, such as `{{commands.verify}}` and `{{handover.dir}}`. A key with no value fails the sync, so a typo can't ship as a blank.
- **Roles** go in `.baton/roles/<name>.md`, with `description` and optionally `readOnly: true`. They become subagents in Claude Code and OpenCode.
- **A file with a built-in's name replaces the built-in:** `.baton/roles/reviewer.md` or `.baton/commands/review.md`.

Tool-specific extras that don't fit, such as Claude Code skills, can stay in the tool's folder by hand. Sync never touches files it didn't write.

## How sync treats your files

| Kind | Files | Behaviour |
| --- | --- | --- |
| **Generated** | tool folders, `handover/README.md`, `DRIVE.md`, `_templates/`, `*.drive.json` | Rewritten every sync, and deleted when no longer produced. If one was edited by hand, it's overwritten with a backup and a warning. |
| **Seeded** | `AGENTS.md`, `REVIEW.md`, `docs/README.md`, `docs/rules-*.md`, `STATUS.md`, `HANDOVER.md`, `plan.md`, and the host's files ([Deploying](#deploying)) | Written once if missing, then yours. |
| **Managed block** | AGENTS.md "Working with agents", the stack rules in `docs/rules-frontend.md` and `docs/rules-backend.md`, `.github/copilot-instructions.md`, `.gitignore`, `.geminiignore`, `.git/info/exclude` | Only the text between `baton:begin` and `baton:end` markers. If that text was edited by hand since the last sync, it's still replaced, but the file is backed up first and sync warns. Put project rules under "Project rules", outside the markers. |
| **Merged JSON** | `.claude/settings.json`, `.mcp.json`, `opencode.json`, `.cursor/cli.json`, `.cursor/mcp.json`, `.gemini/settings.json` | Only the entries baton added. Entries it no longer wants are removed, and yours stay. |

`.baton/state.json` records what sync wrote, so it can tell its files and entries from yours. Commit it.

## Tool support

| Tool | Reads rules from | Commands | Agents | Permissions | Headless run |
| --- | --- | --- | --- | --- | --- |
| **Claude Code** | `CLAUDE.md` → `@AGENTS.md` | `.claude/commands/` | `.claude/agents/` | `.claude/settings.json`; `handover/claude.drive.json` | `claude -p` |
| **OpenCode** | `AGENTS.md` | `.opencode/commands/` | `.opencode/agents/` (orchestrator as a primary agent) | `opencode.json`; `handover/opencode.drive.json` | `opencode run` ✅ tested |
| **Codex CLI** | `AGENTS.md` | (ask by name) | profiles in `.codex/config.toml` | `.codex/rules/baton.rules` | `codex exec` |
| **Cursor** | `AGENTS.md` + `.cursor/rules/baton.mdc` | `.cursor/commands/` | | `.cursor/cli.json` | `cursor-agent -p` |
| **Gemini CLI** | `AGENTS.md` (via `.gemini/settings.json`) | `.gemini/commands/*.toml` | | `tools.exclude`, `.geminiignore` | `gemini -p` |
| **GitHub Copilot** | `AGENTS.md` + `.github/copilot-instructions.md` | `.github/prompts/*.prompt.md` | | `--deny-tool` flags | `copilot -p` |

**What "tested" means.** The OpenCode DRIVE command and deny file have been run end to end: a push was refused only with all three settings `DRIVE.md` explains. The other tools' headless flags and permission formats follow their documentation but haven't been run here yet, so `DRIVE.md` marks them **Not tested yet**. Run one throwaway headless run and the deny test before trusting a new tool unattended, and please open an issue or PR with what you find.

Known limits:

- Codex matches command rules on whole words, so a pattern like `npm run db:*` can't be expressed. The rules file lists any it skipped. Codex and Copilot also have no rule for reading files, so `read:` rules don't apply to them. For `.env` files, only AGENTS.md's Secrets rule covers them, and sync warns about it.
- Codex loads `.codex/` only once you've marked the project as trusted.
- Cursor's and Gemini's deny lists live in project settings, so they also apply to interactive sessions. In those two, `baton db write` is refused in every session: run writes yourself.

## Commands

```text
baton init [dir] [--force]
baton sync [dir] [--dry-run] [--adopt]
baton setup [dir] [--print]  sync if needed, then start roles.setup's tool, model and effort on /setup
baton check [dir]          exit 1 when generated files are out of date
baton docs-check [dir]     exit 1 on broken links, or spec rules with no test or reason
baton db read '<SQL>'      one statement, read-only, always rolled back (run from the project root)
baton db write '<SQL>'     one statement, committed; agents need approval every time
baton db log [n]           the last n runs from .baton/db-audit.log
```

`docs-check` is a small docs gate for projects without their own. It fails on:

- relative links in any `.md` file that point at nothing
- in a spec (a doc with a `## Rules` section), a rule ID that's in neither "Tests" nor "Not covered by tests" (unless marked Retired), or one used twice
- a test file listed under Tests that doesn't exist, or that never names a rule it's listed for

When the project has no `docs:check` script, `commands.docsCheck` is `<commands.baton> docs-check`. From the submodule that's `node .tools/baton/bin/baton.mjs docs-check`, so it works for teammates and agents who don't have `baton` installed.

## FAQ

**Why AGENTS.md and not CLAUDE.md, .cursorrules, GEMINI.md…?** Most tools now read `AGENTS.md`. For the ones that don't by default, sync writes a one-line pointer. One file means a rule can't drift between tools.

**Why files instead of pasting prompts between tools?** A brief, a report and a review on disk can be read, diffed, resumed after a crash, and handed to a different model next time. A pasted prompt is gone once the chat ends.

**Can the orchestrator and implementer be the same tool?** Yes. Use `subagent` mode with two models, or `relay`/`drive` with a second headless session of the same tool.

**Do I need all six tools?** No. List only the ones you use in `harnesses`. Each role's tool must be listed.

**Does baton assume a host?** No, but it has deploy files for two: Vercel and Coolify ([Deploying](#deploying)). Deploying stays with the human, whatever the host. `init` looks for a host's config and keeps its deploy CLI out of unattended runs: `vercel.json` (`vercel`), `netlify.toml` (`netlify`), `fly.toml` (`fly`, `flyctl`), `wrangler.toml` (`wrangler`), `railway.json` (`railway`), a `Dockerfile` (`docker push`). For any other host, add its CLI to `permissions.unattended.deny`.

**How do I update a project when the template improves?** Run `git submodule update --remote .tools/baton` (or pull your global clone), then run `baton sync` in the project. Generated files and managed blocks update; seeded files and your own entries don't.

**Can I change the built-in wording?** Yes. Override a role or command in `.baton/`. A stack rule your project does differently goes under "Project rules", naming the rule it replaces. Or fork the template and edit `core/` (the stack rules are in `core/stack/`), `roles/` and `commands/`. They're plain markdown with `{{placeholders}}`.

## Developing the template

```text
bin/baton.mjs          the CLI
lib/                     config and context (config.mjs), file ownership (plan.mjs), sync, init, docs-check, permissions, db (baton db)
adapters/                one file per tool: emit() writes its files, headless() describes its unattended run
core/                    AGENTS.md, REVIEW.md, docs and handover templates
core/stack/              the stack's frontend and backend rules (the managed blocks)
core/deploy/<host>/      each host's deploy files, its hosting doc and its deploy rules
roles/, commands/        the built-in roles and slash commands
presets/                 the starting config for `baton init`
schema/                  the config's JSON schema
test/                    node:test suite
```

```bash
npm test
node bin/baton.mjs docs-check
```

To add a tool, write `adapters/<tool>.mjs` with `emit(plan, ctx)` and `headless(ctx, { role, model, prompt })`. Then register it in `adapters/index.mjs` and `TOOLS` in `lib/config.mjs`, add it to the schema's `tool` enum, and add a test.
