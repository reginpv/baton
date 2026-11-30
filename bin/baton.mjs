#!/usr/bin/env node
import { resolve } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { docsCheck } from '../lib/docs-check.mjs';
import { PRESETS, init } from '../lib/init.mjs';
import { sync } from '../lib/sync.mjs';
import { UserError, batonCommand } from '../lib/util.mjs';

const help = (b) => `baton: one agent harness for every coding tool, from baton.json

Usage:
  ${b} init [dir] [--preset ${PRESETS.join('|')}] [--force]
      Write baton.json, filled in from the project, and stop.
  ${b} sync [dir] [--dry-run] [--adopt]
      Generate or update AGENTS.md's managed block, REVIEW.md, docs/README.md,
      the handover/ loop and every tool's folder from the config.
      --dry-run   show what would change, write nothing
      --adopt     take over files baton didn't write (a backup goes to .baton/backup/)
  ${b} check [dir]
      Exit 1 when the generated files are out of date with the config.
  ${b} docs-check [dir]
      Exit 1 on broken relative links, and on spec rules with no test or reason.

dir defaults to the current folder.`;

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
    if (v !== undefined) flags[k] = v;
    else if (k === 'preset') flags[k] = argv[++i];
    else flags[k] = true;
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

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { flags, positional } = parse(rest);
  const root = resolve(positional[0] ?? '.');

  switch (cmd) {
    case 'init': {
      const { preset, notes, path } = init(root, { preset: flags.preset, force: !!flags.force });
      console.log(`Wrote ${path} (preset: ${preset}).`);
      for (const n of notes) console.log(`  note    ${n}`);
      const baton = batonCommand(root);
      const where = positional[0] ? ` ${positional[0]}` : '';
      console.log(`\nNext:\n  1. Read and edit baton.json: the roles and models, the commands, the risk areas, the deny rules.\n  2. ${baton} sync${where} --dry-run   to see what it will write\n  3. ${baton} sync${where}`);
      return 0;
    }
    case 'sync': {
      console.log(`baton sync ${root}`);
      const dryRun = !!flags['dry-run'];
      report(root, sync(root, { dryRun, adopt: !!flags.adopt }), { dryRun });
      return 0;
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
  process.exitCode = main();
} catch (e) {
  if (e instanceof UserError) {
    console.error(`baton: ${e.message}`);
    process.exitCode = 1;
  } else throw e;
}
