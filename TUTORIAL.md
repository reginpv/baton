# Tutorial: baton on a sample shop

This walks one small project from no harness to a feature built, reviewed and ready for you to merge. You'll add baton, choose who plays each role, generate the files, let `/setup` fill in the docs from the code, then take one feature, refunds, through spec, plan, brief, build and review.

Every command and output here comes from a real run on a sample shop. Steps 1–3 and 7 were run with baton 0.5, the rest with baton 0.4. Long outputs are trimmed (`…`). Your agents will word things differently, but the steps, the files and what they ask of you are the same.

**You need:** Node.js 20 or later, git, a Next.js app with Prisma and Tailwind, and at least one coding tool. This run uses Claude Code for every role; [step 6](#6-switch-a-role-to-another-tool-or-model) moves the implementer to OpenCode.

## Contents

1. [The sample](#the-sample)
2. [Add baton](#1-add-baton)
3. [Choose the roles](#2-choose-the-roles)
4. [Generate the files](#3-generate-the-files)
5. [Fill in the docs: `baton setup`](#4-fill-in-the-docs-baton-setup)
6. [Build a feature](#5-build-a-feature)
7. [Switch a role to another tool or model](#6-switch-a-role-to-another-tool-or-model)
8. [Ask about the data](#7-ask-about-the-data)
9. [Update baton](#8-update-baton)
10. [What to remember](#what-to-remember)

## The sample

A small shop: customers see their orders, and staff can cancel one. It has what baton expects to find:

```text
package.json                 next 16, react 19, @prisma/client 7 with pg, tailwindcss 4, zod 4
                             "dev:docker": "docker compose up -d --wait && next dev"
docker-compose.yml           Postgres 18 for local development, on port 5442
.env.local                   DATABASE_URL for that Postgres (git-ignored)
prisma/schema.prisma         User, Product, Order, OrderItem
src/app/globals.css          brand tokens in @theme and :root, a .dark block
src/app/layout.tsx           Inter and Fraunces through next/font
src/app/orders/page.tsx      the customer's orders, inside <Suspense>
src/lib/actions/orders.ts    listMyOrders, getOrderStats, cancelOrder ('use server')
src/lib/actions/types.ts     ActionResult<T>
src/lib/auth/guards.ts       requireUser, requireStaff, getCachedSession
src/lib/schemas/orders.ts    cancelOrderSchema (zod)
src/components/ui-kit/       Button
vercel.json                  it's hosted on Vercel
```

## 1. Add baton

Add baton as a submodule, pin a release, and run `init`:

```bash
git submodule add https://github.com/reginpv/baton .tools/baton
git -C .tools/baton checkout v0.5.0
node .tools/baton/bin/baton.mjs init
```

```text
Wrote …/shop/baton.json.
  note    package.json has no "test:e2e" script: add one, or change commands.e2e
  note    src/app/globals.css: add `@source not "../../.tools";` after the Tailwind import, or Tailwind scans baton's files for class names
  note    Vercel config found: unattended runs may not run `vercel*` (permissions.unattended.deny)
  note    agents' `node .tools/baton/bin/baton.mjs db` uses the database in .env.local (the first env file that sets DATABASE_URL): change db.envFile if that's not your local one
  note    added the "baton", "baton:sync", "baton:check", "baton:setup", "baton:docs-check", "baton:db" scripts to package.json: commit them with baton.json

Next:
  1. Read and edit baton.json: the roles and models, the commands, the risk areas, the deny rules, the database.
  2. npm run baton:sync -- --dry-run   to see what it will write (optional)
  3. npm run baton:setup   syncs, then fills in the brand, the project rules and the architecture from your code (roles.setup picks the tool and model)
```

`init` read `package.json` for the commands (`dev:docker` became `commands.dev`), found `vercel.json` and kept `vercel` out of unattended runs, set the main branch to `main` and the base branch to `dev` (main changes only through a pull request from dev), and found that `.env.local` holds `DATABASE_URL`. It checked only that the variable is there, and printed nothing from the file. It wrote `baton.json`, added `baton:sync`, `baton:setup` and the other scripts to `package.json`, and stopped, so you can read the config before anything else is written. That `node …` line is the last one you type: from here on it's `npm run baton:…`.

baton's own files now sit inside the project, so keep your tools out of `.tools/`. Otherwise Jest or Vitest runs baton's tests, ESLint lints it, and Tailwind scans it for class names. `init` names each config it finds. For the sample, that's Tailwind, so `src/app/globals.css` gets one line:

```css
@import 'tailwindcss';
@source not "../../.tools";
```

With Jest, add `'<rootDir>/.tools/'` to `testPathIgnorePatterns`. With ESLint, add `'.tools/**'` to `ignores`.

## 2. Choose the roles

`baton.json` has a JSON schema, so your editor completes and explains every key. Read these first:

```jsonc
{
  "harnesses": ["claude", "opencode"],          // only the tools you use
  "roles": {
    "orchestrator": { "tool": "claude", "model": "claude-opus-5-5" },
    "implementer":  { "tool": "claude", "model": "claude-sonnet-5-5", "mode": "drive" },
    "reviewer":     { "tool": "claude", "model": "claude-sonnet-5-5" },
    "setup":        { "tool": "claude", "model": "claude-opus-5-5", "effort": "high" }
  },
  "commands": {
    "dev": "npm run dev:docker",                // the local database and dev server; only you run it
    "verify": "npm run verify",                 // the whole local gate; sync refuses to run without it
    "e2e": "",                                  // no Playwright yet, so the E2E procedure is left out
    "e2eOne": ""
  },
  "db": { "envFile": ".env.local", "urlVar": "DATABASE_URL" },
  "review": {
    "riskAreas": ["authentication and sessions", "access control", "payments and refunds", "email",
                  "Prisma migrations", "data deletion", "the UI kit and design tokens"]
  }
}
```

- **Each role** has its own `tool`, `model` and `effort`. The orchestrator plans and reviews, the implementer builds one step at a time, the reviewer reads changes and edits nothing, and setup fills in the docs. They can be four different tools, from different providers.
- **`mode: "drive"`** means the orchestrator runs the implementer headless and reads its report. `relay` means you paste the prompt into the implementer's tool yourself. `subagent` means it runs inside the orchestrator's own tool.
- **`riskAreas`** are always reviewed, and they're a reason for an agent to stop and ask. This shop takes payments, so "payments and refunds" replaces the preset's "billing".
- **The deny lists** under `permissions` are what agents may never run. The preset already keeps pushes, merges and migrations away from unattended runs, and `.env` files away from every agent.
- **`commands.dev`** starts the local database and the dev server, `npm run dev:docker` by baton's backend rules. Only you run it. When the database is down, agents ask you to start it.
- **`db`** names the env file and variable that hold the database URL. `init` takes the env file the dev script loads (`dotenv -e …`), or else the first of `.env.local`, `.env.development.local`, `.env.development` and `.env` that sets `DATABASE_URL`, and says which it chose. The sample's `dev:docker` loads no file of its own (Next.js reads `.env.local`), so it's `.env.local`. [Step 7](#7-ask-about-the-data) puts it to use.

## 3. Generate the files

```bash
npm run baton:sync -- --dry-run    # list what it would write
npm run baton:sync
```

```text
Done: 40 created, 1 updated, 0 deleted.
```

```text
AGENTS.md, CLAUDE.md          the rulebook every tool reads, and Claude Code's pointer to it
REVIEW.md                     the reviewer's rubric
docs/README.md                how the docs are organised: specs with rule IDs, each mapped to a test
docs/rules-frontend.md        the stack's frontend rules, kept by baton, then "Project rules" for yours
docs/rules-backend.md         the same, for server actions, Prisma and caching
docs/rules-brand.md           the brand's layout, for /setup to fill in
handover/                     the loop: README, DRIVE.md, STATUS.md, plan.md, templates, deny file
.claude/  .opencode/          the slash commands (/spec, /plan, /brief, /review, /setup …) and the reviewer agent
.mcp.json  opencode.json      MCP servers and permissions, merged with anything already there
```

Each tool folder only points back to `AGENTS.md`, so a rule is never written twice. A second `sync` changes nothing, and two checks confirm the state:

```text
$ npm run -s baton:sync
Everything is up to date.
$ npm run -s baton:check
baton check: generated files are up to date.
$ npm run -s baton:docs-check
docs-check: 16 files, no problems.
```

Commit everything, including `.gitmodules`, `package.json` and `.baton/state.json`. Put `baton check` in CI, so a config change without a sync fails the build.

## 4. Fill in the docs: `baton setup`

```text
$ npm run -s baton:setup
Setup runs on Claude Code (claude-opus-5-5, high effort):
  claude --model claude-opus-5-5 --effort high /setup
```

This opens the setup role's tool, model and effort on `/setup`. Had you skipped step 3, it would have synced first. You can also type `/setup` in any tool yourself. It reads `globals.css`, the root layout, the schema, the routes and where actions and the UI kit live. It writes docs only, and asks you about what the code doesn't settle. Its report from the sample, trimmed:

```text
What I filled in
- docs/rules-brand.md: every --brand-* token with its light value, what it's for and its
  Tailwind class; the danger and success pairs, the two fonts and how they load, the radius
  overrides, units, and dark mode.
- "Project rules" in docs/rules-frontend.md and docs/rules-backend.md: where things live (UI kit,
  component classes, actions, schemas, guards, Prisma client), how errors are shaped, the guard
  pattern, the session helper. IDs are UUIDs checked with z.guid(), and money is whole cents.
- AGENTS.md "Architecture" plus docs/architecture-overview.md.

Questions I'd have asked
1. What turns on dark mode? The CSS defines a .dark class, but nothing in the code sets it.
2. What should variant="secondary" look like? There's no .button--secondary style …

Problems in the code (docs only, so nothing fixed)
- Access control (fix first): getOrderStats is exported from a 'use server' file with no
  guard. Any browser can read the count and total revenue of paid orders.
- Payments: cancelOrder cancels a paid order with no refund step …
```

That first problem was a real gap in the sample. Read what `/setup` wrote, fix anything it got wrong, and commit it.

## 5. Build a feature

The feature is refunds: staff refund a paid order, in full or in part, with a reason, and the customer sees it. It goes through the loop: **spec → plan → brief → build → review**, with you deciding what only a person should.

### 5.1 The spec: `/spec`

In the orchestrator's tool:

```text
/spec refunds: staff refund a paid order, in full or in part, with a reason; the customer sees the refund on their order
```

It reads the code and writes `docs/core-refunds.md`: what people see, the rules with permanent IDs, which test checks each rule, what isn't built, and an implementation plan. Some of its 17 rules:

```markdown
## Rules

- **RF-1 Staff only.** Only staff can refund an order. The action checks access with `requireStaff()`
  before it reads its input. A customer or a signed-out caller gets the guard's message, and nothing is written.
- **RF-5 Never more than was paid.** The amount can't be more than the order's refundable amount. …
- **RF-7 Two refunds at once can't overshoot.** Reading the refundable amount and writing the refund
  happen in one `prisma.$transaction` …
- **RF-9 Refunds are permanent.** No action edits or deletes a refund. …
- **RF-11 The app records, it doesn't pay.** A refund calls no payment provider and moves no money. …
```

What the code can't settle goes under "Decisions to confirm", each with options and a recommendation. The rules are written to the recommended option, so they change if you pick another:

```markdown
1. **Does a refund move money?** No payment provider is in the code, so the app can't send money back.
   Options: (a) record only, and staff refund in the payment provider's dashboard; …
3. **Several refunds per order?** Options: (a) as many partial refunds as fit in the total;
   (b) one refund per order, full or partial. **Recommended: (a).**
```

These are yours. Answer them in the orchestrator's session. When you do, each one becomes "Settled":

```markdown
3. **Settled 2026-11-30: several refunds per order.** An order takes as many partial refunds as fit in its total.
```

### 5.2 The plan: `/plan`

```text
/plan docs/core-refunds.md
```

`handover/plan.md` turns the spec's plan into steps a cheaper model can follow. It starts with ground rules taken from your docs (access first in every action, one result shape, schemas in `src/lib/schemas/`, hand-written migrations), then gives each step its rules, what it depends on, what to read first, what to build and which tests to write:

```markdown
## Step 1: Data and schema

**Rules:** RF-2, RF-3, RF-8 (the columns). **Depends on:** nothing.
**Blocked by:** Decisions 1, 3, 4, 5, 9 and 10, plus `npm install` and the docs committed to a branch.

**Read first:** `prisma/schema.prisma`, `src/lib/schemas/orders.ts`, `src/lib/actions/orders.ts`, …

**Build:**
- `prisma/schema.prisma`: a `Refund` model …
- `prisma/migrations/<timestamp>_refunds/migration.sql`: hand-written `CREATE TABLE "Refund"` …
- `src/lib/schemas/refunds.ts`: `refundOrderSchema` …

**Tests:** `src/lib/schemas/refunds.test.ts`:
- RF-2: a valid input parses. A non-UUID `orderId`, a `0`, `-1`, `1.5` or string `amountCents` fail. …
```

Four steps: data and schema, the refund action, the reads, the pages.

### 5.3 The brief: `/brief 1`

```text
/brief 1
```

The orchestrator settles what step 1 still needs from you, writes `handover/1/brief.md` (exact files, rules, tests, and when to stop), and points `handover/STATUS.md` at it. STATUS.md is the one place to look for where things stand:

```markdown
- **1, briefed 2026-11-30** (1/brief.md): the `Refund` model and its hand-written migration, the
  `node --test` loader and fakes, and `refundOrderSchema`. Rules RF-2, RF-3 and RF-8. **Current step.**
  - **Branch:** `step-1` from `refunds-docs`, a branch the human makes from `dev` …
  - **Run:** DRIVE, Claude Code `claude-sonnet-5-5`, with the command in DRIVE.md.
  - **Waiting on the human:**
    1. Confirm or change Decisions 1, 3, 4, 5, 9 and 10.
    2. Make `refunds-docs` from `dev` and commit to it the setup docs, the spec and `handover/` …
    3. Run `npm install` and commit the lockfile …
```

### 5.4 What only you do

The agents never push, merge, install packages, apply migrations, change data without your yes, or commit files that aren't theirs. In the sample, the first implementer run showed what happens when the human steps are skipped. It checked the brief's "Before you start" list, built nothing, and said why:

```markdown
## Why I stopped

1. **`docs/core-refunds.md` is untracked.** Brief "Before you start" 1 says to stop. …
2. **`refunds-docs` doesn't exist.** `git branch -a` lists only `main` and `dev`. …
3. **`node_modules/zod` and `node_modules/react` are missing.** … I may not run `npm install`.
```

The orchestrator agreed, called it "not a fix round", and left the step for you. Do what STATUS.md lists, then carry on:

```bash
git switch -c refunds-docs
git add AGENTS.md docs handover && git commit -m "Refunds: spec, plan and step 1's brief"
npm install && git add package-lock.json && git commit -m "Lockfile"
```

Ours stopped once more, for the same reason: `npm install` had failed on a version that doesn't exist (`next-auth@^5.0.0`), and nobody read the error. The second report said "check 2 still fails" and nothing else had changed. Fix the cause, then run again.

### 5.5 The build

Run `/orchestrate 1` in the orchestrator's tool. With the implementer in `drive` mode, it runs the command from `handover/DRIVE.md` in the background:

```bash
claude -p "Read AGENTS.md, handover/README.md, handover/STATUS.md and handover/1/brief.md, and do step 1 as that brief says. Write handover/1/report.md and stop." \
  --model claude-sonnet-5-5 --settings "…/handover/claude.drive.json" --setting-sources user \
  --permission-mode acceptEdits --output-format json > handover/1/implementer-0.json
```

`claude.drive.json` holds what an unattended run may and may not do: your commands and `permissions.unattended`, with pushes, merges, migrations, `.env` files and database writes denied. In `relay` mode you paste the prompt from `DRIVE.md` into the implementer's tool instead.

The implementer branches, builds, runs the gate, commits, and writes `handover/1/report.md`:

```markdown
## Branch and commits

- Branch: `step-1`, from `refunds-docs` (`37bc7f0`).
- This round:
  - `060d414`: RF-8: Refund model and migration
  - `64e780f`: Test harness: node --test loader and fakes
  - `9868c15`: RF-2, RF-3: refundOrderSchema

## What changed

1. **Refund model and migration (RF-8 columns).** … `prisma/migrations/20261130120000_refunds/migration.sql` …
   **The migration is not applied.** It needs the human's `0_init` baseline first (Decision 10a) …

## Tests

- `src/lib/schemas/refunds.test.ts`:
  - RF-2: valid input parses unchanged; a bad UUID fails on `orderId`; `0` and `-1` fail on `amountCents` …
  - RF-3: missing, `''` and `'   '` reasons fail on `reason`; 500 characters pass and 501 fail …

## The gate

`npm run verify`: passed. 10 tests (5 RF-2, 3 RF-3, 2 harness) in 3 suites, 0 failures.
`npx prisma validate`: passed.
```

Each test title names its rule (`'RF-5: …'`), so searching for a rule ID finds its tests, and `docs-check` fails a spec whose rule has neither a test nor a reason.

### 5.6 The review

The same `/orchestrate 1` then reviews the round. The orchestrator reads the report and the diff, runs the gate itself, and writes `handover/1/review.md`. This step adds a migration, one of the risk areas, so it also had the reviewer agent review the branch:

```markdown
## Round 0, third run (commits `060d414`, `64e780f`, `9868c15` on `step-1`)

The orchestrator ran: `npm run verify` passed, with 10 tests in 3 suites … `npx prisma validate` passed. …
The step adds a Prisma migration, so the reviewer agent reviewed `37bc7f0..step-1` too.

### Must fix

None.

### Should fix

- **The draft note contradicted itself.** … **The orchestrator fixed it** … in its own commit on `step-1`.
- **Carried into step 2's brief, not fixed now.** `test/fakes/prisma.ts`: `$transaction(fn)` hands the
  callback the outer `prisma`. So a `refundOrder` that writes through `prisma` instead of `tx` would still pass. …

### Noted, outside this step

- **NextAuth v4 is installed, but the code is written for v5.** … The tests fake `@/lib/auth/config`, so the gate
  can't see this, but the real app's sign-in will break. This is authentication and a dependency, so it stays with the human.

### Verdict

**Done.** No fix round was needed, so the count stays at 0 of 2.
```

When something must change, the review says so under "Must fix" and the orchestrator writes `handover/1/fix-1.md`. The implementer then runs again in the same session, and the orchestrator reviews again. A step gets at most `loop.maxFixRounds` fix rounds (2 here). If the last one doesn't settle it, the orchestrator stops and asks you.

The review also caught the version fix from 5.4: `next-auth` had been moved to v4, but the code calls v5's API. The tests couldn't see that.

### 5.7 Done: what's left for you

The orchestrator ends with what only you can do:

```text
Waiting on you
1. The migration isn't applied. Mark the existing database as 0_init first, then apply
   20261130120000_refunds, then restart the dev server. …
2. NextAuth is now v4, but the code needs v5. … I recommend pinning a v5 beta. I didn't touch this,
   because authentication stays with you.
3. Pushing step-1 and opening a pull request, when you're ready.

Go on to step 2? No. It needs your answers on Decisions 2 and 8 first … Once you've answered, run /orchestrate 2.
```

Apply the migration, push `step-1`, open the pull request, and answer the next decisions. The next steps go the same way, each on its own branch. At the end of a session, `/handover` rewrites `handover/HANDOVER.md`, so the next session (any tool, any model) can pick up from there.

## 6. Switch a role to another tool or model

Change only the role in `baton.json`. To move the implementer to OpenCode with a DeepSeek model at high effort:

```jsonc
"implementer": { "tool": "opencode", "model": "opencode-go/deepseek-v4.1-flash", "effort": "high", "mode": "drive" }
```

```text
$ npm run -s baton:sync -- --dry-run
  update  AGENTS.md
  update  handover/README.md
  update  handover/DRIVE.md
  create  handover/opencode.drive.json
  delete  handover/claude.drive.json
```

The roles table in `AGENTS.md` now says `OpenCode (opencode-go/deepseek-v4.1-flash, high effort), DRIVE`. `DRIVE.md` holds the new command, with the effort as OpenCode's model variant and its own deny file:

```bash
OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_CONFIG="…/handover/opencode.drive.json" \
  opencode run --standalone -m opencode-go/deepseek-v4.1-flash#high --auto --format json "Read AGENTS.md, …"
```

Nothing else changes: the spec, the plan, the brief and the rules don't depend on who plays a role. Effort works the same way for every role. Claude Code takes `--effort`, OpenCode a model variant (`#high`) and Codex `model_reasoning_effort`. Cursor, Gemini and Copilot have no setting, so sync warns and leaves it out.

## 7. Ask about the data

Agents can query the database and change data for you. They never see `DATABASE_URL`, because baton reads it from `.env.local` itself. The database is the local one in Docker. Starting it is yours to do:

```bash
npm run dev:docker      # docker compose up -d --wait, then next dev
```

Then ask in plain words, in any tool: "How many orders came in this week, by status?" The agent writes the SQL and runs it with `baton db read`. A read runs in a read-only transaction that is always rolled back, so it runs without asking:

```text
$ node .tools/baton/bin/baton.mjs db read 'select status, count(*), sum("totalCents") as cents from "Order" where "createdAt" >= current_date - 7 group by status order by status'
-- localhost:5442/shop, read-only, rolled back: SELECT, 2 rows
{"status":"PENDING","count":"1","cents":"2400"}
{"status":"PAID","count":"3","cents":"9600"}
```

The output names the database by host, port and name only, never the user or the password. Next: "Cancel Ben's pending order." AGENTS.md has the agent check with a read first, then say what the write will change:

```text
$ node .tools/baton/bin/baton.mjs db read 'select o.id, o.status, o."totalCents" from "Order" o join "User" u on u.id = o."userId" where u.email = $$ben@example.com$$ and o.status = $$PENDING$$'
-- localhost:5442/shop, read-only, rolled back: SELECT, 1 row
{"id":"a1d40000-0000-4000-8000-000000000003","status":"PENDING","totalCents":2400}
```

`$$…$$` is how Postgres writes text with no quotes to escape, which keeps the whole statement inside one pair of single quotes. The write itself is `baton db write`. Claude Code stops and shows you that exact command, and it runs only once you say yes:

```text
$ node .tools/baton/bin/baton.mjs db write 'update "Order" set status = $$CANCELLED$$ where id = $$a1d40000-0000-4000-8000-000000000003$$ and status = $$PENDING$$ returning id, status'
-- localhost:5442/shop, committed: UPDATE, 1 row
{"id":"a1d40000-0000-4000-8000-000000000003","status":"CANCELLED"}
```

A write sent as a read fails in Postgres. The read-only transaction refuses it:

```text
$ node .tools/baton/bin/baton.mjs db read 'delete from "Order" where status = $$CANCELLED$$'
baton: cannot execute DELETE in a read-only transaction (on localhost:5442/shop)
```

Every run, including the ones that failed, goes into `.baton/db-audit.log`, which git ignores. `baton db log` shows the latest:

```text
$ node .tools/baton/bin/baton.mjs db log
2026-11-30T11:23:06.710Z  read   localhost:5442/shop  SELECT 2
    select status, count(*), sum("totalCents") as cents from "Order" where "createdAt" >= current_date - 7 group by status order by status
2026-11-30T11:23:06.892Z  read   localhost:5442/shop  SELECT 1
    select o.id, o.status, o."totalCents" from "Order" o join "User" u on u.id = o."userId" where u.email = $$ben@example.com$$ and o.status = $$PENDING$$
2026-11-30T11:23:07.081Z  write  localhost:5442/shop  UPDATE 1
    update "Order" set status = $$CANCELLED$$ where id = $$a1d40000-0000-4000-8000-000000000003$$ and status = $$PENDING$$ returning id, status
2026-11-30T11:23:07.298Z  read   localhost:5442/shop  FAILED: cannot execute DELETE in a read-only transaction
    delete from "Order" where status = $$CANCELLED$$
```

Some limits:

- **Writes go only to this machine.** If `.env.local` pointed at a shared or production database, `baton db write` would refuse to change it, and log the refusal. Set `db.allowRemoteWrites` in `baton.json` only if you mean to write there.
- **Unattended runs can read but not write.** Writes are denied in them.
- **Cursor and Gemini can't ask**, so they're denied writes in every session.

## 8. Update baton

```bash
git -C .tools/baton fetch --tags
git -C .tools/baton checkout v0.7.0        # the release you want; or: git submodule update --remote .tools/baton
npm run baton:sync
git add .tools/baton && git commit -m "baton 0.7.0"
```

Sync updates what baton owns: the managed sections, the stack rules in their block, the tool folders and the loop's templates. It leaves your docs, your "Project rules" and your own config entries alone.

## What to remember

- **`baton.json` is the one place to change things.** Edit it and run `sync`. Never edit a generated file or the text between `baton:begin` and `baton:end`: the next sync overwrites it, keeping a backup.
- **Your rules go under "Project rules"** in the rules docs, and they win where they differ from a stack rule. Name the stack rule they replace.
- **`STATUS.md` says what's waiting on you.** Decisions, branches, installs, migrations, pushes and merges are yours.
- **Agents never see a secret.** They can't read `.env` files, and `baton db` reads the database URL itself. Each write needs your yes, and every query is logged.
- **A stopped run isn't a failure.** An agent that can't meet its brief stops and says why, rather than guessing.
- **Any tool, any model, per role.** The stack is fixed: Next.js, Prisma, Tailwind. The rest is yours to choose.
