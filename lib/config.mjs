import { readdirSync } from 'node:fs';
import { basename, join, posix } from 'node:path';
import { blockText, render } from './render.mjs';
import { AUDIT_LOG } from './db.mjs';
import { HUMAN_COMMANDS, parseRule } from './permissions.mjs';
import {
  TEMPLATE_ROOT,
  UserError,
  batonCommand,
  bullets,
  deepMerge,
  listJoin,
  parseFrontmatter,
  readTemplate,
  readText,
} from './util.mjs';

export const CONFIG_FILE = 'baton.json';
export const TOOLS = ['claude', 'opencode', 'codex', 'cursor', 'gemini', 'copilot'];
export const TOOL_LABEL = {
  claude: 'Claude Code',
  opencode: 'OpenCode',
  codex: 'Codex CLI',
  cursor: 'Cursor',
  gemini: 'Gemini CLI',
  copilot: 'GitHub Copilot',
};
/** Tools with project-level slash commands, and with project-level agent files. */
export const HAS_COMMANDS = ['claude', 'opencode', 'cursor', 'gemini', 'copilot'];
export const HAS_AGENTS = ['claude', 'opencode'];
export const MODES = ['relay', 'drive', 'subagent'];
export const ROLE_NAMES = ['orchestrator', 'implementer', 'reviewer', 'setup'];

/** How each tool takes a reasoning effort: a flag, a model variant, or a config key. Others have none. */
export const EFFORT = {
  claude: 'the `--effort` flag (low, medium, high, xhigh, max)',
  opencode: 'a model variant, `provider/model#<effort>` (the variants depend on the provider)',
  codex: 'the `model_reasoning_effort` setting (minimal, low, medium, high)',
};

/** Convention docs baton knows: `stack` ones carry baton's Next.js, Prisma and Tailwind rules in a managed block. */
const RULE_DOCS = {
  frontend: { stack: true, covers: 'Components, Tailwind styling, forms, write feedback, page speed' },
  backend: { stack: true, covers: 'Server actions, reads and caching, mutations, Prisma, local development, deploying, deletes, IDs in URLs' },
  brand: { stack: false, covers: 'Tokens, colours, fonts, dark theme, radius and units' },
};

/**
 * Hosts baton has deploy files for, from core/deploy/<host>/: the files sync seeds (project
 * path: template file), and the host's CLIs, which unattended runs never run.
 */
export const DEPLOY_HOSTS = {
  vercel: { label: 'Vercel', files: { 'vercel.json': 'vercel.json' }, deny: ['shell:vercel*'] },
  coolify: {
    label: 'Coolify',
    files: { Dockerfile: 'Dockerfile', '.dockerignore': '.dockerignore', 'scripts/migrate-on-start.mjs': 'migrate-on-start.mjs' },
    deny: ['shell:coolify*', 'shell:docker push*'],
  },
};
export const HOSTING_DOC = 'architecture-hosting.md';

export const DEFAULTS = {
  preset: 'nextjs-prisma',
  project: { name: '', description: '' },
  harnesses: [...TOOLS],
  roles: {
    orchestrator: { tool: 'claude', model: '', effort: '' },
    implementer: { tool: 'claude', model: '', effort: '', mode: 'relay' },
    reviewer: { tool: 'claude', model: '', effort: '' },
  },
  commands: { baton: '', dev: '', verify: '', test: '', lint: '', docsCheck: '', e2e: '', e2eOne: '' },
  git: { mainBranch: 'main', baseBranch: 'dev', branchPattern: 'step-<step>', commitOnly: true, coAuthoredBy: true },
  loop: { maxFixRounds: 2 },
  handover: { dir: 'handover', committed: true },
  docs: { dir: 'docs', rulesDocs: [] },
  review: { riskAreas: [], extraChecks: [] },
  humanOnly: [],
  permissions: {
    interactive: { allow: [], ask: [], deny: [] },
    unattended: { allow: [], deny: [] },
  },
  db: { envFile: '', urlVar: '', allowRemoteWrites: false },
  deploy: { host: '' },
  mcp: {},
};

