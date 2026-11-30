import { tokenPrefixes } from '../lib/permissions.mjs';
import { HEADER_HASH } from '../lib/util.mjs';
import { runOut } from './shared.mjs';

const q = (s) => JSON.stringify(s);

const PROFILE = {
  orchestrator: { approval_policy: 'on-request', sandbox_mode: 'workspace-write' },
  implementer: { approval_policy: 'never', sandbox_mode: 'workspace-write' },
  reviewer: { approval_policy: 'never', sandbox_mode: 'read-only' },
  setup: { approval_policy: 'on-request', sandbox_mode: 'workspace-write' },
};

export default {
  id: 'codex',
  folders: ['.codex/'],

  emit(plan, ctx) {
    // Codex reads AGENTS.md itself. It gets a profile per role it plays, the MCP
    // servers, and command rules: "prompt" needs a yes, which an unattended run
    // (approval "never") can't give, so it refuses; "forbidden" is refused always.
    const toml = [HEADER_HASH, ''];
    for (const [name, role] of Object.entries(ctx.roles)) {
      if (role.tool !== 'codex') continue;
      toml.push(`[profiles.${name}]`);
      if (role.model) toml.push(`model = ${q(role.model)}`);
      if (role.effort) toml.push(`model_reasoning_effort = ${q(role.effort)}`);
      for (const [k, v] of Object.entries(PROFILE[name])) toml.push(`${k} = ${q(v)}`);
      toml.push('');
    }
    for (const [name, s] of Object.entries(ctx.mcp)) {
      toml.push(`[mcp_servers.${name}]`, `command = ${q(s.command[0])}`, `args = [${s.command.slice(1).map(q).join(', ')}]`);
      if (s.env) toml.push(`env = { ${Object.entries(s.env).map(([k, v]) => `${k} = ${q(v)}`).join(', ')} }`);
      toml.push('');
    }
    if (toml.length > 2) plan.generated('.codex/config.toml', `${toml.join('\n').trimEnd()}\n`);

    const forbidden = tokenPrefixes(ctx.permissions.interactive.deny);
    const prompt = tokenPrefixes([...ctx.permissions.interactive.ask, ...ctx.permissions.unattended.deny]);
    const seen = new Set();
    const rules = [HEADER_HASH, ''];
    const add = (tokens, decision) => {
      const k = tokens.join(' ');
      if (seen.has(k)) return;
      seen.add(k);
      rules.push(`prefix_rule(pattern = [${tokens.map(q).join(', ')}], decision = ${q(decision)})`);
    };
    forbidden.ok.forEach((t) => add(t, 'forbidden'));
    prompt.ok.forEach((t) => add(t, 'prompt'));
    const skipped = [...new Set([...forbidden.skipped, ...prompt.skipped])];
    if (skipped.length) {
      rules.push('', '# Not expressible as a word prefix, so not enforced here:', ...skipped.map((s) => `#   ${s}`));
    }
    plan.generated('.codex/rules/baton.rules', `${rules.join('\n')}\n`);
  },

  interactive({ model, effort, prompt }) {
    return { argv: ['codex', ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : []), prompt], verified: false };
  },

  headless(ctx, { role, model, effort, prompt }) {
    const json = role === 'implementer';
    const sandbox = role === 'reviewer' ? 'read-only' : 'workspace-write';
    const opts = [model ? `-m ${model}` : '', effort ? `-c model_reasoning_effort=${effort}` : '', `-s ${sandbox}`, json ? '--json' : ''].filter(Boolean).join(' ');
    const out = json ? `> ${runOut(ctx, role, 'jsonl')} 2> ${runOut(ctx, role, 'log')}` : `> ${runOut(ctx, role, 'md')}`;
    return {
      first: `codex exec ${opts} "${prompt}" ${out}`,
      resume: json ? `codex exec resume <session id> ${opts} "${prompt}" ${out}` : null,
      session: 'Codex prints it when it starts (also under `~/.codex/sessions/`)',
      denyFile: '.codex/rules/baton.rules',
      notes: [
        'Codex loads `.codex/` from a project only once you have marked the project trusted.',
        'Command rules match whole words, so a pattern like `npm run db:*` can\'t be expressed; the rules file lists any it skipped. Cover those with the sandbox, or leave Codex out of unattended work.',
        'Codex has no rule for reading files, so `read:` rules (such as `.env*`) are not enforced for it.',
      ],
      process: 'codex',
      models: '`codex --help`, or the model list in your Codex account.',
      verified: false,
    };
  },
};
