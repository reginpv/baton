import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { docsCheck } from '../lib/docs-check.mjs';
import { init } from '../lib/init.mjs';
import { setupSession } from '../lib/setup.mjs';
import { sync } from '../lib/sync.mjs';
import { batonCommand } from '../lib/util.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'baton.mjs');
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function project(files = {}, { git = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'baton-'));
  dirs.push(d);
  if (git) mkdirSync(join(d, '.git', 'info'), { recursive: true });
  for (const [p, c] of Object.entries(files)) write(d, p, c);
  return d;
}
const write = (d, p, c) => {
  mkdirSync(dirname(join(d, p)), { recursive: true });
  writeFileSync(join(d, p), typeof c === 'string' ? c : `${JSON.stringify(c, null, 2)}\n`);
};
const read = (d, p) => readFileSync(join(d, p), 'utf8');
const config = (d) => JSON.parse(read(d, 'baton.json'));
const setConfig = (d, f) => {
  const c = config(d);
  f(c);
  write(d, 'baton.json', c);
};
const changed = (r) => r.changes.map((c) => `${c.action} ${c.rel}`);

const PKG = { name: 'shop', scripts: { verify: 'x', test: 'jest' }, dependencies: { next: '16', prisma: '6' } };

describe('init', () => {
  test('picks the preset from the dependencies and the commands from the scripts', () => {
    const d = project({ 'package.json': PKG });
    const { preset } = init(d);
    assert.equal(preset, 'nextjs-prisma');
    const c = config(d);
    assert.equal(c.project.name, 'shop');
    assert.equal(c.commands.verify, 'npm run verify');
    assert.equal(c.commands.docsCheck, 'baton docs-check');
    assert.match(c.$schema, /schema\/baton\.schema\.json$/);
  });

  test('a project with an ignored handover folder keeps the loop personal', () => {
    const d = project({ 'package.json': PKG, 'handover/STATUS.md': '# s\n', '.git/info/exclude': '/handover/\n' });
    init(d);
    assert.equal(config(d).handover.committed, false);
  });

  test('refuses to overwrite a config without --force', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    assert.throws(() => init(d), /already exists/);
  });

  test('a copy of baton inside the project is run by its path, any other by the baton on PATH', () => {
    const template = join(dirname(CLI), '..');
    assert.equal(batonCommand(dirname(template)), `node ${basename(template)}/bin/baton.mjs`);
    assert.equal(batonCommand(project()), 'baton');
    assert.equal(batonCommand(template), 'baton');
  });

  test('the CLI run from a submodule writes a docsCheck that teammates can run', () => {
    const d = project({
      'package.json': { name: 'app', scripts: { verify: 'x' }, devDependencies: { tailwindcss: '4' } },
      'jest.config.js': 'module.exports = {}\n',
      'eslint.config.mjs': 'export default []\n',
      'src/app/globals.css': "@import 'tailwindcss';\n",
    });
    cpSync(join(dirname(CLI), '..'), join(d, '.tools', 'baton'), {
      recursive: true,
      filter: (src) => !/[\\/](\.git|node_modules)$/.test(src),
    });
    const out = execFileSync(process.execPath, [join(d, '.tools', 'baton', 'bin', 'baton.mjs'), 'init', d], { encoding: 'utf8' });
    const c = config(d);
    assert.equal(c.commands.baton, 'node .tools/baton/bin/baton.mjs');
    assert.equal(c.commands.docsCheck, 'node .tools/baton/bin/baton.mjs docs-check');
    assert.equal(c.$schema, '.tools/baton/schema/baton.schema.json');
    // People get package.json scripts; the output points at them, not the CLI's path.
    const scripts = JSON.parse(read(d, 'package.json')).scripts;
    assert.equal(scripts.verify, 'x');
    assert.equal(scripts.baton, 'node .tools/baton/bin/baton.mjs');
    assert.equal(scripts['baton:sync'], 'node .tools/baton/bin/baton.mjs sync');
    assert.equal(scripts['baton:db'], 'node .tools/baton/bin/baton.mjs db');
    assert.match(out, /npm run baton:sync -- --dry-run/);
    assert.match(out, /npm run baton:setup +syncs, then/);
    assert.match(out, /jest\.config\.js: add '<rootDir>\/\.tools\/' to testPathIgnorePatterns/);
    assert.match(out, /eslint\.config\.mjs: add '\.tools\/\*\*' to its ignores/);
    assert.match(out, /src\/app\/globals\.css: add `@source not "\.\.\/\.\.\/\.tools";`/);

    // The project reached through a link (macOS /var -> /private/var, a symlinked checkout).
    const link = `${d}-link`;
    symlinkSync(d, link, 'junction');
    dirs.push(link);
    execFileSync(process.execPath, [join(d, '.tools', 'baton', 'bin', 'baton.mjs'), 'init', link, '--force'], { encoding: 'utf8' });
    assert.equal(config(d).commands.baton, 'node .tools/baton/bin/baton.mjs');
    assert.equal(config(d).$schema, '.tools/baton/schema/baton.schema.json');
  });

  test("init leaves a project's own script of the same name alone, and adds no scripts for a global baton", () => {
    const d = project({ 'package.json': { name: 'app', scripts: { verify: 'x', 'baton:sync': 'my-sync' } }, 'pnpm-lock.yaml': '' });
    cpSync(join(dirname(CLI), '..'), join(d, '.tools', 'baton'), {
      recursive: true,
      filter: (src) => !/[\\/](\.git|node_modules)$/.test(src),
    });
    const out = execFileSync(process.execPath, [join(d, '.tools', 'baton', 'bin', 'baton.mjs'), 'init', d], { encoding: 'utf8' });
    const scripts = JSON.parse(read(d, 'package.json')).scripts;
    assert.equal(scripts['baton:sync'], 'my-sync');
    assert.equal(scripts['baton:setup'], 'node .tools/baton/bin/baton.mjs setup');
    assert.match(out, /already has a "baton:sync" script: left alone/);
    assert.match(out, /pnpm run baton:setup/);

    const g = project({ 'package.json': PKG });
    const r = init(g);
    assert.deepEqual(r.scripts, []);
    assert.deepEqual(JSON.parse(read(g, 'package.json')), PKG);
  });

  test('the generated instructions run baton the way commands.baton says', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    assert.equal(config(d).commands.baton, 'baton');
    setConfig(d, (c) => {
      c.commands.baton = 'node .tools/baton/bin/baton.mjs';
      c.roles.implementer.mode = 'drive';
    });
    sync(d);
    for (const f of ['AGENTS.md', 'handover/README.md', 'handover/DRIVE.md']) {
      assert.match(read(d, f), /`node \.tools\/baton\/bin\/baton\.mjs sync`/, f);
      assert.doesNotMatch(read(d, f), /`baton sync`/, f);
    }
  });
});