export function loadConfig(root) {
  const text = readText(join(root, CONFIG_FILE));
  if (text == null) throw new UserError(`No ${CONFIG_FILE} in ${root}. Run \`${batonCommand(root)} init\` there first.`);
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new UserError(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
  }
  delete raw.$schema;
  const c = deepMerge(DEFAULTS, raw);
  if (!c.project.name) c.project.name = basename(root);
  // The setup role runs /setup. Left out, it is the orchestrator; on another tool, that tool's default model.
  const orch = c.roles.orchestrator;
  const own = raw.roles?.setup ?? {};
  const sameTool = !own.tool || own.tool === orch.tool;
  c.roles.setup = {
    tool: own.tool ?? orch.tool,
    model: own.model ?? (sameTool ? orch.model : ''),
    effort: own.effort ?? (sameTool ? orch.effort : ''),
  };
  validate(c);
  return c;
}

function validate(c) {
  const errs = [];
  if (!Array.isArray(c.harnesses) || c.harnesses.length === 0) errs.push('harnesses: list at least one tool');
  for (const h of c.harnesses ?? []) {
    if (!TOOLS.includes(h)) errs.push(`harnesses: unknown tool "${h}" (one of ${TOOLS.join(', ')})`);
  }
  for (const r of ROLE_NAMES) {
    const role = c.roles[r];
    if (!TOOLS.includes(role?.tool)) errs.push(`roles.${r}.tool: "${role?.tool}" is not one of ${TOOLS.join(', ')}`);
    else if (!c.harnesses.includes(role.tool)) errs.push(`roles.${r}.tool is "${role.tool}", which is not in harnesses`);
    if (role?.effort && !/^[\w-]+$/.test(role.effort)) errs.push(`roles.${r}.effort: "${role.effort}" should be one word, such as high`);
    if (role?.effort && role.tool === 'opencode' && !role.model) {
      errs.push(`roles.${r}.effort: OpenCode takes the effort as a model variant (provider/model#${role.effort}), so roles.${r}.model must be set too`);
    }
  }
  const imp = c.roles.implementer;
  if (!MODES.includes(imp.mode)) errs.push(`roles.implementer.mode: "${imp.mode}" is not one of ${MODES.join(', ')}`);
  if (imp.mode === 'subagent') {
    if (imp.tool !== c.roles.orchestrator.tool) {
      errs.push('roles.implementer.mode "subagent" needs the implementer on the same tool as the orchestrator');
    } else if (!HAS_AGENTS.includes(imp.tool)) {
      errs.push(`roles.implementer.mode "subagent" works with ${HAS_AGENTS.join(' or ')}, not ${imp.tool}`);
    }
  }
  if (!c.commands.verify) {
    errs.push('commands.verify is empty: set the one command that runs your whole local gate (lint, types, tests), e.g. "npm run verify"');
  }
  if (c.commands.e2eOne && !c.commands.e2eOne.includes('{spec}')) errs.push('commands.e2eOne must contain {spec}');
  if (!Number.isInteger(c.loop.maxFixRounds) || c.loop.maxFixRounds < 0) errs.push('loop.maxFixRounds must be a whole number');
  if (!/^[\w./-]+$/.test(c.handover.dir) || c.handover.dir.startsWith('/')) errs.push('handover.dir must be a relative folder');
  if (!/^[\w./-]+$/.test(c.docs.dir) || c.docs.dir.startsWith('/')) errs.push('docs.dir must be a relative folder');
  for (const [mode, lists] of Object.entries(c.permissions)) {
    for (const [effect, rules] of Object.entries(lists)) {
      if (!Array.isArray(rules)) {
        errs.push(`permissions.${mode}.${effect} must be a list`);
        continue;
      }
      for (const r of rules) {
        if (typeof r !== 'string' || !parseRule(r).pattern) errs.push(`permissions.${mode}.${effect}: bad rule ${JSON.stringify(r)}`);
      }
    }
  }
  if (c.db.urlVar && !/^[A-Za-z_]\w*$/.test(c.db.urlVar)) errs.push(`db.urlVar: "${c.db.urlVar}" should be a variable name, such as DATABASE_URL`);
  if (c.db.envFile && (!/^[\w./-]+$/.test(c.db.envFile) || c.db.envFile.startsWith('/'))) errs.push('db.envFile must be a file path relative to the project root, such as .env.local');
  if (typeof c.db.allowRemoteWrites !== 'boolean') errs.push('db.allowRemoteWrites must be true or false');
  if (c.deploy.host && !DEPLOY_HOSTS[c.deploy.host]) {
    errs.push(`deploy.host: "${c.deploy.host}" is not one of ${Object.keys(DEPLOY_HOSTS).join(', ')} (or "" for another host)`);
  }
  for (const [name, s] of Object.entries(c.mcp)) {
    if (!Array.isArray(s?.command) || !s.command.length) errs.push(`mcp.${name}.command must be a list, e.g. ["npx", "-y", "@playwright/mcp"]`);
  }
  if (errs.length) throw new UserError(`${CONFIG_FILE} has problems:\n${bullets(errs)}`);
}

