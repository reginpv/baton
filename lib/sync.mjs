import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS } from '../adapters/index.mjs';
import { implementerPrompt, reviewerPrompt } from '../adapters/shared.mjs';
import { DEPLOY_HOSTS, EFFORT, HOSTING_DOC, ROLE_NAMES, TOOL_LABEL, buildContext, loadConfig } from './config.mjs';
import { AUDIT_LOG, envValue, loadPg } from './db.mjs';
import { parseRule, split } from './permissions.mjs';
import { Plan } from './plan.mjs';
import { blockText, render } from './render.mjs';
import { bullets, hasTemplate, listJoin, readTemplate, readText, tidy } from './util.mjs';

export function sync(root, { dryRun = false, adopt = false } = {}) {
  const config = loadConfig(root);
  const ctx = buildContext(config, root);
  const imp = config.roles.implementer;
  ctx.headlessTools = [...new Set([imp.mode !== 'subagent' ? imp.tool : null, ctx.reviewerSeparate ? config.roles.reviewer.tool : null].filter(Boolean))];
  ctx.drive = driveSections(ctx);

  const plan = new Plan(root, { dryRun, adopt });
  for (const r of ROLE_NAMES) {
    const role = config.roles[r];
    if (!role.effort) continue;
    if (!EFFORT[role.tool]) plan.warn('baton.json', `roles.${r}.effort: ${TOOL_LABEL[role.tool]} has no setting for it, so it's left out`);
    else if (r === 'implementer' && imp.mode === 'subagent') plan.warn('baton.json', `roles.${r}.effort: a subagent runs inside the orchestrator's session, so it's left out`);
  }
  const { mainBranch, baseBranch } = config.git;
  if (!mainBranch) plan.warn('baton.json', 'git.mainBranch is empty: name the production branch, which changes only through a pull request from git.baseBranch');
  else if (baseBranch === mainBranch) plan.warn('baton.json', `git.baseBranch is the main branch, ${mainBranch}: set it to "dev". Work branches off dev, and ${mainBranch} changes only through a pull request from dev`);
  emitCore(plan, ctx);
  for (const tool of config.harnesses) ADAPTERS[tool].emit(plan, ctx);
  emitIgnores(plan, ctx, root);
  emitDeploy(plan, ctx, root);
  checkSecrets(plan, ctx, root);
  return plan.apply();
}

/** Tools whose rules can't stop a file being read. */
const NO_READ_RULES = ['codex', 'copilot'];

/** Warn about every way a secret could reach an agent that baton can see from here. */
function checkSecrets(plan, ctx, root) {
  const p = ctx.permissions;
  const isEnv = (rule) => {
    const { kind, pattern } = parseRule(rule);
    return kind === 'read' && pattern.includes('.env');
  };
  if (p.interactive.ask.some(isEnv) || p.interactive.allow.some(isEnv)) {
    plan.warn('baton.json', 'permissions.interactive lets an agent read .env files after a yes, and one yes puts every secret in the chat: move "read:**/.env*" to permissions.interactive.deny');
  } else if (!p.interactive.deny.some(isEnv)) {
    plan.warn('baton.json', 'nothing stops an agent reading .env files in a session you watch: add "read:**/.env*" to permissions.interactive.deny');
  }
  if (!p.unattended.deny.some(isEnv)) plan.warn('baton.json', 'unattended runs may read .env files: add "read:**/.env*" to permissions.unattended.deny');

  const blind = ctx.harnesses.filter((t) => NO_READ_RULES.includes(t));
  if (blind.length && [...p.interactive.deny, ...p.unattended.deny].some(isEnv)) {
    plan.warn('baton.json', `${listJoin(blind.map((t) => TOOL_LABEL[t]))} can't block reading a file, so "read:" rules such as .env* aren't enforced there: only the Secrets rule in AGENTS.md is`);
  }

  for (const msg of envFileProblems(root)) plan.warn('.gitignore', msg);

  if (ctx.dbCmd) {
    const { envFile, urlVar } = ctx.db;
    if (envFile && !envValue(readText(join(root, envFile)), urlVar)) {
      plan.warn('baton.json', `db: ${envFile} doesn't set ${urlVar}, so \`${ctx.dbCmd.read}\` can't connect. Point db.envFile at the file that does`);
    }
    let pkg = {};
    try {
      pkg = JSON.parse(readText(join(root, 'package.json')) ?? '{}');
    } catch {}
    if (!pkg.dependencies?.pg && !pkg.devDependencies?.pg && !loadPg(root)) plan.warn('baton.json', `db: \`${ctx.dbCmd.read}\` needs the \`pg\` package: npm i -D pg (or set db.urlVar to "" to leave the database out)`);
  }
}

