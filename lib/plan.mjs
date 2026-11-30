import { existsSync, mkdirSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { blockText, findBlock, findSection } from './render.mjs';
import { detectIndent, getPath, isObj, norm, readText, setPath, sha } from './util.mjs';

export const STATE_FILE = '.baton/state.json';

/**
 * Collects every change a sync wants in memory, then writes them in one go (or
 * only reports them, for --dry-run and `check`). Four ways to own a file:
 *
 * - generated: baton owns the whole file. It is rewritten each sync, deleted when no
 *   longer produced, and never replaces a file baton didn't write without --adopt.
 * - seed: written once when missing, then the project's own.
 * - block: only the text between baton:begin/end markers is baton's. A block edited by
 *   hand since the last sync is still replaced, but the file is backed up first.
 * - json: only the array entries and map keys baton added are baton's.
 *
 * .baton/state.json records what baton wrote, so it can tell its own files and
 * entries from the project's.
 */
export class Plan {
  constructor(root, { dryRun = false, adopt = false } = {}) {
    this.root = root;
    this.dryRun = dryRun;
    this.adopt = adopt;
    this.files = new Map();
    const raw = readText(join(root, STATE_FILE));
    this.state = raw ? JSON.parse(raw) : {};
    this.state.generated ??= {};
    this.state.json ??= {};
    this.state.blocks ??= {};
    this.next = { generated: {}, json: {}, blocks: {} };
    this.notes = [];
    this.stamp = new Date().toISOString().replace(/[:.]/g, '-');
  }

  file(rel) {
    if (!this.files.has(rel)) {
      const raw = readText(join(this.root, rel));
      const t = norm(raw);
      // Keep a file's own line endings, so a CRLF checkout doesn't get a whole-file diff.
      const eol = raw?.includes('\r\n') ? '\r\n' : '\n';
      this.files.set(rel, { original: t, current: t, backup: false, eol, raw });
    }
    return this.files.get(rel);
  }

  warn(path, msg) {
    this.notes.push({ level: 'warn', path, msg });
  }

  info(path, msg) {
    this.notes.push({ level: 'info', path, msg });
  }

  generated(rel, content) {
    const f = this.file(rel);
    const owned = this.state.generated[rel];
    if (f.current === content) {
      this.next.generated[rel] = sha(content);
      return;
    }
    if (f.current == null) {
      f.current = content;
    } else if (owned && sha(f.current) === owned) {
      f.current = content;
    } else if (owned) {
      f.backup = true;
      f.current = content;
      this.warn(rel, 'was edited by hand since the last sync: overwritten, the old copy is in the backup');
    } else if (this.adopt) {
      f.backup = true;
      f.current = content;
      this.info(rel, 'adopted: now generated (the old copy is in the backup)');
    } else {
      this.warn(rel, 'exists and baton did not write it: left alone (run with --adopt to replace it, keeping a backup)');
      return;
    }
    this.next.generated[rel] = sha(content);
  }

  seed(rel, content) {
    const f = this.file(rel);
    if (f.current == null) f.current = content;
  }

  /** Make sure the file contains `line`: create it, or put the line at the top. */
  ensureLine(rel, line) {
    const f = this.file(rel);
    if (f.current == null) f.current = `${line}\n`;
    else if (!f.current.split('\n').some((l) => l.trim() === line)) f.current = `${line}\n\n${f.current}`;
  }

  /**
   * Replace the block's markers' contents. With no markers yet: create the file when
   * `create` is set, take over `conflictHeading`'s section with --adopt, put the block
   * under the title with --adopt (`insertAfterTitle`), or append. `adoptSection` is a
   * markdown section (heading first) added right after an inserted block when the file
   * has no section with that heading, so text the block points to exists.
   */
  block(rel, id, body, { style = 'html', create = null, conflictHeading = null, insertAfterTitle = false, adoptSection = null, onlyIfPresent = false } = {}) {
    const f = this.file(rel);
    const wanted = blockText(id, body, style);
    if (f.current == null) {
      if (create == null) return;
      f.current = create;
    }
    const found = findBlock(f.current, id, style);
    if (found) {
      const had = f.current.slice(found.start, found.end);
      const last = this.state.blocks[rel]?.[id];
      // Only a block that was on disk counts: a file seeded in this sync has empty markers.
      if (last && had !== wanted && sha(had) !== last && f.original?.includes(had)) {
        f.backup = true;
        const where = id.startsWith('stack-') ? ', under "Project rules"' : '';
        this.warn(rel, `the ${id} block was edited by hand since the last sync: ${this.dryRun ? 'sync would replace it' : 'replaced'} with baton's text (${this.dryRun ? 'it would back up' : 'backed up'} the old file to .baton/backup/${this.stamp}/). Move the change outside the markers${where}`);
      }
      this.recordBlock(rel, id, wanted);
      f.current = f.current.slice(0, found.start) + wanted + f.current.slice(found.end);
      return;
    }
    if (onlyIfPresent) return;
    const section = conflictHeading ? findSection(f.current, conflictHeading) : null;
    if (section) {
      if (!this.adopt) {
        this.warn(
          rel,
          `already has a "${conflictHeading}" section: left alone (run with --adopt to replace that section with the managed one, keeping a backup)`,
        );
        return;
      }
      f.backup = true;
      f.current = `${f.current.slice(0, section.start)}${wanted}\n\n${f.current.slice(section.end)}`.replace(/\n{3,}/g, '\n\n');
      this.recordBlock(rel, id, wanted);
      this.info(rel, `adopted: its "${conflictHeading}" section is now managed (the old copy is in the backup)`);
      return;
    }
    if (insertAfterTitle) {
      if (!this.adopt) {
        this.warn(rel, `has no baton:begin ${id} block: left alone (run with --adopt to add baton's rules under the title, keeping a backup, then remove what they repeat)`);
        return;
      }
      const title = /^# .*$/m.exec(f.current);
      const at = title ? title.index + title[0].length : 0;
      const heading = adoptSection?.split('\n')[0];
      const extra = heading && !findSection(f.current, heading) ? `${adoptSection.trim()}\n\n` : '';
      f.backup = true;
      f.current = `${f.current.slice(0, at)}\n\n${wanted}\n\n${extra}${f.current.slice(at).replace(/^\n+/, '')}`.replace(/^\n+/, '');
      this.recordBlock(rel, id, wanted);
      this.info(rel, `adopted: baton's rules are now under the title${extra ? `, followed by an empty "${heading.replace(/^#+ /, '')}" section for this project's own` : ''} (the old copy is in the backup)`);
      return;
    }
    f.current = f.current.trim() ? `${f.current.trimEnd()}\n\n${wanted}\n` : `${wanted}\n`;
    this.recordBlock(rel, id, wanted);
  }

  /** Remember the block as written, to tell a later edit by hand from baton's own text. */
  recordBlock(rel, id, text) {
    (this.next.blocks[rel] ??= {})[id] = sha(text);
  }

  /**
   * Merge into a JSON file. `arrays`: { 'dot.path': { items, key? } }, `maps`:
   * { 'dot.path': { name: value } }, `defaults`: { 'dot.path': value } set only when absent.
   * Entries baton added last time and no longer wants are removed; the project's own stay.
   */
  json(rel, { arrays = {}, maps = {}, defaults = {}, indent = null, release = false } = {}) {
    const f = this.file(rel);
    let obj = {};
    if (f.current != null) {
      try {
        obj = JSON.parse(f.current);
      } catch {
        this.warn(rel, 'is not plain JSON (comments?): left alone; add its entries by hand');
        return;
      }
    }
    const prevState = this.state.json[rel] ?? {};
    const prev = prevState.entries ?? {};
    const contrib = {};
    const defKey = (x) => (typeof x === 'string' ? x : JSON.stringify(x));
    for (const [p, v] of Object.entries(defaults)) if (getPath(obj, p) === undefined) setPath(obj, p, v);
    for (const [p, { items, key = defKey }] of Object.entries(arrays)) {
      const had = getPath(obj, p);
      let arr = Array.isArray(had) ? [...had] : [];
      const newKeys = items.map(key);
      const prevKeys = prev[p]?.keys ?? [];
      arr = arr.filter((x) => !(prevKeys.includes(key(x)) && !newKeys.includes(key(x))));
      for (const it of items) {
        const i = arr.findIndex((x) => key(x) === key(it));
        if (i >= 0) arr[i] = it;
        else arr.push(it);
      }
      if (arr.length || had !== undefined) setPath(obj, p, arr);
      if (newKeys.length) contrib[p] = { type: 'array', keys: newKeys };
    }
    for (const [p, entries] of Object.entries(maps)) {
      const had = getPath(obj, p);
      const m = isObj(had) ? { ...had } : {};
      const newKeys = Object.keys(entries);
      for (const k of prev[p]?.keys ?? []) if (!newKeys.includes(k)) delete m[k];
      Object.assign(m, entries);
      if (Object.keys(m).length || had !== undefined) setPath(obj, p, m);
      if (newKeys.length) contrib[p] = { type: 'map', keys: newKeys };
    }
    const created = prevState.created ?? f.original == null;
    if (!release && (Object.keys(contrib).length || Object.keys(defaults).length)) {
      this.next.json[rel] = { created, defaults: Object.keys(defaults), entries: contrib };
    }
    if (f.current == null && Object.keys(obj).length === 0) return;
    // Released (its tool was dropped): a file baton created that now holds nothing of the project's goes.
    if (release && created && isHollow(obj, prevState.defaults ?? [])) {
      if (f.original != null) f.current = null;
      return;
    }
    if (f.original != null) {
      try {
        if (JSON.stringify(JSON.parse(f.original)) === JSON.stringify(obj)) return;
      } catch {}
    }
    f.current = `${JSON.stringify(obj, null, indent ?? detectIndent(f.current) ?? 2)}\n`;
  }

  /** Undo the JSON contributions of files this sync no longer touches (a harness was removed). */
  releaseJson() {
    for (const [rel, prev] of Object.entries(this.state.json)) {
      if (rel in this.next.json || this.files.has(rel)) continue;
      const arrays = {};
      const maps = {};
      for (const [p, c] of Object.entries(prev.entries ?? {})) {
        if (c.type === 'map') maps[p] = {};
        else arrays[p] = { items: [] };
      }
      if (existsSync(join(this.root, rel))) this.json(rel, { arrays, maps, release: true });
    }
  }

  apply() {
    this.releaseJson();
    const changes = [];
    for (const [rel, f] of this.files) {
      if (f.current === f.original) continue;
      changes.push({ rel, action: f.original == null ? 'create' : f.current == null ? 'delete' : 'update', f });
    }
    for (const [rel, h] of Object.entries(this.state.generated)) {
      if (rel in this.next.generated || this.files.has(rel)) continue;
      const t = readText(join(this.root, rel));
      if (t == null) continue;
      if (sha(t) === h) changes.push({ rel, action: 'delete' });
      else {
        this.warn(rel, 'is no longer generated but was edited by hand: left alone');
        this.next.generated[rel] = h;
      }
    }
    if (!this.dryRun) {
      for (const c of changes) {
        const abs = join(this.root, c.rel);
        if (c.action === 'delete') {
          rmSync(abs);
          pruneEmptyDirs(this.root, dirname(abs));
          continue;
        }
        if (c.f.backup && c.f.raw != null) {
          const b = join(this.root, '.baton', 'backup', this.stamp, c.rel);
          mkdirSync(dirname(b), { recursive: true });
          writeFileSync(b, c.f.raw);
        }
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, c.f.eol === '\n' ? c.f.current : c.f.current.replace(/\n/g, c.f.eol));
      }
      const state = { note: 'Written by baton sync: what it generated, so it can tell its files from yours.', ...this.next };
      const statePath = join(this.root, STATE_FILE);
      const text = `${JSON.stringify(state, null, 2)}\n`;
      if (norm(readText(statePath)) !== text) {
        mkdirSync(dirname(statePath), { recursive: true });
        writeFileSync(statePath, text);
      }
    }
    return { changes, notes: this.notes };
  }
}

/** Only empty lists and maps (and the given default paths) left. */
function isHollow(obj, defaults, prefix = '') {
  return Object.entries(obj).every(([k, v]) => {
    const p = prefix ? `${prefix}.${k}` : k;
    if (defaults.includes(p)) return true;
    if (Array.isArray(v)) return v.length === 0;
    if (isObj(v)) return isHollow(v, defaults, p);
    return false;
  });
}

function pruneEmptyDirs(root, dir) {
  while (dir.startsWith(root) && dir !== root) {
    try {
      if (readdirSync(dir).length) return;
      rmdirSync(dir);
    } catch {
      return;
    }
    dir = dirname(dir);
  }
}
