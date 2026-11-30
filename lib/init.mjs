import { existsSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { CONFIG_FILE } from './config.mjs';
import { findSection } from './render.mjs';
import { TEMPLATE_ROOT, UserError, batonCommand, readText } from './util.mjs';

export const PRESETS = ['generic', 'nextjs-prisma'];

/** Write baton.json from a preset, filled in from what the project already has. */
export function init(root, { preset, force = false } = {}) {
  const path = join(root, CONFIG_FILE);
  if (existsSync(path) && !force) throw new UserError(`${CONFIG_FILE} already exists. Edit it, or pass --force to start it again from a preset.`);
  if (!existsSync(root)) throw new UserError(`${root} does not exist`);

  const pkg = parseJson(readText(join(root, 'package.json')));
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const chosen = preset ?? (deps.next && (deps.prisma || deps['@prisma/client']) ? 'nextjs-prisma' : 'generic');
  if (!PRESETS.includes(chosen)) throw new UserError(`unknown preset "${chosen}" (one of ${PRESETS.join(', ')})`);
  const config = JSON.parse(readText(join(TEMPLATE_ROOT, 'presets', `${chosen}.json`)));
  const notes = [];

  config.project.name = pkg?.name && !pkg.name.startsWith('@') ? pkg.name : basename(root);
  if (pkg?.description) config.project.description = pkg.description;

  if (pkg) {
    const scripts = pkg.scripts ?? {};
    const pm = existsSync(join(root, 'pnpm-lock.yaml'))
      ? 'pnpm run'
      : existsSync(join(root, 'yarn.lock'))
        ? 'yarn'
        : existsSync(join(root, 'bun.lock')) || existsSync(join(root, 'bun.lockb'))
          ? 'bun run'
          : 'npm run';
    const find = { verify: ['verify', 'check', 'ci'], test: ['test'], lint: ['lint'], docsCheck: ['docs:check'], e2e: ['test:e2e', 'e2e'] };
    for (const [key, names] of Object.entries(find)) {
      const hit = names.find((n) => scripts[n]);
      if (hit) config.commands[key] = key === 'test' && pm === 'npm run' ? 'npm test' : `${pm} ${hit}`;
      else {
        const m = /^(?:npm|pnpm|yarn|bun)(?: run)? ([\w:-]+)/.exec(config.commands[key] ?? '');
        if (m && !scripts[m[1]] && key !== 'test') {
          notes.push(`package.json has no "${m[1]}" script: add one, or change commands.${key}`);
        }
      }
    }
  }
  const baton = batonCommand(root);
  config.commands = { baton, ...config.commands };
  if (!pkg?.scripts?.['docs:check']) config.commands.docsCheck = `${baton} docs-check`;
  if (!config.commands.verify) notes.push(`commands.verify is empty: set the command that runs your whole local gate before \`${baton} sync\``);

  const h = config.handover.dir;
  const ignores = `${readText(join(root, '.gitignore')) ?? ''}\n${readText(join(root, '.git', 'info', 'exclude')) ?? ''}`;
  if (existsSync(join(root, h)) && new RegExp(`^/?${h}/?\\s*$`, 'm').test(ignores)) {
    config.handover.committed = false;
    notes.push(`${h}/ is ignored by git, so handover.committed is false: the loop stays personal and out of AGENTS.md`);
  }

  const agents = readText(join(root, 'AGENTS.md'));
  if (agents && findSection(agents, '## Working with agents') && !agents.includes('baton:begin working-with-agents')) {
    notes.push(`AGENTS.md already has a "Working with agents" section: \`${baton} sync --adopt\` replaces it with the managed one (keeping a backup)`);
  }
  const existing = ['.claude/commands', '.opencode/commands', `${h}/README.md`].filter((p) => existsSync(join(root, p)));
  if (existing.length) notes.push(`${existing.join(', ')} already exist: sync leaves files it didn't write alone unless you pass --adopt`);

  const schema = relative(root, join(TEMPLATE_ROOT, 'schema', 'baton.schema.json')).replace(/\\/g, '/');
  const out = { $schema: schema, ...config };
  writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
  return { preset: chosen, notes, path };
}

function parseJson(t) {
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
}