/**
 * The host's deploy files and hosting doc, seeded: written once when missing, then the
 * project's. Files the project already had are checked for what a deploy relies on.
 */
function emitDeploy(plan, ctx, root) {
  const host = DEPLOY_HOSTS[ctx.deploy.host];
  if (!host) return;
  const dir = `core/deploy/${ctx.deploy.host}`;
  const had = (rel) => plan.file(rel).original;
  const seeded = Object.keys(host.files).filter((f) => had(f) == null);
  for (const [target, source] of Object.entries(host.files)) plan.seed(target, readTemplate(`${dir}/${source}`));
  plan.seed(ctx.hostingDoc, tidy(render(readTemplate(`${dir}/${HOSTING_DOC}`), ctx, `${dir}/${HOSTING_DOC}`)));

  if (ctx.deploy.host === 'vercel') {
    const text = had('vercel.json');
    let json = null;
    try {
      json = text == null ? null : JSON.parse(text);
    } catch {
      plan.warn('vercel.json', "is not valid JSON, so Vercel can't read it");
    }
    if (json && !/prisma migrate deploy/.test(json.buildCommand ?? '')) {
      plan.info('vercel.json', `its buildCommand doesn't run \`prisma migrate deploy\`, so a deploy doesn't apply migrations. Add it as "Deploys" in ${ctx.hostingDoc} shows, or say under "Project rules" in the backend rules how migrations reach production`);
    }
  }
  if (ctx.deploy.host === 'coolify') {
    const docker = had('Dockerfile');
    if (docker != null && !/migrate/.test(docker)) {
      plan.info('Dockerfile', `doesn't run migrations, so a deploy doesn't apply them. Start the container with \`node scripts/migrate-on-start.mjs && exec next start\` (see "Deploys" in ${ctx.hostingDoc}), or say under "Project rules" in the backend rules how migrations reach production`);
    }
    const ignore = had('.dockerignore');
    if (ignore != null && !ignore.split('\n').some((l) => /^\/?\.env/.test(l.trim()))) {
      plan.warn('.dockerignore', "doesn't list .env*, so `COPY . .` puts your env files, and their secrets, in the image: add a line `.env*`");
    }
    let pkg = {};
    try {
      pkg = JSON.parse(readText(join(root, 'package.json')) ?? '{}');
    } catch {}
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    // With `baton db` on, checkSecrets already asks for pg.
    if (!deps.pg && !ctx.dbCmd) plan.warn('package.json', 'scripts/migrate-on-start.mjs needs the `pg` package: npm i pg');
    const lock = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'].find((f) => existsSync(join(root, f)));
    if (seeded.includes('Dockerfile') && lock) {
      plan.info('Dockerfile', `installs with \`npm ci\`, but this project has ${lock}: change its install command to match`);
    }
  }
}

/** .env files in the root that git tracks, or would pick up on the next `git add`. */
function envFileProblems(root) {
  let names;
  try {
    names = readdirSync(root).filter((n) => /^\.env(\..+)?$/.test(n) && !/\.(example|sample|template|defaults)$/.test(n));
  } catch {
    return [];
  }
  if (!names.length) return [];
  const git = (...args) => spawnSync('git', ['-C', root, ...args, '--', ...names], { encoding: 'utf8' });
  const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) return [];
  const lines = (r) => (r.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  const tracked = new Set(lines(git('ls-files')));
  const ignored = new Set(lines(git('check-ignore')));
  const out = [];
  for (const n of names) {
    if (tracked.has(n)) out.push(`${n} is committed: anyone with the repository has its secrets. Remove it from git (git rm --cached ${n}), add it to .gitignore and rotate what was in it`);
    else if (!ignored.has(n)) out.push(`${n} is not ignored, so a \`git add .\` commits it: add it to .gitignore`);
  }
  return out;
}