describe('sync', () => {
  test('a new project gets every file, and a second sync changes nothing', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    const first = sync(d);
    for (const p of [
      'AGENTS.md',
      'CLAUDE.md',
      'REVIEW.md',
      'docs/README.md',
      'handover/README.md',
      'handover/DRIVE.md',
      'handover/opencode.drive.json',
      '.claude/agents/reviewer.md',
      '.claude/commands/orchestrate.md',
      '.opencode/commands/spec.md',
      '.codex/rules/baton.rules',
      '.cursor/commands/review.md',
      '.gemini/commands/verify.toml',
      '.github/prompts/brief.prompt.md',
    ]) {
      assert.ok(existsSync(join(d, p)), `${p} is written`);
    }
    assert.ok(first.changes.length > 50);
    assert.deepEqual(changed(sync(d)), []);
    assert.match(read(d, 'AGENTS.md'), /<!-- baton:begin working-with-agents -->\n## Working with agents/);
    assert.doesNotMatch(read(d, 'AGENTS.md'), /\{\{|\n\n\n/);
  });

  test('the dry run writes nothing', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    const r = sync(d, { dryRun: true });
    assert.ok(r.changes.length > 0);
    assert.equal(existsSync(join(d, 'AGENTS.md')), false);
  });

  test("a file baton didn't write is left alone, and --adopt takes it over with a backup", () => {
    const d = project({ 'package.json': PKG, '.claude/commands/spec.md': 'mine\n' });
    init(d);
    const r = sync(d);
    assert.equal(read(d, '.claude/commands/spec.md'), 'mine\n');
    assert.ok(r.notes.some((n) => n.path === '.claude/commands/spec.md' && n.level === 'warn'));
    sync(d, { adopt: true });
    assert.match(read(d, '.claude/commands/spec.md'), /Spec\*\* procedure/);
    const backups = readdirSync(join(d, '.baton', 'backup'));
    assert.equal(read(d, join('.baton', 'backup', backups[0], '.claude/commands/spec.md')), 'mine\n');
  });

  test('a hand edit to a generated file is overwritten, keeping a backup', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    write(d, '.claude/commands/spec.md', 'edited\n');
    const r = sync(d);
    assert.ok(r.notes.some((n) => /edited by hand/.test(n.msg)));
    assert.match(read(d, '.claude/commands/spec.md'), /Spec\*\* procedure/);
  });

  test('dropping a harness deletes its files and takes back its JSON entries, keeping the project\'s own', () => {
    const d = project({ 'package.json': PKG, '.claude/settings.json': { permissions: { allow: ['Bash(make:*)'] }, model: 'opus' } });
    init(d);
    sync(d);
    assert.ok(JSON.parse(read(d, '.claude/settings.json')).permissions.allow.includes('Bash(npm run verify:*)'));
    setConfig(d, (c) => {
      c.harnesses = ['opencode'];
      c.roles.orchestrator.tool = 'opencode';
      c.roles.reviewer.tool = 'opencode';
      c.roles.setup = { tool: 'opencode' };
    });
    const r = sync(d);
    assert.ok(changed(r).includes('delete .claude/commands/spec.md'));
    assert.equal(existsSync(join(d, '.cursor')), false);
    const s = JSON.parse(read(d, '.claude/settings.json'));
    assert.deepEqual(s.permissions.allow, ['Bash(make:*)']);
    assert.equal(s.model, 'opus');
    assert.ok(existsSync(join(d, '.opencode/agents/orchestrator.md')), 'OpenCode gets the orchestrator as a primary agent');
  });

  test('check reports drift after a config change', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    setConfig(d, (c) => {
      c.commands.verify = 'make check';
    });
    assert.ok(sync(d, { dryRun: true }).changes.some((c) => c.rel === 'handover/README.md'));
    let code = 0;
    try {
      execFileSync(process.execPath, [CLI, 'check', d], { stdio: 'pipe' });
    } catch (e) {
      code = e.status;
    }
    assert.equal(code, 1);
  });

  test('personal mode keeps the loop out of the team files and out of git', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.handover.committed = false;
    });
    sync(d);
    assert.equal(existsSync(join(d, '.claude/commands/orchestrate.md')), false);
    assert.ok(existsSync(join(d, '.claude/commands/review.md')));
    assert.doesNotMatch(read(d, 'AGENTS.md'), /### Roles/);
    assert.match(read(d, '.git/info/exclude'), /\/handover\/\n\/\.baton\//);
  });

  test('adopting a section keeps the line endings and the next block marker', () => {
    const agents = '# A\r\n\r\n## Working with agents\r\n\r\nold\r\n\r\n<!-- BEGIN:other -->\r\n\r\n## Next\r\n\r\nkeep\r\n';
    const d = project({ 'package.json': PKG, 'AGENTS.md': agents });
    init(d);
    sync(d, { adopt: true });
    const t = read(d, 'AGENTS.md');
    assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t), 'CRLF kept');
    assert.match(t, /<!-- baton:end working-with-agents -->\r\n\r\n<!-- BEGIN:other -->\r\n\r\n## Next\r\n\r\nkeep/);
    assert.doesNotMatch(t, /\nold\r/);
  });

  test('a reviewer on another tool gets a headless command in DRIVE.md', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.roles.reviewer = { tool: 'codex', model: 'gpt-5.5' };
    });
    sync(d);
    const drive = read(d, 'handover/DRIVE.md');
    assert.match(drive, /## Reviewer: Codex CLI/);
    assert.match(drive, /codex exec -m gpt-5\.5 -s read-only/);
    assert.match(read(d, '.codex/config.toml'), /\[profiles\.reviewer\]\nmodel = "gpt-5\.5"/);
  });

  test('subagent mode makes the implementer an agent in the orchestrator\'s tool', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.roles.implementer = { tool: 'claude', model: 'claude-sonnet-5-5', mode: 'subagent' };
    });
    sync(d);
    assert.match(read(d, '.claude/agents/implementer.md'), /model: claude-sonnet-5-5/);
    assert.match(read(d, 'handover/DRIVE.md'), /SUBAGENT/);
    assert.equal(existsSync(join(d, 'handover/opencode.drive.json')), false);
  });

  test("the project's own commands and roles go to every tool", () => {
    const d = project({
      'package.json': PKG,
      '.baton/commands/ui-check.md': '---\ndescription: Look at a page in a browser\n---\n\nOpen $ARGS$ and run `{{commands.verify}}`.\n',
      '.baton/roles/test-planner.md': '---\ndescription: Plans end-to-end tests\nreadOnly: true\n---\n\nPlan tests.\n',
    });
    init(d);
    sync(d);
    assert.match(read(d, '.claude/commands/ui-check.md'), /Open \$ARGUMENTS and run `npm run verify`/);
    assert.match(read(d, '.gemini/commands/ui-check.toml'), /Open \{\{args\}\}/);
    assert.match(read(d, '.github/prompts/ui-check.prompt.md'), /Open \$\{input:args\}/);
    assert.match(read(d, '.opencode/agents/test-planner.md'), /effect: deny/);
  });

  test('a bad config fails with every problem listed', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.commands.verify = '';
      c.roles.implementer.tool = 'nope';
      c.harnesses.push('vim');
    });
    assert.throws(() => sync(d), (e) => /commands\.verify/.test(e.message) && /nope/.test(e.message) && /vim/.test(e.message));
  });
});