const depth = (dir) => '../'.repeat(dir.split('/').filter(Boolean).length);
const code = (s) => `\`${s}\``;

export function buildContext(c, root) {
  const h = c.handover.dir;
  const committed = c.handover.committed;
  const roles = {};
  for (const r of ROLE_NAMES) {
    const role = c.roles[r];
    roles[r] = {
      ...role,
      toolLabel: TOOL_LABEL[role.tool],
      label: `${TOOL_LABEL[role.tool]}${role.model || role.effort ? ` (${[role.model && code(role.model), role.effort && `${role.effort} effort`].filter(Boolean).join(', ')})` : ''}`,
    };
  }
  roles.implementer.modeName = c.roles.implementer.mode.toUpperCase();

  const cmd = c.commands;
  const batonCmd = cmd.baton || 'baton';
  const docsCheck = cmd.docsCheck || `${batonCmd} docs-check`;
  const e2eOne = cmd.e2eOne ? cmd.e2eOne.replace('{spec}', '<spec>') : '';
  const risk = c.review.riskAreas.length
    ? listJoin(c.review.riskAreas)
    : 'authentication, access control, payments, data migrations and data deletion';
  const commandTools = c.harnesses.filter((t) => HAS_COMMANDS.includes(t)).map((t) => TOOL_LABEL[t]);
  const reviewerSeparate = c.roles.reviewer.tool !== c.roles.orchestrator.tool;

  const commandRows = [
    ['dev', 'the local database and the dev server: the human runs it'],
    ['verify', 'the full local gate: run before every commit and push'],
    ['test', 'unit tests'],
    ['lint', 'lint'],
    ['docsCheck', 'broken links, and rules without a test or a reason'],
    ['e2e', 'end-to-end tests'],
    ['e2eOne', 'one end-to-end spec'],
  ].filter(([k]) => cmd[k] || k === 'docsCheck');
  const width = Math.max(...commandRows.map(([k]) => (k === 'e2eOne' ? e2eOne : k === 'docsCheck' ? docsCheck : cmd[k]).length));
  const commandsList = [
    '```bash',
    ...commandRows.map(([k, what]) => {
      const v = k === 'e2eOne' ? e2eOne : k === 'docsCheck' ? docsCheck : cmd[k];
      return `${v.padEnd(width)}  # ${what}`;
    }),
    '```',
  ].join('\n');

  const humanOnly = [...c.humanOnly, `a ${ordinal(c.loop.maxFixRounds + 1)} fix round`];
  const db = dbCommands(c, batonCmd);

  const host = DEPLOY_HOSTS[c.deploy.host];
  const hostingDoc = `${c.docs.dir}/${HOSTING_DOC}`;

  const ctx = {
    ...c,
    permissions: withMainBranchRules(withHostRules(withHumanCommands(withDbRules(c.permissions, db), cmd), host), c.git),
    dbCmd: db,
    dbProcedure: db
      ? [
          `Query the database with ${code(`${db.read} '<SQL>'`)} and change it with ${code(`${db.write} '<SQL>'`)}. Both read ${code(c.db.urlVar)} from ${code(c.db.envFile || 'the environment')} themselves, so you never need its value. That's the local database${cmd.dev ? `, which ${code(cmd.dev)} starts` : ''}: if a command can't connect, ask the human to start it${cmd.dev ? ` with ${code(cmd.dev)}` : ''}. Don't start it yourself.`,
          '',
          `- **Read** runs in a read-only transaction that is always rolled back. Use it freely to answer a question or to check before a write.`,
          `- **Write** commits, and asks the human every time. Before running it, say in one line what it changes and how many rows you expect, and check that number with a read first. Schema changes go in a migration, never through ${code(db.write)}.${c.db.allowRemoteWrites ? '' : ' It writes only to a database on this machine and refuses any other host.'}`,
          `- One statement per run, as one argument in single quotes. Double-quote Prisma's mixed-case names inside it, and write text values as ${code('$$text$$')}, which needs no escaping: ${code(`'select id from "User" where email = $$ann@example.com$$'`)}. Windows PowerShell 5.1 drops those inner quotes: run it from Git Bash or PowerShell 7.`,
          `- Every run is logged in ${code(AUDIT_LOG)} with its target, SQL and result; ${code(db.log)} shows the latest. Never edit or delete the log.`,
        ].join('\n')
      : `No database command is set up (${code('db.urlVar')} in ${code(CONFIG_FILE)} is empty). Don't connect with a URL from an env file: ask the human to run the query.`,
    roles,
    root,
    toRoot: depth(h),
    docsToRoot: depth(c.docs.dir),
    batonCmd,
    docsCheckCmd: docsCheck,
    commandsList,
    commandsBlock: blockText('commands', commandsList),
    toolsInline: listJoin(c.harnesses.map((t) => TOOL_LABEL[t])),
    commandToolsInline: commandTools.length ? listJoin(commandTools) : 'no configured tool',
    codexNote: c.harnesses.includes('codex')
      ? 'Codex CLI has no project commands: ask it for a procedure by name ("follow the Spec procedure in AGENTS.md for …").'
      : '',
    verifyE2eLine: e2eOne ? ` Then run the end-to-end specs the change touches: ${code(e2eOne)}.` : '',
    e2eProcedure: cmd.e2e
      ? [
          e2eOne
            ? `Run the named specs one at a time with ${code(e2eOne)}. With none named, run ${code(cmd.e2e)}.`
            : `Run ${code(cmd.e2e)}.`,
          '',
          '- On a failure, re-run that one spec alone first (a first run can fail on a cold start), then read its trace and error output.',
          '- Check the spec cleans up whatever it creates.',
          "- Report the rule ID from the failing test's title.",
        ].join('\n')
      : `No end-to-end command is set up yet (${code('commands.e2e')} in ${code(CONFIG_FILE)}). Say so rather than claiming a flow was checked in the browser.`,
    riskAreasInline: risk,
    rulesDocsInline: c.docs.rulesDocs.length
      ? `the conventions in ${listJoin(c.docs.rulesDocs.map((p) => `[${p}](${p})`))}`
      : 'the conventions in AGENTS.md',
    extraChecksList: c.review.extraChecks.map((x, i) => `${i + 6}. ${x}`).join('\n'),
    humanOnlyList: bullets(humanOnly),
    commitHow: c.git.commitOnly ? `${code('git commit --only <your paths>')}` : 'a commit of your own files only',
    coAuthorLine: c.git.coAuthoredBy ? '' : ' No `Co-Authored-By` trailers.',
    coAuthorReview: c.git.coAuthoredBy ? '' : ', and no `Co-Authored-By` trailer',
    reviewerSeparate,
    maxFixRoundsWord: c.loop.maxFixRounds === 1 ? 'one fix round' : `${c.loop.maxFixRounds} fix rounds`,
    hostLabel: host?.label ?? '',
    hostingDoc: host ? hostingDoc : '',
    // The hosting doc's link to the backend rules, wherever docs.rulesDocs puts them.
    hostingBackendLink: posix.relative(c.docs.dir, c.docs.rulesDocs.find((p) => basename(p) === 'rules-backend.md') ?? `${c.docs.dir}/rules-backend.md`),
    deployLocalEnv: c.db.envFile || '.env.local',
    deploySetupNote: host
      ? ` Then fill in ${code(hostingDoc)} where it says "_To fill in_", from ${listJoin(Object.keys(host.files).map(code))} and the code: list every environment variable the code reads (${code('process.env.*')}) by name, with whether the build reads it, never its value; every route under ${code('app/api/cron/')} with its schedule; and the regions. Ask the human for the plan, the providers and the URLs.`
      : '',
  };
  ctx.deployRules = host
    ? render(readTemplate(`core/deploy/${c.deploy.host}/rules.md`), ctx, `core/deploy/${c.deploy.host}/rules.md`)
    : `_No host is set (${code('deploy.host')} in ${code(CONFIG_FILE)}), so these are the rules for any host. Write where the app runs, and how its migrations and crons run there, under "Project rules"._`;

  ctx.ruleDocs = c.docs.rulesDocs.map((path) => {
    const slug = basename(path, '.md').replace(/^rules-/, '');
    const area = slug.replace(/-/g, ' ');
    const known = RULE_DOCS[slug];
    return {
      path,
      slug,
      area,
      title: `${area[0].toUpperCase()}${area.slice(1)} conventions`,
      covers: known?.covers ?? `How to write ${area} code here`,
      stack: !!known?.stack,
    };
  });
  const stackDocs = ctx.ruleDocs.filter((d) => d.stack).map((d) => code(d.path));
  ctx.stackDocsInline = stackDocs.length ? listJoin(stackDocs, 'or') : 'the rules doc';
  ctx.docsIndexRows = [
    ...ctx.ruleDocs
      .filter((d) => d.path.startsWith(`${c.docs.dir}/`))
      .map((d) => `| [${d.path.slice(c.docs.dir.length + 1)}](${d.path.slice(c.docs.dir.length + 1)}) | Conventions | ${d.covers} |`),
    ...(host ? [`| [${HOSTING_DOC}](${HOSTING_DOC}) | Architecture | Where the app runs on ${host.label}: environments, deploys and migrations, environment variables, crons |`] : []),
  ].join('\n');

  ctx.rolesTable = [
    '| Role | Played by | Does |',
    '| --- | --- | --- |',
    `| Orchestrator | ${roles.orchestrator.label} | Plans each step, settles the human's decisions, writes briefs, runs or relays the implementer, reviews every round, decides fix rounds. |`,
    `| Implementer | ${roles.implementer.label}, ${roles.implementer.modeName} | Builds one step from its brief, runs ${code(cmd.verify)}, commits, writes ${code('report.md')}. |`,
    `| Reviewer | ${roles.reviewer.label} | Reads a change against [REVIEW.md](${depth(h)}REVIEW.md) and reports. Edits nothing. |`,
  ].join('\n');

  ctx.rolesSection = committed
    ? [
        '### Roles',
        '',
        ctx.rolesTable.replace(`](${depth(h)}REVIEW.md)`, '](REVIEW.md)'),
        `| Setup | ${roles.setup.label} | Fills in the brand, the project rules and the architecture docs from the code (${code(`${batonCmd} setup`)}). Writes docs only. |`,
        '',
        `How work passes between them, one step at a time: [${h}/README.md](${h}/README.md). Who plays which role is set in ${code(`roles`)} in ${code(CONFIG_FILE)}.`,
        '',
      ].join('\n')
    : '';

  ctx.loopSection = committed
    ? [
        '#### Plan, brief, implement, hand over',
        '',
        `The loop in [${h}/README.md](${h}/README.md), as commands:`,
        '',
        `- ${code('/plan <spec>')}: the orchestrator turns a spec's implementation plan into ${code(`${h}/plan.md`)}.`,
        `- ${code('/brief <step>')}: the orchestrator writes ${code(`${h}/<step>/brief.md`)} and points STATUS.md at it.`,
        `- ${code('/implement <step>')}: the implementer builds the step from its brief and writes ${code('report.md')}.`,
        `- ${code('/orchestrate [step]')}: the orchestrator moves the current step (or the one named) on to its next stage.`,
        `- ${code('/handover')}: the orchestrator rewrites ${code(`${h}/HANDOVER.md`)} for the next session.`,
        '',
      ].join('\n')
    : '';

  ctx.handoverScopeNote = committed
    ? 'This folder is part of the repository: everyone working here uses the same loop.'
    : `This is a personal way of working on this repository, not the team's. The folder isn't committed (baton lists it in ${code('.git/info/exclude')}), and nothing in it goes into AGENTS.md. The repository's own rules ([AGENTS.md](${depth(h)}AGENTS.md), [REVIEW.md](${depth(h)}REVIEW.md)) still apply to every step.`;

  ctx.reviewStepNote = reviewerSeparate
    ? ` On a step that touches ${risk}, it first has the reviewer (${roles.reviewer.label}) review the branch with the command in [DRIVE.md](DRIVE.md), and folds those findings in.`
    : ` On a step that touches ${risk}, it has the reviewer agent review the branch too.`;

  ctx.modeLine = {
    relay: 'RELAY: the human runs the implementer and tells the orchestrator when the report is in.',
    drive: 'DRIVE: the orchestrator runs the implementer itself, in the background.',
    subagent: `SUBAGENT: the implementer is an agent inside ${roles.orchestrator.toolLabel}, and the orchestrator hands it the brief.`,
  }[c.roles.implementer.mode];

  ctx.startOrchestrator = committed
    ? `${code('/orchestrate')} in ${roles.orchestrator.toolLabel}, or say: "Read ${h}/README.md and ${h}/STATUS.md, and carry on as the orchestrator."`
    : `In ${roles.orchestrator.toolLabel}, say: "Read ${h}/README.md and ${h}/STATUS.md, and carry on as the orchestrator."`;

  ctx.roleDefs = loadDefs(root, 'roles', ctx);
  ctx.roleBodies = Object.fromEntries(ctx.roleDefs.map((r) => [r.name, r.body.trim()]));
  ctx.commandDefs = loadDefs(root, 'commands', ctx).filter((d) => {
    if (d.name === 'e2e' && !cmd.e2e) return false;
    if (d.loop && !committed) return false;
    return true;
  });
  return ctx;
}