function emitCore(plan, ctx) {
  const T = (p) => tidy(render(readTemplate(`core/${p}`), ctx, `core/${p}`));
  const h = ctx.handover.dir;
  plan.seed('AGENTS.md', T('AGENTS.md'));
  plan.block('AGENTS.md', 'working-with-agents', T('agents-block.md'), { conflictHeading: '## Working with agents' });
  // The command list follows the config; an AGENTS.md written without its markers keeps its own.
  plan.block('AGENTS.md', 'commands', ctx.commandsList, { onlyIfPresent: true });
  plan.seed('REVIEW.md', T('REVIEW.md'));
  plan.seed(`${ctx.docs.dir}/README.md`, T('docs/README.md'));
  for (const doc of ctx.ruleDocs) {
    const id = `stack-${doc.slug}`;
    const docCtx = {
      ...ctx,
      ruleDoc: doc,
      docsToRoot: '../'.repeat(doc.path.split('/').length - 1),
      stackBlock: doc.stack ? blockText(id, '') : '',
    };
    const seed = hasTemplate(`core/docs/rules-${doc.slug}.md`) ? `core/docs/rules-${doc.slug}.md` : 'core/docs/rules.md';
    plan.seed(doc.path, tidy(render(readTemplate(seed), docCtx, seed)));
    if (doc.stack) {
      const body = tidy(render(readTemplate(`core/stack/${doc.slug}.md`), docCtx, `core/stack/${doc.slug}.md`));
      // The block's comment sends project rules to "Project rules": an adopted doc may lack it.
      const adoptSection = '## Project rules\n\n_This project\'s own rules. Where the project deliberately differs from a stack rule, say which one it replaces: these win where the two differ._';
      plan.block(doc.path, id, body, { insertAfterTitle: true, adoptSection });
    }
  }
  plan.generated(`${h}/README.md`, T('handover/README.md'));
  plan.generated(`${h}/DRIVE.md`, T('handover/DRIVE.md'));
  for (const f of ['STATUS.md', 'HANDOVER.md', 'plan.md']) plan.seed(`${h}/${f}`, T(`handover/${f}`));
  for (const f of ['brief.md', 'fix.md', 'report.md', 'review.md']) plan.generated(`${h}/_templates/${f}`, T(`handover/_templates/${f}`));
}

function emitIgnores(plan, ctx, root) {
  if (ctx.handover.committed) {
    plan.block('.gitignore', 'baton', ['.baton/backup/', ...(ctx.dbCmd ? [AUDIT_LOG] : [])].join('\n'), { style: 'hash', create: '' });
    return;
  }
  const git = join(root, '.git');
  if (!existsSync(git) || !statSync(git).isDirectory()) {
    plan.warn('.git/info/exclude', `not a git repository root (or a worktree): keep ${ctx.handover.dir}/ and .baton/ out of commits yourself`);
    return;
  }
  plan.block('.git/info/exclude', 'baton', `/${ctx.handover.dir}/\n/.baton/`, { style: 'hash', create: '' });
}

