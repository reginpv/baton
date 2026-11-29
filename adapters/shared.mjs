import { HAS_AGENTS } from '../lib/config.mjs';

/** Canonical bodies write $ARGS$ where the user's text goes; each tool has its own token. */
export const withArgs = (body, token) => body.replaceAll('$ARGS$', token).trim();

/**
 * The agent files a tool gets. The reviewer, and any project role, is a subagent
 * everywhere agents exist. The implementer is one only in SUBAGENT mode, on its own
 * tool. The orchestrator is a primary agent only in OpenCode; elsewhere it's the main
 * session, started with /orchestrate.
 */
export function agentRolesFor(ctx, tool) {
  if (!HAS_AGENTS.includes(tool)) return [];
  const out = [];
  for (const r of ctx.roleDefs) {
    const role = ctx.roles[r.name];
    const model = role && role.tool === tool ? role.model || undefined : undefined;
    if (r.name === 'orchestrator') {
      if (tool === 'opencode' && role.tool === 'opencode') out.push({ ...r, mode: 'primary', model });
      continue;
    }
    if (r.name === 'implementer') {
      if (role.mode === 'subagent' && role.tool === tool) out.push({ ...r, mode: 'subagent', model });
      continue;
    }
    out.push({ ...r, mode: 'subagent', model });
  }
  return out;
}

/** A path from the repository root as an absolute path in Git Bash, macOS and Linux shells alike. */
export const absPath = (rel) => `"$(pwd -W 2>/dev/null || pwd)/${rel}"`;

export function implementerPrompt(ctx) {
  const h = ctx.handover.dir;
  return `Read AGENTS.md, ${h}/README.md, ${h}/STATUS.md and ${h}/<step>/<brief>, and do step <step> as that brief says. Write ${h}/<step>/report.md and stop.`;
}

export function reviewerPrompt(ctx) {
  return `Read AGENTS.md and REVIEW.md. Review branch <branch> against <base> as REVIEW.md says; the step's brief is ${ctx.handover.dir}/<step>/brief.md. Edit nothing. Print your findings, most serious first, and stop.`;
}

/** Where a headless run's output goes, per step and round. */
export const runOut = (ctx, role, ext) => `${ctx.handover.dir}/<step>/${role}-<round>.${ext}`;
