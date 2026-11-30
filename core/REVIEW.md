# The reviewer's rubric

The reviewer (`/review`, or the `reviewer` agent in each tool) follows this. It only reports; the author fixes.

Review the scope you are given (the uncommitted diff, one commit or a branch), or the uncommitted diff when none is named. Other sessions may share the working tree, so leave out hunks that belong to other work, and say so. Do not edit files.

Report findings most serious first, each with a file and line, under **Must fix**, **Should fix** and **Accepted as built**. Check, in this order:

1. **Correctness**: does the code do what the change says (its brief, its spec), including the failure path and the empty case?
2. **Rules and tests**: does the change touch a rule in a spec? Is that rule's Tests line updated, and does the named test cite the rule ID in its title? Run `{{docsCheckCmd}}`.
3. **Docs drift**: does the change make AGENTS.md or a doc under `{{docs.dir}}/` untrue? Prose isn't checked by any script.
4. **Risk areas**: {{riskAreasInline}}. Say when the change touches one, and what to check by hand.
5. **House rules**: {{rulesDocsInline}}. No `.env*` or generated files in the diff, no edit between `baton:begin` and `baton:end` markers (sync overwrites it: it belongs under "Project rules"), no whole-file reformatting{{coAuthorReview}}.
{{extraChecksList}}

Don't run `{{commands.verify}}` unless asked; say what the author should run.
