import { split, stringPrefixes } from '../lib/permissions.mjs';
import { HEADER_HASH, mapValues } from '../lib/util.mjs';
import { runOut, withArgs } from './shared.mjs';

export default {
  id: 'gemini',
  folders: ['.gemini/', '.geminiignore'],

  emit(plan, ctx) {
    for (const c of ctx.commandDefs) {
      const body = withArgs(c.body, '{{args}}');
      if (body.includes("'''")) throw new Error(`commands/${c.name}.md: Gemini commands can't contain '''`);
      plan.generated(
        `.gemini/commands/${c.name}.toml`,
        `${HEADER_HASH}\ndescription = ${JSON.stringify(c.description)}\nprompt = '''\n${body}\n'''\n`,
      );
    }

    // Gemini has no ask: the unattended deny list is excluded everywhere.
    const deny = ctx.permissions.unattended.deny;
    plan.json('.gemini/settings.json', {
      defaults: { 'context.fileName': 'AGENTS.md' },
      arrays: { 'tools.exclude': { items: stringPrefixes(deny).ok.map((s) => `run_shell_command(${s})`) } },
      maps: {
        mcpServers: mapValues(ctx.mcp, (s) => ({
          command: s.command[0],
          args: s.command.slice(1),
          ...(s.env ? { env: s.env } : {}),
        })),
      },
    });

    const reads = split(deny).read.map((g) => g.replace(/^\*\*\//, ''));
    plan.block('.geminiignore', 'baton', reads.join('\n'), { style: 'hash', create: reads.length ? '' : null });
  },

  interactive({ model, prompt }) {
    return { argv: ['gemini', ...(model ? ['-m', model] : []), '-i', prompt], verified: false };
  },

  headless(ctx, { role, model, prompt }) {
    const json = role === 'implementer';
    const opts = [model ? `-m ${model}` : '', role === 'implementer' ? '--yolo' : '', `--output-format ${json ? 'json' : 'text'}`]
      .filter(Boolean)
      .join(' ');
    const out = `> ${runOut(ctx, role, json ? 'json' : 'md')}`;
    return {
      first: `gemini ${opts} -p "${prompt}" ${out}`,
      resume: json ? `gemini --resume <session id> ${opts} -p "${prompt}" ${out}` : null,
      session: 'in the JSON of the first run (`gemini --list-sessions` lists them)',
      denyFile: '.gemini/settings.json (tools.exclude) and .geminiignore',
      notes: [
        '`--yolo` approves every tool call that `tools.exclude` doesn\'t remove.',
        'The exclusions sit in the project settings, so they apply to interactive Gemini sessions too. `.geminiignore` keeps the `read:` globs away from its file tools.',
      ],
      process: 'gemini',
      models: '`/model` inside Gemini CLI lists them.',
      verified: false,
    };
  },
};