/** Built-in roles or commands, then the project's own from .baton/<kind>/ (same name replaces). */
function loadDefs(root, kind, ctx) {
  const defs = new Map();
  const dirs = [
    { dir: join(TEMPLATE_ROOT, kind), from: 'template' },
    { dir: join(root, '.baton', kind), from: 'project' },
  ];
  for (const { dir, from } of dirs) {
    let names = [];
    try {
      names = readdirSync(dir).filter((n) => n.endsWith('.md'));
    } catch {}
    for (const n of names.sort()) {
      const { data, body } = parseFrontmatter(readText(join(dir, n)));
      const name = n.replace(/\.md$/, '');
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new UserError(`${kind}/${n}: name it in lowercase-kebab-case`);
      if (!data.description) throw new UserError(`${from === 'project' ? '.baton/' : ''}${kind}/${n}: frontmatter needs a description`);
      defs.set(name, {
        name,
        from,
        description: render(String(data.description), ctx, `${kind}/${n}`),
        argumentHint: data['argument-hint'] ?? '',
        readOnly: data.readOnly === true,
        loop: data.loop === true,
        role: ROLE_NAMES.includes(data.role) ? data.role : null,
        body: kind === 'commands' ? body : render(body, ctx, `${kind}/${n}`),
        raw: body,
      });
    }
  }
  // Commands may quote a role's whole text ({{roleBodies.<name>}}), so render them after the roles.
  if (kind === 'commands') for (const d of defs.values()) d.body = render(d.raw, ctx, `commands/${d.name}.md`);
  return [...defs.values()];
}