describe('stack rules', () => {
  const STACK_PKG = { ...PKG, dependencies: { ...PKG.dependencies, tailwindcss: '4' } };

  test('the convention docs are seeded with the stack rules, and a project edit outside the block survives a sync', () => {
    const d = project({ 'package.json': STACK_PKG });
    init(d);
    sync(d);
    for (const area of ['frontend', 'backend']) {
      const doc = read(d, `docs/rules-${area}.md`);
      assert.match(doc, new RegExp(`<!-- baton:begin stack-${area} -->\\n<!-- Managed by baton: \`[^\`]+ sync\` rewrites everything between [^\\n]+ "Project rules" below [^\\n]+ -->\\n\\n## `));
      assert.match(doc, /\n## Project rules\n/);
    }
    assert.match(read(d, 'docs/rules-backend.md'), /Server actions are public endpoints/);
    assert.match(read(d, 'docs/rules-frontend.md'), /Styling with Tailwind/);
    assert.match(read(d, 'docs/rules-brand.md'), /## Brand tokens/);
    assert.doesNotMatch(read(d, 'docs/rules-brand.md'), /baton:begin/);
    assert.match(read(d, 'docs/README.md'), /\| \[rules-brand\.md\]\(rules-brand\.md\) \| Conventions \| Tokens/);

    const own = read(d, 'docs/rules-backend.md').replace('## Project rules\n', '## Project rules\n\n- Actions live in `src/lib/actions/`.\n');
    write(d, 'docs/rules-backend.md', own.replace('## Reads\n', '## Reads\n\n- edited inside the block\n'));
    assert.ok(sync(d, { dryRun: true }).notes.some((n) => n.path === 'docs/rules-backend.md' && /edited by hand/.test(n.msg)));
    const r = sync(d);
    const after = read(d, 'docs/rules-backend.md');
    assert.match(after, /Actions live in `src\/lib\/actions\/`/);
    assert.doesNotMatch(after, /edited inside the block/);
    // The edit isn't lost: sync says so and keeps the file as it was.
    const warning = r.notes.find((n) => n.path === 'docs/rules-backend.md' && n.level === 'warn');
    assert.match(warning.msg, /stack-backend block was edited by hand since the last sync: replaced .*under "Project rules"/);
    const stamp = readdirSync(join(d, '.baton', 'backup'))[0];
    assert.match(read(d, join('.baton', 'backup', stamp, 'docs/rules-backend.md')), /edited inside the block/);
    assert.equal(sync(d).changes.length, 0);
    assert.equal(sync(d).notes.filter((n) => /edited by hand/.test(n.msg)).length, 0);

    // A doc deleted and seeded again isn't an edit by hand.
    rmSync(join(d, 'docs/rules-frontend.md'));
    assert.equal(sync(d).notes.filter((n) => /edited by hand/.test(n.msg)).length, 0);
    assert.equal(docsCheck(d).errors.length, 0);
  });

  test("a rules doc baton didn't write is left alone, and --adopt puts the stack rules under its title", () => {
    const mine = '# Backend rules: ours\n\n## File location\n\n- Actions live in `src/lib/actions/`.\n';
    const d = project({ 'package.json': STACK_PKG, 'docs/rules-backend.md': mine });
    init(d);
    const r = sync(d);
    assert.equal(read(d, 'docs/rules-backend.md'), mine);
    assert.ok(r.notes.some((n) => n.path === 'docs/rules-backend.md' && n.level === 'warn'));
    sync(d, { adopt: true });
    const doc = read(d, 'docs/rules-backend.md');
    assert.match(doc, /^# Backend rules: ours\n\n<!-- baton:begin stack-backend -->\n/);
    // The block's comment sends project rules to "Project rules", so adopting adds that section.
    assert.match(doc, /<!-- baton:end stack-backend -->\n\n## Project rules\n\n_This project's own rules\.[^\n]*_\n\n## File location\n\n- Actions live/);
    const backups = readdirSync(join(d, '.baton', 'backup'));
    assert.equal(read(d, join('.baton', 'backup', backups[0], 'docs/rules-backend.md')), mine);
    assert.equal(sync(d).changes.length, 0);
  });

  test('--adopt keeps a rules doc\'s own "Project rules" section and adds no second one', () => {
    const mine = '# Frontend rules\n\n## Project rules\n\n- Buttons come from `src/ui/`.\n';
    const d = project({ 'package.json': STACK_PKG, 'docs/rules-frontend.md': mine });
    init(d);
    sync(d, { adopt: true });
    const doc = read(d, 'docs/rules-frontend.md');
    assert.equal(doc.match(/^## Project rules$/gm).length, 1);
    assert.match(doc, /<!-- baton:end stack-frontend -->\n\n## Project rules\n\n- Buttons come from `src\/ui\/`\.\n/);
  });

  test('/setup goes to every tool that has commands', () => {
    const d = project({ 'package.json': STACK_PKG });
    init(d);
    sync(d);
    assert.match(read(d, '.claude/commands/setup.md'), /\*\*Setup\*\* procedure/);
    for (const f of ['.opencode/commands/setup.md', '.cursor/commands/setup.md', '.gemini/commands/setup.toml', '.github/prompts/setup.prompt.md']) {
      assert.ok(existsSync(join(d, f)), f);
    }
    assert.match(read(d, 'AGENTS.md'), /#### Setup\n\n.*the setup role, Claude Code \(`claude-opus-5-5`, high effort\)/);
    assert.match(read(d, 'AGENTS.md'), /\n\| Setup \| Claude Code \(`claude-opus-5-5`, high effort\) \| Fills in/);
  });

  test('init names the parts of the stack the project lacks', () => {
    assert.deepEqual(init(project({ 'package.json': STACK_PKG })).notes.filter((n) => /written for/.test(n)), []);
    const { notes } = init(project({ 'package.json': { name: 'x', scripts: { verify: 'x' }, dependencies: { next: '16' } } }));
    assert.ok(notes.some((n) => /no Prisma or Tailwind/.test(n)), notes.join('\n'));
  });

  test('an ignored handover folder makes the loop personal even before the folder exists', () => {
    const d = project({ 'package.json': STACK_PKG, '.gitignore': '/handover/\n' });
    init(d);
    assert.equal(config(d).handover.committed, false);
  });
});

describe("baton's own text", () => {
  test('AGENTS.md and REVIEW.md tell agents to leave the managed text alone, and where their rules go', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    const agents = read(d, 'AGENTS.md');
    assert.match(agents, /### baton's text\n\n`baton sync` rewrites the text between `baton:begin` and `baton:end` markers/);
    assert.match(agents, /under "Project rules" in `docs\/rules-frontend\.md` or `docs\/rules-backend\.md`, naming the stack rule it replaces/);
    assert.match(read(d, 'REVIEW.md'), /no edit between `baton:begin` and `baton:end` markers/);
  });

  test('setup syncs first when the generated files are out of date; --print only says so', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    const out = execFileSync(process.execPath, [CLI, 'setup', d, '--print'], { encoding: 'utf8' });
    assert.match(out, /Generated files are out of date: setup would run `baton sync` first/);
    assert.equal(existsSync(join(d, 'AGENTS.md')), false);
    sync(d);
    assert.doesNotMatch(execFileSync(process.execPath, [CLI, 'setup', d, '--print'], { encoding: 'utf8' }), /out of date/);
  });
});

describe('the command list in AGENTS.md', () => {
  test('follows the config, and an AGENTS.md without its markers keeps its own', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    assert.match(read(d, 'AGENTS.md'), /<!-- baton:begin commands -->\n```bash\nnpm run dev:docker +# the local database and the dev server: the human runs it\nnpm run verify/);
    assert.match(read(d, 'AGENTS.md'), /npm run lint +# lint/);
    setConfig(d, (c) => (c.commands.lint = ''));
    sync(d);
    assert.doesNotMatch(read(d, 'AGENTS.md'), /npm run lint/);
    assert.equal(sync(d).changes.length, 0);

    const own = '# AGENTS.md\n\n## Commands\n\n- `make all`\n';
    const e = project({ 'package.json': PKG, 'AGENTS.md': own });
    init(e);
    sync(e);
    assert.ok(read(e, 'AGENTS.md').startsWith(own.trimEnd()));
    assert.doesNotMatch(read(e, 'AGENTS.md'), /baton:begin commands/);
  });
});

describe('roles: provider, model and effort', () => {
  test('the setup role pins its model in its own tool, and baton setup starts that tool with its model and effort', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    assert.match(read(d, '.claude/commands/setup.md'), /^---\n(.*\n)*model: claude-opus-5-5\n/);
    assert.doesNotMatch(read(d, '.claude/commands/spec.md'), /model:/);
    assert.equal(setupSession(d).line, 'claude --model claude-opus-5-5 --effort high /setup');

    setConfig(d, (c) => (c.roles.setup = { tool: 'opencode', model: 'opencode-go/kimi-k3', effort: 'max' }));
    sync(d);
    assert.match(read(d, '.opencode/commands/setup.md'), /model: "opencode-go\/kimi-k3#max"/);
    assert.doesNotMatch(read(d, '.claude/commands/setup.md'), /model:/);
    assert.equal(setupSession(d).line, 'opencode --model "opencode-go/kimi-k3#max" --prompt /setup');

    setConfig(d, (c) => (c.roles.setup = { tool: 'codex', model: 'gpt-5.5', effort: 'high' }));
    sync(d);
    assert.match(setupSession(d).line, /^codex -m gpt-5\.5 -c model_reasoning_effort=high "Follow the Setup procedure in AGENTS\.md/);
    assert.match(read(d, '.codex/config.toml'), /\[profiles\.setup\]\nmodel = "gpt-5\.5"\nmodel_reasoning_effort = "high"/);
  });

  test('left out, the setup role is the orchestrator; on another tool it gets that tool\'s default model', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => delete c.roles.setup);
    assert.equal(setupSession(d).line, 'claude --model claude-opus-5-5 /setup');
    setConfig(d, (c) => (c.roles.setup = { tool: 'gemini' }));
    assert.equal(setupSession(d).line, 'gemini -i /setup');
  });

  test('effort reaches the headless runs, and a tool with no effort setting gets a warning', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.roles.implementer.effort = 'high';
      c.roles.reviewer = { tool: 'codex', model: 'gpt-5.5', effort: 'medium' };
    });
    sync(d);
    const drive = read(d, 'handover/DRIVE.md');
    assert.match(drive, /-m opencode-go\/deepseek-v4\.1-flash#high/);
    assert.match(drive, /codex exec -m gpt-5\.5 -c model_reasoning_effort=medium/);

    setConfig(d, (c) => (c.roles.reviewer = { tool: 'cursor', effort: 'high' }));
    const r = sync(d);
    assert.ok(r.notes.some((n) => n.level === 'warn' && /roles\.reviewer\.effort: Cursor has no setting/.test(n.msg)));
    assert.doesNotMatch(read(d, 'handover/DRIVE.md'), /cursor-agent[^\n]*high/);
  });

  test('init keeps the host\'s deploy CLI out of unattended runs, and finds the main and base branches', () => {
    const d = project({ 'package.json': PKG, 'fly.toml': 'app = "x"\n', '.git/HEAD': 'ref: refs/heads/develop\n' });
    const { notes } = init(d);
    const deny = config(d).permissions.unattended.deny;
    assert.ok(deny.includes('shell:fly*') && deny.includes('shell:flyctl*'));
    assert.ok(!deny.includes('shell:vercel*'));
    assert.ok(notes.some((n) => /Fly\.io config found/.test(n)));
    assert.equal(config(d).git.baseBranch, 'develop');
    assert.equal(config(d).git.mainBranch, 'main');
    assert.ok(!notes.some((n) => /no develop branch/.test(n)));

    const e = project({ 'package.json': PKG, '.git/HEAD': 'ref: refs/heads/step-3\n', '.git/refs/remotes/origin/HEAD': 'ref: refs/remotes/origin/trunk\n' });
    const r = init(e);
    assert.equal(config(e).git.mainBranch, 'trunk');
    assert.equal(config(e).git.baseBranch, 'dev');
    assert.ok(r.notes.some((n) => /no dev branch yet: make it from trunk/.test(n)));

    const f = project({
      'package.json': PKG,
      '.git/HEAD': 'ref: refs/heads/main\n',
      '.git/refs/remotes/origin/HEAD': 'ref: refs/remotes/origin/main\n',
      '.git/packed-refs': '# pack-refs\nabc123 refs/remotes/origin/dev\n',
    });
    init(f);
    assert.equal(config(f).git.mainBranch, 'main');
    assert.equal(config(f).git.baseBranch, 'dev');
  });

  test('main changes only through a pull request from dev: the rule, the push denies, and a warning when they are the same', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    const agents = read(d, 'AGENTS.md');
    assert.match(agents, /`main` changes only through a pull request from `dev`\. Nobody commits or pushes to `main` directly/);
    assert.match(agents, /Branch off `dev`\. Never commit to it directly/);
    const settings = JSON.parse(read(d, '.claude/settings.json'));
    assert.ok(settings.permissions.deny.includes('Bash(git push origin main:*)'));
    assert.ok(settings.permissions.deny.includes('Bash(git push -u origin main:*)'));

    setConfig(d, (c) => (c.git.baseBranch = 'main'));
    const r = sync(d);
    assert.ok(r.notes.some((n) => n.level === 'warn' && /git\.baseBranch is the main branch, main/.test(n.msg)));
  });
});

describe('docs-check', () => {
  test('passes on the seeded docs', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    assert.deepEqual(docsCheck(d).errors, []);
  });

  test('catches broken links, uncovered rules, missing tests and tests that never name their rule', () => {
    const d = project({
      'README.md': 'See [the guide](docs/guide.md) and `[not a link](nope.md)`.\n',
      'src/a.test.ts': "test('PAY-1: pays', () => {})\n",
      'docs/feature-pay.md': [
        '# Pay',
        '',
        '## Rules',
        '',
        '- **PAY-1 Pays.** It pays.',
        '- **PAY-2 Refunds.** It refunds.',
        '- **PAY-3 Old.** Retired: replaced by PAY-1.',
        '- **PAY-4 Limits.** It limits.',
        '- **PAY-5 Logs.** It logs.',
        '',
        '## Tests',
        '',
        '- `src/a.test.ts`: PAY-1, PAY-4',
        '- src/missing.test.ts: PAY-5',
        '',
        '## Not covered by tests',
        '',
        '- PAY-9: no such rule.',
      ].join('\n'),
    });
    const { errors } = docsCheck(d);
    assert.ok(errors.some((e) => /README\.md:1: broken link to docs\/guide\.md/.test(e)));
    assert.ok(!errors.some((e) => /nope\.md/.test(e)), 'code is not scanned for links');
    assert.ok(errors.some((e) => /PAY-2 is in neither/.test(e)));
    assert.ok(!errors.some((e) => /PAY-3/.test(e)), 'a retired rule needs no test');
    assert.ok(errors.some((e) => /src\/a\.test\.ts is listed for PAY-4 but never names it/.test(e)));
    assert.ok(errors.some((e) => /src\/missing\.test\.ts does not exist/.test(e)));
    assert.ok(errors.some((e) => /PAY-9 is listed under Tests but there is no such rule/.test(e)));
  });
});

describe('secrets and the database', () => {
  const warned = (r, re) => r.notes.some((n) => n.level === 'warn' && re.test(n.msg));

  test('init points db.envFile at the file that sets the URL, and says when pg is missing', () => {
    const d = project({ 'package.json': PKG, '.env': 'OTHER=1\n', '.env.local': 'DATABASE_URL="postgresql://u:p@localhost/db"\n' });
    const { notes } = init(d);
    assert.deepEqual(config(d).db, { envFile: '.env.local', urlVar: 'DATABASE_URL' });
    assert.ok(notes.some((n) => /needs the `pg` package/.test(n)));

    const e = project({ 'package.json': { ...PKG, dependencies: { ...PKG.dependencies, pg: '8' } } });
    const r = init(e);
    assert.equal(config(e).db.envFile, '.env');
    assert.ok(r.notes.some((n) => /sets DATABASE_URL/.test(n)));
    assert.ok(!r.notes.some((n) => /`pg` package/.test(n)));
  });

  test('reads run without asking, a write asks every time and never runs unattended, and .env files are never read', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    sync(d);
    const claude = JSON.parse(read(d, '.claude/settings.json')).permissions;
    assert.ok(claude.allow.includes('Bash(baton db read:*)') && claude.allow.includes('Bash(baton db log:*)'));
    assert.ok(claude.ask.includes('Bash(baton db write:*)'));
    assert.ok(!claude.allow.some((r) => r.includes('db write')));
    assert.ok(claude.deny.includes('Read(./.env*)') && claude.deny.includes('Edit(./.baton/db-audit.log)'));
    assert.ok(!claude.ask.some((r) => r.includes('.env')));

    const drive = JSON.parse(read(d, 'handover/opencode.drive.json')).permissions;
    assert.ok(drive.some((r) => r.resource === 'baton db write *' && r.effect === 'deny'));
    assert.match(read(d, 'handover/DRIVE.md'), /`baton db write \*`/);
    assert.match(read(d, '.codex/rules/baton.rules'), /"db", "write"/);

    const agents = read(d, 'AGENTS.md');
    assert.match(agents, /### Secrets\n\n[^\n]*never read, print, search or copy a `\.env\*` file/);
    assert.match(agents, /### Database\n\nQuery the database with `baton db read '<SQL>'`[^\n]*`DATABASE_URL` from `\.env`/);
    assert.match(read(d, '.gitignore'), /^\.baton\/db-audit\.log$/m);
    assert.deepEqual(changed(sync(d)), []);
  });

  test('with no database configured, there are no db rules and agents are told to ask', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => (c.db.urlVar = ''));
    const r = sync(d);
    assert.ok(!read(d, '.claude/settings.json').includes('baton db'));
    assert.match(read(d, 'AGENTS.md'), /No database command is set up/);
    assert.doesNotMatch(read(d, '.gitignore'), /db-audit/);
    assert.ok(!warned(r, /^db:/));
  });

  test('sync warns when an agent could read .env, and names the tools that cannot block it', () => {
    const d = project({ 'package.json': PKG });
    init(d);
    setConfig(d, (c) => {
      c.permissions.interactive.deny = c.permissions.interactive.deny.filter((x) => !x.includes('.env'));
      c.permissions.interactive.ask.push('read:**/.env*');
    });
    const r = sync(d);
    assert.ok(warned(r, /one yes puts every secret in the chat/));
    assert.ok(warned(r, /Codex CLI and GitHub Copilot can't block reading a file/));
    assert.ok(warned(r, /db: \.env doesn't set DATABASE_URL/));

    setConfig(d, (c) => {
      c.harnesses = ['claude', 'opencode'];
      c.permissions.interactive.ask = c.permissions.interactive.ask.filter((x) => !x.includes('.env'));
      c.permissions.interactive.deny.push('read:**/.env*');
    });
    const ok = sync(d);
    assert.ok(!warned(ok, /\.env files|can't block/));
  });

  test('sync warns about a committed or unignored .env file', () => {
    const d = project({ 'package.json': PKG, '.env.local': 'A=1\n', '.env.example': 'A=\n', '.env.production': 'B=2\n' }, { git: false });
    execFileSync('git', ['init', '-q'], { cwd: d });
    execFileSync('git', ['add', '.env.production'], { cwd: d });
    init(d);
    const r = sync(d);
    assert.ok(r.notes.some((n) => n.path === '.gitignore' && /\.env\.production is committed/.test(n.msg)));
    assert.ok(r.notes.some((n) => /\.env\.local is not ignored/.test(n.msg)));
    assert.ok(!r.notes.some((n) => /\.env\.example/.test(n.msg)));

    write(d, '.gitignore', `${read(d, '.gitignore')}.env*.local\n`);
    assert.ok(!sync(d).notes.some((n) => /\.env\.local/.test(n.msg)));
  });

  test('baton db reads the URL itself, shows only the host, and refuses SQL split over arguments', async () => {
    const { envValue, dbTarget, errorText } = await import('../lib/db.mjs');
    const env = ['# c', 'export DATABASE_URL="postgresql://u:p@h:5/db?schema=app" # note', "SINGLE='a#b'", 'BARE=x # y', 'DATABASE_URL2=no'].join('\n');
    assert.equal(envValue(env, 'DATABASE_URL'), 'postgresql://u:p@h:5/db?schema=app');
    assert.equal(envValue(env, 'SINGLE'), 'a#b');
    assert.equal(envValue(env, 'BARE'), 'x');
    assert.equal(envValue(env, 'MISSING'), undefined);
    assert.equal(dbTarget('postgresql://user:secret@db.example.com:5432/shop?sslmode=require'), 'db.example.com:5432/shop');
    assert.equal(errorText(Object.assign(new AggregateError([new Error('connect ECONNREFUSED ::1:1')]), { url: 'x' })), 'connect ECONNREFUSED ::1:1');

    const d = project({ 'package.json': PKG, '.env': 'DATABASE_URL=postgresql://u:p@localhost/db\n' });
    init(d);
    const run = (...args) => {
      try {
        return { out: execFileSync(process.execPath, [CLI, 'db', ...args], { cwd: d, encoding: 'utf8', stdio: 'pipe' }), code: 0 };
      } catch (e) {
        return { out: `${e.stdout}${e.stderr}`, code: e.status };
      }
    };
    const split = run('read', 'select', '*', 'from', 'x');
    assert.equal(split.code, 1);
    assert.match(split.out, /one argument in single quotes/);
    const noPg = run('read', 'select 1');
    assert.equal(noPg.code, 1);
    assert.match(noPg.out, /needs the `pg` package/);
    assert.doesNotMatch(noPg.out, /u:p@/);
    assert.match(run('log').out, /Nothing logged yet/);
  });
});

describe('local development', () => {
  const PKG_DOCKER = {
    ...PKG,
    scripts: { ...PKG.scripts, dev: 'next dev', 'dev:docker': 'docker compose up -d --wait && dotenv -e .env.docker -- next dev' },
    dependencies: { ...PKG.dependencies, pg: '8' },
  };

  test('init takes the dev command from dev:docker, and the database from the env file it loads', () => {
    const d = project({
      'package.json': PKG_DOCKER,
      '.env.local': 'DATABASE_URL=postgresql://u:p@shared-dev.example.com/db\n',
      '.env.docker': 'DATABASE_URL=postgresql://u:p@localhost:5433/db\n',
    });
    const { notes } = init(d);
    assert.equal(config(d).commands.dev, 'npm run dev:docker');
    assert.equal(config(d).db.envFile, '.env.docker');
    assert.ok(notes.some((n) => /uses the database in \.env\.docker \(the env file "dev:docker" loads\)/.test(n)));

    const e = project({ 'package.json': PKG_DOCKER, '.env.docker': 'OTHER=1\n', '.env.local': 'DATABASE_URL=postgresql://u:p@localhost/db\n' });
    const r = init(e);
    assert.equal(config(e).db.envFile, '.env.local');
    assert.ok(r.notes.some((n) => /"dev:docker" script loads \.env\.docker, but it doesn't set DATABASE_URL/.test(n)));

    const f = project({ 'package.json': PKG });
    const s = init(f);
    assert.equal(config(f).commands.dev, 'npm run dev:docker');
    assert.ok(s.notes.some((n) => /no "dev:docker" script/.test(n)));
  });

  test('the env file a script loads is found whatever loads it', async () => {
    const { scriptEnvFile } = await import('../lib/init.mjs');
    assert.equal(scriptEnvFile('docker compose up -d --wait && dotenv -e .env.docker -- next dev'), '.env.docker');
    assert.equal(scriptEnvFile('dotenv -c development -e .env.dev -- next dev'), '.env.dev');
    assert.equal(scriptEnvFile('node --env-file=.env.local server.js'), '.env.local');
    assert.equal(scriptEnvFile('env-cmd -f .env.test next dev'), '.env.test');
    assert.equal(scriptEnvFile('next dev'), null);
  });

  test('agents never run the dev command, and the stack rules describe local development', () => {
    const d = project({ 'package.json': PKG_DOCKER });
    init(d);
    setConfig(d, (c) => (c.roles.implementer = { tool: 'claude', mode: 'drive' }));
    sync(d);
    const settings = JSON.parse(read(d, '.claude/settings.json')).permissions;
    assert.ok(!settings.allow.some((r) => r.includes('dev:docker')));
    const drive = JSON.parse(read(d, 'handover/claude.drive.json')).permissions;
    assert.ok(drive.deny.includes('Bash(npm run dev:docker:*)'));
    assert.ok(!drive.allow.some((r) => r.includes('dev:docker')));
    assert.match(read(d, 'AGENTS.md'), /ask the human to start it with `npm run dev:docker`\. Don't start it yourself\./);
    assert.match(read(d, 'docs/rules-backend.md'), /## Local development\n\n- \*\*The local database runs in Docker\*\*/);
  });

  test('a write goes only to a database on this machine unless the config allows more, and a refusal is logged', async () => {
    const { isLocalHost } = await import('../lib/db.mjs');
    for (const u of ['postgresql://u:p@localhost:5433/db', 'postgres://u:p@127.0.0.1/db', 'postgresql://u:p@[::1]:5432/db', 'postgresql://u:p@host.docker.internal/db', 'postgresql:///db?host=/var/run/postgresql']) {
      assert.ok(isLocalHost(u), u);
    }
    for (const u of ['postgresql://u:p@db.example.com/db', 'postgresql://u:p@10.0.0.5/db', 'postgresql://u:p@ep-x.neon.tech/db', 'not a url']) {
      assert.ok(!isLocalHost(u), u);
    }

    const d = project({ 'package.json': PKG, '.env': 'DATABASE_URL=postgresql://u:secret@db.example.com:5432/shop\n' });
    init(d);
    const run = (...args) => {
      try {
        return { out: execFileSync(process.execPath, [CLI, 'db', ...args], { cwd: d, encoding: 'utf8', stdio: 'pipe' }), code: 0 };
      } catch (e) {
        return { out: `${e.stdout}${e.stderr}`, code: e.status };
      }
    };
    const refused = run('write', "update \"User\" set name = 'x'");
    assert.equal(refused.code, 1);
    assert.match(refused.out, /only changes a database on this machine, and db\.example\.com:5432\/shop isn't one/);
    assert.doesNotMatch(refused.out, /secret/);
    const log = read(d, '.baton/db-audit.log');
    assert.match(log, /"mode":"write","target":"db\.example\.com:5432\/shop"/);
    assert.match(log, /"ok":false,"error":"refused: not a database on this machine"/);
    assert.doesNotMatch(log, /secret/);
    assert.match(run('log').out, /write  db\.example\.com:5432\/shop  FAILED: refused/);

    setConfig(d, (c) => (c.db.allowRemoteWrites = true));
    assert.match(run('write', 'select 1').out, /needs the `pg` package/);
  });
});

describe('deploying', () => {
  const PKG_PG = { ...PKG, dependencies: { ...PKG.dependencies, pg: '8' } };
  const TEMPLATE = join(dirname(CLI), '..');
  // Seeded with LF whatever the checkout's line endings (a Dockerfile or script with CRLF can break).
  const sample = (p) => readFileSync(join(TEMPLATE, 'core', 'deploy', p), 'utf8').replace(/\r\n/g, '\n');
  const notesFor = (r, path) => r.notes.filter((n) => n.path === path).map((n) => `${n.level}: ${n.msg}`);

  test('init picks the host from its config, and says how to choose when there is none', () => {
    const v = project({ 'package.json': PKG, 'vercel.json': '{}\n' });
    init(v);
    assert.equal(config(v).deploy.host, 'vercel');

    const c = project({ 'package.json': PKG, Dockerfile: 'FROM node\n' });
    const { notes } = init(c);
    assert.equal(config(c).deploy.host, 'coolify');
    assert.ok(notes.some((n) => /deploy\.host is "coolify", since there's a Dockerfile/.test(n)));

    const f = project({ 'package.json': PKG, Dockerfile: 'FROM node\n', 'fly.toml': '' });
    assert.ok(init(f).notes.some((n) => /not Fly\.io/.test(n)));
    assert.equal(config(f).deploy.host, '');

    const n = project({ 'package.json': PKG });
    assert.ok(init(n).notes.some((x) => /no host config found: set deploy\.host to "vercel"/.test(x)));
    assert.equal(config(n).deploy.host, '');
  });

  test('Vercel: vercel.json and the hosting doc are seeded, the rules name the host, and agents never run its CLI', () => {
    const d = project({ 'package.json': PKG_PG });
    init(d);
    setConfig(d, (c) => {
      c.deploy.host = 'vercel';
      c.roles.implementer = { tool: 'claude', mode: 'drive' };
    });
    sync(d);
    assert.equal(read(d, 'vercel.json'), sample('vercel/vercel.json'));
    assert.match(JSON.parse(read(d, 'vercel.json')).buildCommand, /VERCEL_ENV.*prisma migrate deploy.*&& npm run build$/);
    const hosting = read(d, 'docs/architecture-hosting.md');
    assert.match(hosting, /^# Hosting\n\nWhere shop runs/);
    assert.match(hosting, /\[vercel\.json\]\(\.\.\/vercel\.json\)/);
    const rules = read(d, 'docs/rules-backend.md');
    assert.match(rules, /## Deploying\n\n- \*\*The build never reads the database\.\*\*/);
    assert.match(rules, /### On Vercel\n/);
    assert.doesNotMatch(rules, /On Coolify|No host is set/);
    assert.match(read(d, 'docs/README.md'), /\| \[architecture-hosting\.md\]\(architecture-hosting\.md\) \| Architecture \| Where the app runs on Vercel/);
    assert.match(read(d, 'AGENTS.md'), /Then fill in `docs\/architecture-hosting\.md` where it says "_To fill in_", from `vercel\.json` and the code/);
    assert.ok(JSON.parse(read(d, 'handover/claude.drive.json')).permissions.deny.includes('Bash(vercel:*)'));
    assert.equal(docsCheck(d).errors.length, 0, docsCheck(d).errors.join('\n'));
    assert.equal(sync(d).changes.length, 0);

    // Seeded, so the project's edits stay.
    write(d, 'vercel.json', { buildCommand: 'npm run build', crons: [{ path: '/api/cron/x', schedule: '0 * * * *' }] });
    const r = sync(d);
    assert.equal(JSON.parse(read(d, 'vercel.json')).crons.length, 1);
    assert.ok(notesFor(r, 'vercel.json').some((n) => /^info: its buildCommand doesn't run `prisma migrate deploy`/.test(n)));
  });

  test('Coolify: the Dockerfile, .dockerignore and the migrate-on-start script are seeded, and the script runs', () => {
    const d = project({ 'package.json': PKG_PG });
    init(d);
    setConfig(d, (c) => (c.deploy.host = 'coolify'));
    const r = sync(d);
    assert.deepEqual(notesFor(r, 'Dockerfile'), []);
    for (const [target, source] of [['Dockerfile', 'Dockerfile'], ['.dockerignore', '.dockerignore'], ['scripts/migrate-on-start.mjs', 'migrate-on-start.mjs']]) {
      assert.equal(read(d, target), sample(`coolify/${source}`), target);
    }
    assert.match(read(d, 'Dockerfile'), /CMD \["sh", "-c", "node scripts\/migrate-on-start\.mjs && exec /);
    assert.match(read(d, '.dockerignore'), /^\.env\*$/m);
    execFileSync(process.execPath, ['--check', join(d, 'scripts/migrate-on-start.mjs')]);
    assert.match(read(d, 'docs/rules-backend.md'), /### On Coolify\n[\s\S]*Scheduled Task in Coolify/);
    assert.match(read(d, 'docs/architecture-hosting.md'), /curl -fsS -H "Authorization: Bearer \$CRON_SECRET" http:\/\/localhost:3000\/api\/cron\/<name>/);
    assert.match(read(d, 'docs/architecture-hosting.md'), /The local database's URL is in `\.env`/);
    assert.equal(docsCheck(d).errors.length, 0, docsCheck(d).errors.join('\n'));
    assert.equal(sync(d).changes.length, 0);
  });

  test("Coolify: the project's own Docker files are left alone, and what a deploy relies on is checked", () => {
    const docker = 'FROM node:24\nCMD ["npm", "start"]\n';
    const d = project({ 'package.json': PKG, Dockerfile: docker, '.dockerignore': 'node_modules\n', 'pnpm-lock.yaml': '' });
    init(d);
    setConfig(d, (c) => (c.db.urlVar = ''));
    const r = sync(d);
    assert.equal(read(d, 'Dockerfile'), docker);
    assert.equal(read(d, '.dockerignore'), 'node_modules\n');
    assert.ok(existsSync(join(d, 'scripts/migrate-on-start.mjs')));
    assert.ok(notesFor(r, 'Dockerfile').some((n) => /^info: doesn't run migrations/.test(n)));
    assert.ok(!notesFor(r, 'Dockerfile').some((n) => /pnpm-lock/.test(n)), 'the install note is only for a Dockerfile baton wrote');
    assert.ok(notesFor(r, '.dockerignore').some((n) => /^warn: doesn't list \.env\*/.test(n)));
    assert.ok(notesFor(r, 'package.json').some((n) => /migrate-on-start\.mjs needs the `pg` package/.test(n)));

    const p = project({ 'package.json': PKG_PG, 'pnpm-lock.yaml': '' });
    init(p);
    setConfig(p, (c) => (c.deploy.host = 'coolify'));
    assert.ok(notesFor(sync(p), 'Dockerfile').some((n) => /installs with `npm ci`, but this project has pnpm-lock\.yaml/.test(n)));
  });

  test('no host: no deploy files, the rules are the general ones, and an unknown host fails', () => {
    const d = project({ 'package.json': PKG_PG });
    init(d);
    sync(d);
    for (const f of ['vercel.json', 'Dockerfile', 'docs/architecture-hosting.md']) assert.ok(!existsSync(join(d, f)), f);
    assert.match(read(d, 'docs/rules-backend.md'), /## Deploying\n[\s\S]*_No host is set \(`deploy\.host` in `baton\.json`\)/);
    assert.doesNotMatch(read(d, 'AGENTS.md'), /architecture-hosting/);
    setConfig(d, (c) => (c.deploy.host = 'heroku'));
    assert.throws(() => sync(d), /deploy\.host: "heroku" is not one of vercel, coolify/);
  });
});
