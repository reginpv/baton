#!/usr/bin/env node
import { resolve } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { AUDIT_LOG, auditTail, errorText, runSql } from '../lib/db.mjs';
import { docsCheck } from '../lib/docs-check.mjs';
import { init } from '../lib/init.mjs';
import { runSetup, setupSession } from '../lib/setup.mjs';
import { sync } from '../lib/sync.mjs';
import { UserError, batonCommand } from '../lib/util.mjs';

const help = (b) => `baton: one agent harness for every coding tool, for Next.js, Prisma and Tailwind

Usage:
  ${b} init [dir] [--force]
      Write baton.json, filled in from the project, and stop.
  ${b} sync [dir] [--dry-run] [--adopt]
      Generate or update AGENTS.md's managed block, REVIEW.md, docs/README.md,
      the handover/ loop and every tool's folder from the config.
      --dry-run   show what would change, write nothing
      --adopt     take over files baton didn't write (a backup goes to .baton/backup/)
  ${b} setup [dir] [--print]
      Sync when the generated files are out of date, then start the setup role's
      tool (roles.setup: tool, model, effort) on /setup, which fills in the brand,
      project rules and architecture docs from the code.
      --print     show the command, don't sync or run it
  ${b} check [dir]
      Exit 1 when the generated files are out of date with the config.
  ${b} docs-check [dir]
      Exit 1 on broken relative links, and on spec rules with no test or reason.
  ${b} db read '<SQL>'
      Run one statement in a read-only transaction that is always rolled back.
  ${b} db write '<SQL>'
      Run one statement and commit it. Agents are asked for approval every time.
  ${b} db log [n]
      Show the last n runs (20 by default) from .baton/db-audit.log.
      db reads db.urlVar from db.envFile (baton.json) and never prints it.
      Run it from the project root.

dir defaults to the current folder. In a project whose package.json has baton's
scripts (init adds them), run them as npm run baton:sync, npm run baton:setup,
npm run baton:check, npm run baton:docs-check and npm run baton:db -- read '<SQL>'.`;

function parse(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      positional.push(a);
      continue;
    }
    const [k, v] = a.slice(2).split('=');
    flags[k] = v ?? true;
  }
  return { flags, positional };
}

function report(root, { changes, notes }, { dryRun }) {
  const counts = { create: 0, update: 0, delete: 0 };
  for (const c of changes) {
    counts[c.action]++;
    console.log(`  ${c.action.padEnd(7)} ${c.rel}`);
  }
  for (const n of notes) console.log(`  ${n.level.padEnd(7)} ${n.path}: ${n.msg}`);
  const n = `${counts.create} %create, ${counts.update} %update, ${counts.delete} %delete`;
  if (!changes.length) console.log(dryRun ? 'Dry run: nothing would change.' : 'Everything is up to date.');
  else if (dryRun) console.log(`Dry run, nothing written: ${n.replace(/%(\w+)/g, 'to $1')}.`);
  else console.log(`Done: ${n.replace(/%(\w+)/g, (_, w) => `${w}d`)}.`);
}

