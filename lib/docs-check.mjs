import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { norm, readText } from './util.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'out', 'test-results', 'playwright-report']);

/**
 * A small docs gate for projects that don't have their own:
 * 1. every relative link in a tracked-looking .md file points at a file that exists;
 * 2. in each spec (a doc under docsDir with a "## Rules" section), every rule ID is
 *    listed under "## Tests" or "## Not covered by tests" (or marked Retired), no ID
 *    is used twice, and each test file named under Tests exists and contains the IDs
 *    it is listed with.
 */
export function docsCheck(root, { docsDir = 'docs', skip = [] } = {}) {
  const errors = [];
  const files = walk(root, root, new Set(skip.map((s) => s.replace(/\/$/, ''))));
  for (const file of files) {
    const text = norm(readText(file));
    const rel = relative(root, file).replace(/\\/g, '/');
    checkLinks(root, file, rel, text, errors);
    if (rel.startsWith(`${docsDir}/`) && /^## Rules\s*$/m.test(text)) checkSpec(root, rel, text, errors);
  }
  return { files: files.length, errors };
}

function walk(root, dir, skip, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(root, p).replace(/\\/g, '/');
    if (skip.has(rel)) continue;
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name) || (name.startsWith('.') && name !== '.github')) continue;
      walk(root, p, skip, out);
    } else if (name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** Blank out fenced code blocks, keeping line numbers. */
const stripFences = (text) => text.replace(/^(````*|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, (m) => m.replace(/[^\n]/g, ' '));

/** Blank out code (fenced and inline), keeping line numbers. */
const stripCode = (text) => stripFences(text).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));

function checkLinks(root, file, rel, text, errors) {
  const lines = stripCode(text).split('\n');
  const re = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  lines.forEach((line, i) => {
    for (const m of line.matchAll(re)) {
      const target = m[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.includes('{{')) continue;
      const path = decodeURIComponent(target.split('#')[0].split('?')[0]);
      if (!path) continue;
      const abs = path.startsWith('/') ? join(root, path) : resolve(dirname(file), path);
      if (!existsSync(abs)) errors.push(`${rel}:${i + 1}: broken link to ${target}`);
    }
  });
}

function sections(text) {
  const out = {};
  let name = null;
  for (const line of stripFences(text).split('\n')) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      name = m[1].toLowerCase();
      out[name] = [];
    } else if (name) out[name].push(line);
  }
  return out;
}

const ID = /\b([A-Z][A-Z0-9]*-\d+)\b/g;

/** "XX-1 to XX-4" and "XX-1–XX-4" count as every ID between. */
function idsIn(text) {
  const ids = new Set();
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]*)-(\d+)\s*(?:to|–|—|-)\s*\1-(\d+)\b/g)) {
    for (let n = Number(m[2]); n <= Number(m[3]); n++) ids.add(`${m[1]}-${n}`);
  }
  for (const m of text.matchAll(ID)) ids.add(m[1]);
  return ids;
}

function checkSpec(root, rel, text, errors) {
  const s = sections(text);
  const draft = /^>\s*\*\*Draft/m.test(text);
  const rules = new Map();
  for (const line of s.rules ?? []) {
    const m = /^\s*[-*]\s+\*\*([A-Z][A-Z0-9]*-\d+)\b/.exec(line);
    if (!m) continue;
    if (rules.has(m[1])) errors.push(`${rel}: rule ${m[1]} is used twice`);
    rules.set(m[1], /\bRetired\b/i.test(line));
  }
  const tests = (s.tests ?? []).join('\n');
  const notCovered = (s['not covered by tests'] ?? []).join('\n');
  const covered = new Set([...idsIn(tests), ...idsIn(notCovered)]);
  for (const [id, retired] of rules) {
    if (!retired && !covered.has(id)) errors.push(`${rel}: ${id} is in neither "Tests" nor "Not covered by tests"`);
  }
  // IDs with this spec's own prefixes must exist; other specs' IDs (cited for context) are fine.
  const prefixes = new Set([...rules.keys()].map((id) => id.split('-')[0]));
  for (const id of covered) {
    if (!rules.has(id) && prefixes.has(id.split('-')[0])) {
      errors.push(`${rel}: ${id} is listed under Tests but there is no such rule`);
    }
  }
  for (const line of s.tests ?? []) {
    const m = /^\s*[-*]\s+`?([^\s:`]+\.[\w]+)`?:\s*(.+)$/.exec(line);
    if (!m) continue;
    const testFile = m[1];
    const body = readText(join(root, testFile));
    if (body == null) {
      if (!draft) errors.push(`${rel}: test file ${testFile} does not exist`);
      continue;
    }
    for (const id of idsIn(m[2])) {
      if (rules.has(id) && !new RegExp(`\\b${id}\\b`).test(body)) errors.push(`${rel}: ${testFile} is listed for ${id} but never names it`);
    }
  }
}
