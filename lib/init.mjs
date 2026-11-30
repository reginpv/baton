import { existsSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CONFIG_FILE, HOSTING_DOC } from './config.mjs';
import { envValue, loadPg } from './db.mjs';
import { findSection } from './render.mjs';
import { TEMPLATE_ROOT, UserError, batonCommand, detectIndent, readText, templatePath } from './util.mjs';

const PRESET = 'nextjs-prisma';

/** What baton's rules are written for: a package that must be in package.json for each. */
const STACK = [
  ['Next.js', ['next']],
  ['Prisma', ['prisma', '@prisma/client']],
  ['Tailwind', ['tailwindcss']],
];

/**
 * Hosting is the project's choice: a host's config file tells init which deploy CLI to
 * keep from unattended runs (deploying stays with the human whatever the host).
 */
const HOSTS = [
  ['Vercel', ['vercel.json', '.vercel'], ['shell:vercel*']],
  ['Netlify', ['netlify.toml'], ['shell:netlify*']],
  ['Fly.io', ['fly.toml'], ['shell:fly*', 'shell:flyctl*']],
  ['Cloudflare', ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc'], ['shell:wrangler*']],
  ['Railway', ['railway.json', 'railway.toml'], ['shell:railway*']],
  ['Docker', ['Dockerfile'], ['shell:docker push*']],
];

/**
 * With baton inside the project (a submodule such as .tools/baton), the project's test
 * runner, linter and Tailwind would also read baton's own files. Say what to add to each.
 */
function toolsToSkip(root, deps) {
  const rel = templatePath(root);
  if (!rel || rel.startsWith('..')) return [];
  const dir = rel.split('/')[0];
  const has = (names) => names.find((n) => existsSync(join(root, n)));
  const configs = (base) => ['js', 'mjs', 'cjs', 'ts', 'mts'].map((x) => `${base}.${x}`);
  const out = [];
  const jest = has(configs('jest.config'));
  if (jest) out.push(`${jest}: add '<rootDir>/${dir}/' to testPathIgnorePatterns, or Jest runs baton's own tests`);
  const vitest = has(configs('vitest.config'));
  if (vitest) out.push(`${vitest}: add '${dir}/**' to test.exclude, or Vitest runs baton's own tests`);
  const eslint = has([...configs('eslint.config'), '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs']);
  if (eslint) out.push(`${eslint}: add '${dir}/**' to its ignores, or ESLint lints baton's files`);
  const css = has(['src/app/globals.css', 'app/globals.css', 'src/styles/globals.css', 'styles/globals.css']);
  if (deps.tailwindcss && css) {
    const up = '../'.repeat(css.split('/').length - 1);
    out.push(`${css}: add \`@source not "${up}${dir}";\` after the Tailwind import, or Tailwind scans baton's files for class names`);
  }
  return out;
}

const MAIN_NAMES = ['main', 'master', 'trunk'];
const BASE_NAMES = ['dev', 'develop'];

/**
 * The main branch (the remote's default, else main, master or trunk if it exists or is checked out)
 * and the base branch work starts from (dev or develop if it exists or is checked out). Null when not found.
 */
function branches(root) {
  const git = join(root, '.git');
  const packed = readText(join(git, 'packed-refs')) ?? '';
  const exists = (name) =>
    readText(join(git, 'refs', 'heads', name)) != null ||
    readText(join(git, 'refs', 'remotes', 'origin', name)) != null ||
    packed.split(/\r?\n/).some((l) => l.endsWith(` refs/heads/${name}`) || l.endsWith(` refs/remotes/origin/${name}`));
  const remote = /^ref: refs\/remotes\/origin\/(.+)$/m.exec(readText(join(git, 'refs', 'remotes', 'origin', 'HEAD')) ?? '')?.[1]?.trim();
  const head = /^ref: refs\/heads\/(.+)$/m.exec(readText(join(git, 'HEAD')) ?? '')?.[1]?.trim();
  const pick = (names) => names.find(exists) ?? (names.includes(head) ? head : null);
  const main = remote && !BASE_NAMES.includes(remote) ? remote : pick(MAIN_NAMES);
  const base = pick(BASE_NAMES) ?? (BASE_NAMES.includes(remote) ? remote : null);
  return { main, base };
}

/** Write baton.json from the stack's preset, filled in from what the project already has. */
export function init(root, { force = false } = {}) {
  const path = join(root, CONFIG_FILE);
  if (existsSync(path) && !force) throw new UserError(`${CONFIG_FILE} already exists. Edit it, or pass --force to start it again.`);
  if (!existsSync(root)) throw new UserError(`${root} does not exist`);

  const pkg = parseJson(readText(join(root, 'package.json')));
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const config = JSON.parse(readText(join(TEMPLATE_ROOT, 'presets', `${PRESET}.json`)));
  const notes = [];
  const missing = STACK.filter(([, names]) => !names.some((n) => deps[n])).map(([label]) => label);
  if (missing.length) {
    notes.push(`baton's rules are written for Next.js, Prisma and Tailwind, and package.json has no ${missing.join(' or ')}: the stack rules will describe code you don't have`);
  }

  config.project.name = pkg?.name && !pkg.name.startsWith('@') ? pkg.name : basename(root);
  if (pkg?.description) config.project.description = pkg.description;

  const pm = packageRunner(root);
  if (pkg) {
    const scripts = pkg.scripts ?? {};
    const find = { dev: ['dev:docker', 'dev'], verify: ['verify', 'check', 'ci'], test: ['test'], lint: ['lint'], docsCheck: ['docs:check'], e2e: ['test:e2e', 'e2e'] };
    for (const [key, names] of Object.entries(find)) {
      const hit = names.find((n) => scripts[n]);
      if (hit) config.commands[key] = key === 'test' && pm === 'npm run' ? 'npm test' : `${pm} ${hit}`;
      else {
        const m = /^(?:npm|pnpm|yarn|bun)(?: run)? ([\w:-]+)/.exec(config.commands[key] ?? '');
        // No docs:check script is fine: docsCheck falls back to baton's own check below.
        if (m && !scripts[m[1]] && key !== 'test' && key !== 'docsCheck') {
          notes.push(`package.json has no "${m[1]}" script: add one, or change commands.${key}`);
        }
      }
    }
  }
  const baton = batonCommand(root);
  config.commands = { baton, ...config.commands };
  if (!pkg?.scripts?.['docs:check']) config.commands.docsCheck = `${baton} docs-check`;
  if (!config.commands.verify) notes.push(`commands.verify is empty: set the command that runs your whole local gate before \`${baton} sync\``);

  const { main, base } = branches(root);
  if (main) config.git.mainBranch = main;
  if (base) config.git.baseBranch = base;
  else {
    const b = config.git.baseBranch;
    const m = config.git.mainBranch;
    notes.push(`there's no ${b} branch yet: make it from ${m} and push it (\`git switch -c ${b} ${m}\`, \`git push -u origin ${b}\`). Work branches off ${b}, and ${m} changes only through a pull request from ${b}: protect ${m} on your git host so it enforces that`);
  }

  notes.push(...toolsToSkip(root, deps));

  const hosts = [];
  for (const [host, files, rules] of HOSTS) {
    if (!files.some((f) => existsSync(join(root, f)))) continue;
    hosts.push(host);
    const deny = config.permissions.unattended.deny;
    const added = rules.filter((r) => !deny.includes(r));
    deny.push(...added);
    if (added.length) notes.push(`${host} config found: unattended runs may not run ${added.map((r) => `\`${r.slice(6)}\``).join(' or ')} (permissions.unattended.deny)`);
  }
  notes.push(deployHost(config, hosts));

  notes.push(...dbNotes(root, config, deps, baton, pkg?.scripts ?? {}));

  const h = config.handover.dir;
  const ignores = `${readText(join(root, '.gitignore')) ?? ''}\n${readText(join(root, '.git', 'info', 'exclude')) ?? ''}`;
  if (new RegExp(`^/?${h}/?\\s*$`, 'm').test(ignores)) {
    config.handover.committed = false;
    notes.push(`${h}/ is ignored by git, so handover.committed is false: the loop stays personal and out of AGENTS.md`);
  }

  const agents = readText(join(root, 'AGENTS.md'));
  if (agents && findSection(agents, '## Working with agents') && !agents.includes('baton:begin working-with-agents')) {
    notes.push(`AGENTS.md already has a "Working with agents" section: \`${baton} sync --adopt\` replaces it with the managed one (keeping a backup)`);
  }
  const existing = ['.claude/commands', '.opencode/commands', `${h}/README.md`].filter((p) => existsSync(join(root, p)));
  if (existing.length) notes.push(`${existing.join(', ')} already exist: sync leaves files it didn't write alone unless you pass --adopt`);

  const scripts = pkg ? addScripts(root, baton, notes) : [];

  const schema = templatePath(root, 'schema/baton.schema.json');
  const out = { $schema: schema, ...config };
  writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
  return { preset: PRESET, notes, path, scripts, run: pm };
}