/** `baton db`: its arguments are SQL, not flags or a folder, so they skip parse(). */
async function db([sub, ...args]) {
  const root = process.cwd();
  const config = loadConfig(root);
  if (!config.db.urlVar) throw new UserError('db.urlVar is empty in baton.json, so baton db is switched off');
  if (sub === 'log') {
    const lines = auditTail(root, Number(args[0]) || 20);
    console.log(lines === null ? `Nothing logged yet (${AUDIT_LOG}).` : lines.join('\n'));
    return 0;
  }
  if (sub !== 'read' && sub !== 'write') throw new UserError('baton db takes read, write or log');
  if (args.length !== 1) {
    throw new UserError(`baton db ${sub} takes the SQL as one argument in single quotes, e.g. baton db ${sub} '${sub === 'read' ? 'select count(*) from "User"' : 'update "User" set name = \'Ann\' where id = 1'}'`);
  }
  console.log(await runSql(root, config, { mode: sub, sql: args[0] }));
  return 0;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'db') return db(rest);
  const { flags, positional } = parse(rest);
  const root = resolve(positional[0] ?? '.');

  switch (cmd) {
    case 'init': {
      const { notes, path, scripts, run } = init(root, { force: !!flags.force });
      console.log(`Wrote ${path}.`);
      for (const n of notes) console.log(`  note    ${n}`);
      // With the package.json scripts in place, people run those (from the project folder).
      const has = (s) => scripts.includes(`baton:${s}`);
      const where = positional[0] ? ` ${positional[0]}` : '';
      const cmd = (s, args = '') => {
        if (!has(s)) return `${batonCommand(root)} ${s}${where}${args}`;
        const r = `${run} baton:${s}`;
        return args ? `${r}${run === 'npm run' ? ' --' : ''}${args}` : r;
      };
      console.log(`\nNext:\n  1. Read and edit baton.json: the roles and models, the commands, the risk areas, the deny rules, the database.\n  2. ${cmd('sync', ' --dry-run')}   to see what it will write (optional)\n  3. ${cmd('setup')}   syncs, then fills in the brand, the project rules and the architecture from your code (roles.setup picks the tool and model)`);
      return 0;
    }
    case 'sync': {
      console.log(`baton sync ${root}`);
      const dryRun = !!flags['dry-run'];
      report(root, sync(root, { dryRun, adopt: !!flags.adopt }), { dryRun });
      return 0;
    }
    case 'setup': {
      // /setup fills in what sync writes, so the generated files come first.
      const pending = sync(root, { dryRun: true });
      if (pending.changes.length && flags.print) console.log(`Generated files are out of date: setup would run \`${batonCommand(root)} sync\` first.`);
      else if (pending.changes.length) {
        console.log(`Generated files are out of date, so setup syncs first.\nbaton sync ${root}`);
        report(root, sync(root), { dryRun: false });
        console.log('');
      }
      const s = setupSession(root);
      const how = [s.model, s.effort && `${s.effort} effort`].filter(Boolean).join(', ') || 'its default model';
      console.log(`Setup runs on ${s.tool} (${how}):\n  ${s.line}`);
      if (s.ignoredEffort) console.log(`  note    roles.setup.effort "${s.ignoredEffort}" is left out: ${s.tool} has no setting for it`);
      if (!s.verified) console.log(`  note    this launch command for ${s.tool} follows its documentation but hasn't been tested yet`);
      if (flags.print) return 0;
      console.log('');
      return runSetup(root, s);
    }
    case 'check': {
      const result = sync(root, { dryRun: true });
      if (!result.changes.length) {
        console.log('baton check: generated files are up to date.');
        return 0;
      }
      console.log(`baton check: out of date with baton.json. Run \`${batonCommand(root)} sync\`:`);
      for (const c of result.changes) console.log(`  ${c.action.padEnd(7)} ${c.rel}`);
      return 1;
    }
    case 'docs-check': {
      let docsDir = 'docs';
      let skip = [];
      try {
        const c = loadConfig(root);
        docsDir = c.docs.dir;
        if (!c.handover.committed) skip = [c.handover.dir];
      } catch {}
      const { files, errors } = docsCheck(root, { docsDir, skip });
      for (const e of errors) console.log(`  ${e}`);
      console.log(errors.length ? `docs-check: ${errors.length} problem(s) in ${files} files.` : `docs-check: ${files} files, no problems.`);
      return errors.length ? 1 : 0;
    }
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(help(batonCommand(process.cwd())));
      return 0;
    default:
      console.error(`Unknown command "${cmd}".\n\n${help(batonCommand(process.cwd()))}`);
      return 2;
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  if (e instanceof UserError) {
    console.error(`baton: ${e.message}`);
    process.exitCode = 1;
  } else if (process.argv[2] === 'db') {
    // An error object can carry the connection URL in its fields: print the message only.
    console.error(`baton: ${errorText(e)}`);
    process.exitCode = 1;
  } else throw e;
}