function driveSections(ctx) {
  const imp = ctx.roles.implementer;
  const sections = { implementer: '', reviewer: '' };

  if (imp.mode === 'subagent') {
    sections.implementer = [
      `## Implementer: ${imp.label}, SUBAGENT`,
      '',
      `The implementer is the \`implementer\` agent inside ${imp.toolLabel}, the orchestrator's own tool. Hand it one step at a time:`,
      '',
      '```text',
      `Use the implementer agent: ${implementerPrompt(ctx).replace('<brief>', 'brief.md')}`,
      '```',
      '',
      'For a fix round, name `fix-<n>.md` in place of `brief.md`. It runs with your session\'s permissions, so what `permissions.interactive` asks about still needs a yes.',
    ].join('\n');
  } else {
    const a = ADAPTERS[imp.tool];
    const prompt = implementerPrompt(ctx);
    const run = a.headless(ctx, { role: 'implementer', model: imp.model, effort: imp.effort, prompt });
    sections.implementer = [
      `## Implementer: ${imp.label}`,
      '',
      `The mode in the config is **${imp.modeName}**. The orchestrator can switch between RELAY and DRIVE when the human asks; note the change in STATUS.md.`,
      '',
      '### RELAY: the prompt to paste',
      '',
      `Paste this into ${imp.toolLabel}, with \`<step>\` filled in, then tell the orchestrator the report is in:`,
      '',
      '```text',
      prompt.replace('<brief>', 'brief.md'),
      '```',
      '',
      'For a fix round, name `fix-<n>.md` in place of `brief.md`, in the same chat so the implementer keeps its context.',
      '',
      '### DRIVE: the command',
      '',
      run.verified ? `> ${run.verified}` : `> **Not tested yet.** These flags follow ${imp.toolLabel}'s documentation. Before the first unattended run, try one throwaway run and the deny test below.`,
      '',
      'Run it from the repository root in the background, with `<step>`, `<round>` (0, then the fix number) and `<brief>` (`brief.md` or `fix-<n>.md`) filled in. Read `report.md` when it finishes, not the log.',
      '',
      'First run of a step:',
      '',
      '```bash',
      run.first,
      '```',
      '',
      ...(run.resume
        ? ['A fix round, in the same session so the implementer keeps its context:', '', '```bash', run.resume, '```', '', `**The session id:** ${run.session}. Put it in STATUS.md.`, '']
        : []),
      ...run.notes.map((n) => `- ${n}`),
      '',
      '### What it may not do',
      '',
      denyText(ctx, run.denyFile),
      '',
      '### If a run hangs',
      '',
      `Stop the command, then end the \`${run.process}\` process too: a stopped shell can leave it running, and it can wake later and write to the same tree as the next run. On Windows: \`Get-CimInstance Win32_Process -Filter "Name='${run.process}.exe'"\`, then \`taskkill /PID <pid> /T /F\`. Elsewhere: \`pgrep -fl ${run.process}\`, then \`kill <pid>\`. Leave the human's own windows alone. Then start the same command again.`,
      '',
      `**Models:** ${run.models}`,
    ].join('\n');
  }

  if (ctx.reviewerSeparate) {
    const rev = ctx.roles.reviewer;
    const run = ADAPTERS[rev.tool].headless(ctx, { role: 'reviewer', model: rev.model, effort: rev.effort, prompt: reviewerPrompt(ctx) });
    sections.reviewer = [
      `## Reviewer: ${rev.label}`,
      '',
      `The reviewer runs on a different tool from the orchestrator, so the orchestrator runs it headless and reads what it prints:`,
      '',
      '```bash',
      run.first,
      '```',
      '',
      run.verified ? `> ${run.verified}` : `> **Not tested yet.** These flags follow ${rev.toolLabel}'s documentation; try one run before relying on it.`,
      '',
      `Fill in \`<branch>\`, \`<base>\`, \`<step>\` and \`<round>\`. The orchestrator weighs each finding, keeps the ones that hold, and writes them into \`review.md\` in its own words.`,
    ].join('\n');
  }
  return sections;
}

function denyText(ctx, file) {
  const deny = ctx.permissions.unattended.deny;
  if (!deny.length) return '**Nothing is denied.** Add what only the human does to `permissions.unattended.deny` in `baton.json` before any unattended run.';
  const { shell, read, edit } = split(deny);
  const list = [
    ...shell.map((s) => `\`${s}\``),
    ...read.map((g) => `reading \`${g}\``),
    ...edit.map((g) => `editing \`${g}\``),
  ];
  return [
    `From \`permissions.unattended.deny\` in \`baton.json\`${ctx.dbCmd ? ", plus baton's database rules" : ''}${file ? `, written to \`${file}\`` : ''}:`,
    '',
    bullets(list),
    '',
    `A rule counts only once tested. After changing the list, run \`${ctx.batonCmd} sync\`, add a deny for a harmless \`echo baton-deny-test\`, start a throwaway run that is asked to run that echo, check it is refused, then remove the rule.`,
  ].join('\n');
}

export { TOOL_LABEL };