/** How the project runs a package.json script: its package manager, from the lockfile. */
export function packageRunner(root) {
  if (existsSync(join(root, 'pnpm-lock.yaml'))) return 'pnpm run';
  if (existsSync(join(root, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(root, 'bun.lock')) || existsSync(join(root, 'bun.lockb'))) return 'bun run';
  return 'npm run';
}

/** The package.json scripts init adds, so people type `npm run baton:sync`, not the CLI's path. */
export const SCRIPTS = ['sync', 'check', 'setup', 'docs-check', 'db'];

/**
 * With baton inside the project, add `baton` and `baton:<command>` scripts that run it by
 * its path. A script the project already has under one of those names is left alone.
 * Agents keep running baton by its path (commands.baton): the permission rules match it.
 */
function addScripts(root, baton, notes) {
  if (baton === 'baton') return [];
  const file = join(root, 'package.json');
  const text = readText(file);
  const pkg = parseJson(text);
  if (!pkg) return [];
  const wanted = { baton, ...Object.fromEntries(SCRIPTS.map((s) => [`baton:${s}`, `${baton} ${s}`])) };
  const scripts = { ...pkg.scripts };
  const added = [];
  for (const [name, cmd] of Object.entries(wanted)) {
    if (scripts[name] === undefined) {
      scripts[name] = cmd;
      added.push(name);
    } else if (scripts[name] !== cmd) notes.push(`package.json already has a "${name}" script: left alone (baton's would be \`${cmd}\`)`);
  }
  if (!added.length) return [];
  pkg.scripts = scripts;
  writeFileSync(file, `${JSON.stringify(pkg, null, detectIndent(text) ?? 2)}\n`);
  notes.push(`added the ${added.map((n) => `"${n}"`).join(', ')} script${added.length > 1 ? 's' : ''} to package.json: commit them with baton.json`);
  return added;
}

/**
 * deploy.host from the host config the project has: vercel.json means Vercel, and a
 * Dockerfile with no other host's config means Coolify. Say which, or how to choose.
 */
function deployHost(config, found) {
  const doc = `${config.docs.dir}/${HOSTING_DOC}`;
  if (found.includes('Vercel')) {
    config.deploy.host = 'vercel';
    return `deploy.host is "vercel": sync adds the Vercel deploy rules to docs/rules-backend.md and seeds ${doc} (vercel.json is left as it is)`;
  }
  if (found.length === 1 && found[0] === 'Docker') {
    config.deploy.host = 'coolify';
    return `deploy.host is "coolify", since there's a Dockerfile: sync seeds .dockerignore, scripts/migrate-on-start.mjs and ${doc} where missing. Set it to "" if another host builds that Dockerfile`;
  }
  if (found.length) return `deploy.host is "": baton has deploy files for Vercel and Coolify, not ${found.filter((h) => h !== 'Docker').join(' or ')}`;
  return `no host config found: set deploy.host to "vercel" (seeds vercel.json) or "coolify" (seeds a Dockerfile), and sync adds its files and ${doc}`;
}

/** The development env files, most specific first, as Next.js loads them. */
const ENV_FILES = ['.env.local', '.env.development.local', '.env.development', '.env'];

/** The env file a package.json script loads itself (`dotenv -e .env.docker -- next dev`), if any. */
export function scriptEnvFile(script) {
  return /(?:\bdotenv(?:-cli)?\b[^&|;]*?\s-e\s+|--env-file[= ]|\benv-cmd\s+-f\s+)["']?([^\s"']+)/.exec(script ?? '')?.[1] ?? null;
}

/**
 * Point db.envFile at the local database's URL: the env file the dev script loads, else
 * the first that sets it in Next.js's order. Say which, and what `baton db` still needs.
 */
function dbNotes(root, config, deps, baton, scripts) {
  const { urlVar } = config.db;
  if (!urlVar) return [];
  const notes = [];
  const dev = /^(?:npm|pnpm|yarn|bun)(?: run)? ([\w:-]+)/.exec(config.commands.dev ?? '')?.[1];
  const fromDev = scriptEnvFile(scripts[dev]);
  const sets = (f) => envValue(readText(join(root, f)), urlVar);
  const file = fromDev && sets(fromDev) ? fromDev : ENV_FILES.find(sets);
  if (fromDev && file !== fromDev) notes.push(`the "${dev}" script loads ${fromDev}, but it doesn't set ${urlVar}`);
  if (file) {
    config.db.envFile = file;
    notes.push(`agents' \`${baton} db\` uses the database in ${file} (${file === fromDev ? `the env file "${dev}" loads` : `the first env file that sets ${urlVar}`}): change db.envFile if that's not your local one`);
  } else notes.push(`no ${ENV_FILES.join(', ')} sets ${urlVar}: set db.envFile to the file that does, or \`${baton} db\` can't connect`);
  if (!deps.pg && !loadPg(root)) notes.push(`\`${baton} db\` needs the \`pg\` package: npm i -D pg (or set db.urlVar to "" to leave the database out)`);
  return notes;
}

function parseJson(t) {
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
}
