import { stringPrefixes } from '../lib/permissions.mjs';
import { HEADER_MD, frontmatter } from '../lib/util.mjs';
import { runOut, withArgs } from './shared.mjs';

export default {
  id: 'copilot',
  folders: ['.github/copilot-instructions.md', '.github/prompts/'],

  emit(plan, ctx) {
    plan.block(
      '.github/copilot-instructions.md',
      'pointer',
      `Read and follow [AGENTS.md](../AGENTS.md) at the repository root before any change. It holds this project's commands, rules and procedures, and links [REVIEW.md](../REVIEW.md) and [${ctx.docs.dir}/README.md](../${ctx.docs.dir}/README.md).`,
      { create: '' },
    );

    for (const c of ctx.commandDefs) {
      const fm = frontmatter({ description: c.description, agent: 'agent' });
      plan.generated(`.github/prompts/${c.name}.prompt.md`, `${fm}\n${HEADER_MD}\n\n${withArgs(c.body, '${input:args}')}\n`);
    }
  },

  interactive({ model, prompt }) {
    return { argv: ['copilot', ...(model ? ['--model', model] : []), '-i', prompt], verified: false };
  },

  headless(ctx, { role, model, prompt }) {
    const json = role === 'implementer';
    const deny = stringPrefixes(ctx.permissions.unattended.deny).ok.map((s) => `--deny-tool 'shell(${s})'`);
    const opts = [model ? `--model ${model}` : '', '--allow-all-tools', ...deny].filter(Boolean).join(' ');
    const out = `> ${runOut(ctx, role, json ? 'log' : 'md')}`;
    return {
      first: `copilot -p "${prompt}" ${opts} ${out}`,
      resume: json ? `copilot --resume <session id> -p "${prompt}" ${opts} ${out}` : null,
      session: 'Copilot CLI prints it (`copilot --resume` with no id lists them)',
      denyFile: null,
      notes: [
        'Copilot CLI takes its deny rules as flags, so they are part of the command above, not a file.',
        'It has no rule for reading files, so `read:` rules (such as `.env*`) are not enforced for it.',
      ],
      process: 'copilot',
      models: '`/model` inside Copilot CLI lists them.',
      verified: false,
    };
  },
};
