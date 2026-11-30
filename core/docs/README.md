# Docs

Start with [AGENTS.md]({{docsToRoot}}AGENTS.md) at the repository root: the commands, the architecture, and the rules most likely to bite. This page explains how the docs are organised and how to write one, then lists every doc.

## How the docs are organised

Every doc is one of five kinds. Its kind decides its file name and what goes in it.

| Kind | File name | What goes in it |
| --- | --- | --- |
| **Overview** | `product-overview.md` | The product for non-engineers: who it's for, what each part does, what has shipped and what's next. Plain language, no rule IDs or code paths, and a link to the spec behind each part. |
| **Spec** | `feature-<name>.md`, `core-<name>.md` | What one feature or core area does: its rules, the test that checks each, what isn't tested, and what isn't built. |
| **Architecture** | `architecture-<topic>.md` | How the code is put together across features: the stack, the folder layout, access, the API. |
| **Conventions** | `rules-<area>.md` | How to write code and UI here: `rules-frontend.md`, `rules-backend.md`, `rules-brand.md`. The frontend and backend ones start with the stack's rules, kept by baton; the project's own follow under "Project rules". |
| **Operations** | `runbook.md`, `todo.md` | Things that break and how to fix them; known work that isn't scheduled yet. |

**Feature or core?** A **feature** is something that can be switched off or sold separately. **Core** is what every user gets whatever is switched on: signing in, accounts, notifications, email, billing, admin.

**No dated records.** The docs describe the code as it is on the main branch. Plans for shipped work, change logs, test runs and one-off reports don't live here: git history and pull requests have them.

## Rules for every doc

- **Docs describe the main branch.** If a change makes a doc wrong, fix the doc in the same change: its rules, its Tests and "Not covered by tests" lists, and "Where it lives".
- **Each fact has one home.** Write it once, in the doc whose kind fits, and link to it from everywhere else.
- **Link to code as the source of truth.** Don't copy constants, lists or schemas into a doc; name the file that owns them.
- **Don't hand-write lists the code can produce**, such as every route or every package.
- **Name files in kebab-case.** UPPER_CASE is only for `README.md` in any folder and `AGENTS.md` at the root.
- **List every doc in the index below.**

## Specs

A spec says what a feature does, precisely enough to test.

### The template

````markdown
# <Feature name>

> **Draft, not built yet.** (only while it's a draft)

One paragraph: what it's for, and who uses it.

## Vocabulary

The words the rules use, one line each.

## What people see

The pages and what's on them, briefly.

## Rules

- **XX-1 Short name.** The rule, in plain words.
- **XX-2 …**

## Tests

- path/to/some.test.ts: XX-1, XX-2
- e2e/some.spec.ts: XX-3

## Not covered by tests

- XX-4: why, and what checks it instead.

## Decisions to confirm

1. The open question, the options, and the recommended one. The human decides; the answer replaces this item.

## Not built yet

What was left out on purpose, so nobody files it as a bug.

## Where it lives

The module folder, the main files, the routes and the models.
````

### Rules and their IDs

- Every rule has an ID: the spec's **prefix**, a dash and a number (`RP-4`), at the start of its list item. Pick a new prefix in the table below before writing a new spec.
- **IDs are permanent.** Never renumber a rule or reuse a number. When a rule is dropped, keep its line and mark it **Retired**, with a word on why.
- **Every rule is tested or listed under "Not covered by tests".** The Tests section maps each test file to the rules it checks. Tests name their rules in a `describe` or `test` title (`test('RP-4: a refund over the limit needs approval', …)`), so searching for an ID finds its tests.
- `{{docsCheckCmd}}` fails on a rule that is in neither list, a test file that doesn't exist, and a test file that never names a rule it's listed for.

### From draft to shipped

1. **Draft.** The spec with the "Draft, not built yet" note, plus an **Implementation plan** section at the end.
2. **Building.** The plan stays in the spec and is ticked off as steps merge. The note says what's built so far.
3. **Shipped.** Remove the draft note and the plan (git keeps them).

### Rule prefixes

| Prefix | Spec |
| --- | --- |
| | |

## Index

| Doc | Kind | What it covers |
| --- | --- | --- |
| [README.md](README.md) | | This page |
{{docsIndexRows}}
