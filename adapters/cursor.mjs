import { split, stringPrefixes } from '../lib/permissions.mjs';
import { HEADER_MD, frontmatter, mapValues } from '../lib/util.mjs';
import { runOut, withArgs } from './shared.mjs';

export default {
  id: 'cursor',
  folders: ['.cursor/'],

  emit(plan, ctx) {
    plan.generated(
      '.cursor/rules/baton.mdc',
      `${frontmatter({ description: 'The project harness: read AGENTS.md first', alwaysApply: true })}\n${HEADER_MD}\n\nRead and follow [AGENTS.md](../../AGENTS.md) at the repository root before any change. It holds this project's commands, rules and procedures, and links [REVIEW.md](../../REVIEW.md) and [${ctx.docs.dir}/README.md](../../${ctx.docs.dir}/README.md).\n`,
    );

    for (const c of ctx.commandDefs) {
      plan.generated(`.cursor/commands/${c.name}.md`, `${HEADER_MD}\n\n${withArgs(c.body, 'the text after the command')}\n`);
    }

    // Cursor's CLI has allow and deny, no ask: the unattended deny list applies everywhere.
    const deny = ctx.permissions.unattended.deny;
    plan.json('.cursor/cli.json', {
      arrays: {
        'permissions.deny': {
          items: [...stringPrefixes(deny).ok.map((s) => `Shell(${s})`), ...split(deny).read.map((g) => `Read(${g})`)],
        },
      },
    });

    plan.json('.cursor/mcp.json', {
      maps: {
        mcpServers: mapValues(ctx.mcp, (s) => ({
          command: s.command[0],
          args: s.command.slice(1),
          ...(s.env ? { env: s.env } : {}),
        })),
      },
    });
  },

  interactive({ model, prompt }) {
    return { argv: ['cursor-agent', ...(model ? ['-m', model] : []), prompt], verified: false };
  },

  headless(ctx, { role, model, prompt }) {
    const json = role === 'implementer';
    const opts = [model ? `-m ${model}` : '', role === 'implementer' ? '--force' : '', `--output-format ${json ? 'json' : 'text'}`]
      .filter(Boolean)
      .join(' ');
    const out = `> ${runOut(ctx, role, json ? 'json' : 'md')}`;
    return {
      first: `cursor-agent -p ${opts} "${prompt}" ${out}`,
      resume: json ? `cursor-agent -p --resume <chat id> ${opts} "${prompt}" ${out}` : null,
      session: 'the chat id in the JSON of the first run',
      denyFile: '.cursor/cli.json',
      notes: [
        '`--force` approves every command that `.cursor/cli.json` doesn\'t deny.',
        'The deny list sits in the project config, so it applies to interactive Cursor sessions too.',
      ],
      process: 'cursor-agent',
      models: '`cursor-agent --list-models`, or the model picker in Cursor.',
      verified: false,
    };
  },
};
