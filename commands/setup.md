---
description: Fill in this project's docs from its code - brand, project rules, architecture
argument-hint: "[brand | frontend | backend | architecture; all of them when none is given]"
---

Set up this project's docs from its code. Areas: $ARGS$ (all of them when none is given).

Write down only what the code shows. Never invent a rule, a token, a path or a name. Where the code doesn't settle something, ask the human, one question at a time, with your recommendation first. This command writes docs only: don't change any app code.

1. **Read the project.** `package.json`, `next.config.*`, `components.json`, the root layout and `globals.css` (under `src/app/` or `app/`), `prisma/schema.prisma`, the route tree under `app/`, and the folders that hold server actions, the UI kit, hooks and stores. Read every doc under `{{docs.dir}}/` before writing one.
2. **Brand** (`{{docs.dir}}/rules-brand.md`). From `globals.css`: every `--brand-*` token with its light value, what it's for and its utility; the status colour sets; the shadcn token layer, if there is one; the dark theme (how it's switched on, and what has a dark value); the fonts and how they load; the type and radius scales; the units and their px exceptions; and the hard-coded colours that stay on purpose. Keep the page's sections and replace each "_To fill in_" note. Ask what a colour is for when its name doesn't say.
3. **Project rules** (the "Project rules" section of `{{docs.dir}}/rules-frontend.md` and `{{docs.dir}}/rules-backend.md`). The project's own names for what the stack rules describe: where actions live, the access guards, the exact result type, the shared schema module and field helpers, the session helper, the error logger, the audit log, the toast hook and the action wrapper, the UI kit's folder and components, which models soft-delete, and the public-ID scheme. Add any rule the code clearly follows that the stack rules don't cover. Where the project deliberately does something else, write it there and name the stack rule it replaces. Remove anything that only repeats a stack rule. Never edit between the `baton:begin` and `baton:end` markers.
4. **AGENTS.md.** Fill in "Project" (one paragraph: what it is and who uses it) and "Architecture" (the main folders, the data model in a few lines, how a request flows) where they still say "_To fill in_". Put the detail in `{{docs.dir}}/architecture-<topic>.md` and link it from there.
5. **The docs index.** In `{{docs.dir}}/README.md`, list every doc in the index, and add each existing spec's prefix to "Rule prefixes". Spec names follow that page: `feature-<name>.md` for what can be switched off or sold separately, `core-<name>.md` for what every user gets.
6. Run `{{docsCheckCmd}}` and fix every error. Then report what you filled in, what you asked, and what's still open.
