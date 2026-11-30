/**
 * One permission language in baton.json, translated for each tool.
 *
 * A rule is "shell:<pattern>", "read:<glob>" or "edit:<glob>"; a bare string is a
 * shell rule. Shell patterns are globs on the command line: "git push*",
 * "*prisma migrate*" (anywhere in the line), "npm run db:*".
 */
export function parseRule(rule) {
  const m = /^(shell|read|edit):(.*)$/s.exec(rule);
  return m ? { kind: m[1], pattern: m[2].trim() } : { kind: 'shell', pattern: rule.trim() };
}

/**
 * The command prefixes a shell pattern stands for, for tools that match on a prefix.
 * "*prisma migrate*" → ["prisma migrate", "npx prisma migrate"]. `partial` is true
 * when the last word is cut ("npm run db:"), which word-based matchers can't express.
 * Returns null for a pattern with a wildcard in the middle.
 */
export function shellPrefixes(pattern) {
  let p = pattern.trim();
  const leading = p.startsWith('*');
  p = p.replace(/^\*+\s*/, '');
  const trailing = /\*$/.test(p);
  p = p.replace(/\s*\*+$/, '').trim();
  if (!p || p.includes('*')) return null;
  return {
    bases: leading ? [p, `npx ${p}`] : [p],
    trailing,
    partial: trailing && /[^A-Za-z0-9]$/.test(p),
  };
}

const unique = (xs) => [...new Set(xs)];

export function split(rules) {
  const out = { shell: [], read: [], edit: [] };
  for (const r of rules) {
    const { kind, pattern } = parseRule(r);
    out[kind].push(pattern);
  }
  return out;
}

/** Claude Code: Bash(prefix:*), Read(./glob), Edit(./glob). */
export function claudeRules(rules) {
  const { shell, read, edit } = split(rules);
  const out = [];
  for (const s of shell) {
    const pre = shellPrefixes(s);
    if (!pre) out.push(`Bash(${s})`);
    else for (const b of pre.bases) out.push(pre.trailing ? `Bash(${b.replace(/:$/, '')}:*)` : `Bash(${b})`);
  }
  const path = (g) => (g.startsWith('**/') ? [`./${g.slice(3)}`, `./${g}`] : [`./${g.replace(/^\.\//, '')}`]);
  for (const g of read) out.push(...path(g).map((x) => `Read(${x})`));
  for (const g of edit) out.push(...path(g).map((x) => `Edit(${x})`));
  return unique(out);
}

/** OpenCode: [{ action, resource, effect }], patterns as written. */
export function opencodeRules(rules, effect) {
  return rules.map((r) => {
    const { kind, pattern } = parseRule(r);
    return { action: kind, resource: pattern, effect };
  });
}

/** Word-prefix tools (Codex rules): [["git","push"], …], plus the patterns they can't take. */
export function tokenPrefixes(rules) {
  const ok = [];
  const skipped = [];
  for (const s of split(rules).shell) {
    const pre = shellPrefixes(s);
    if (!pre || pre.partial) skipped.push(s);
    else for (const b of pre.bases) ok.push(b.split(/\s+/));
  }
  return { ok, skipped };
}

/** String-prefix tools (Gemini CLI, Cursor CLI, Copilot CLI): ["git push", …]. */
export function stringPrefixes(rules) {
  const ok = [];
  const skipped = [];
  for (const s of split(rules).shell) {
    const pre = shellPrefixes(s);
    if (!pre) skipped.push(s);
    else ok.push(...pre.bases);
  }
  return { ok: unique(ok), skipped };
}

/** Commands only the human runs: never allowed for agents. */
export const HUMAN_COMMANDS = ['dev'];

/** Allow rules for the project's own commands, so an unattended run can call them. */
export function commandRules(commands) {
  return unique(
    Object.entries(commands)
      .filter(([k, v]) => v && !HUMAN_COMMANDS.includes(k))
      .map(([, v]) => v)
      .map((c) => `shell:${c.replace(/\s*\{spec\}.*$/, '').trim()}*`),
  );
}