/** `baton db read|write|log` as this project runs them, or null when db.urlVar is empty. */
export function dbCommands(c, batonCmd) {
  if (!c.db.urlVar) return null;
  return { read: `${batonCmd} db read`, write: `${batonCmd} db write`, log: `${batonCmd} db log` };
}

/**
 * The permissions with baton's database rules added: reads and the log run without asking,
 * a write asks every time and is never run unattended, and nobody edits the audit log.
 */
export function withDbRules(permissions, db) {
  const p = structuredClone(permissions);
  if (!db) return p;
  const add = (list, ...rules) => list.push(...rules.filter((r) => !list.includes(r)));
  const reads = [`shell:${db.read} *`, `shell:${db.log}*`];
  const write = `shell:${db.write} *`;
  const log = `edit:${AUDIT_LOG}`;
  add(p.interactive.allow, ...reads);
  add(p.interactive.ask, write);
  add(p.interactive.deny, log);
  add(p.unattended.allow, ...reads);
  add(p.unattended.deny, write, log);
  return p;
}

/** Unattended runs never run a command only the human does, such as the dev server. */
function withHumanCommands(p, commands) {
  for (const k of HUMAN_COMMANDS) {
    const rule = commands[k] && `shell:${commands[k]}*`;
    if (rule && !p.unattended.deny.includes(rule)) p.unattended.deny.push(rule);
  }
  return p;
}

/** Unattended runs never run the host's CLI: deploying is the human's. */
function withHostRules(p, host) {
  for (const rule of host?.deny ?? []) if (!p.unattended.deny.includes(rule)) p.unattended.deny.push(rule);
  return p;
}

/**
 * Nobody pushes to the main branch: it changes only through a pull request from the base branch.
 * Denied in both modes, so not even a yes in a watched session pushes there.
 */
function withMainBranchRules(p, git) {
  const main = git.mainBranch;
  if (!main) return p;
  const rules = [`shell:git push origin ${main}*`, `shell:git push -u origin ${main}*`, `shell:git push origin HEAD:${main}*`];
  for (const list of [p.interactive.deny, p.unattended.deny]) for (const r of rules) if (!list.includes(r)) list.push(r);
  return p;
}

function ordinal(n) {
  const words = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  if (n < words.length) return words[n];
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
