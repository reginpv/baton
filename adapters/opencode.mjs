import { opencodeRules } from '../lib/permissions.mjs';
import { HEADER_MD, frontmatter, mapValues } from '../lib/util.mjs';
import { absPath, agentRolesFor, runOut, withArgs } from './shared.mjs';

/** OpenCode takes a reasoning effort as the model's variant: provider/model#high. */
const withVariant = (model, effort) => (effort && !model.includes('#') ? `${model}#${effort}` : model);

const SCHEMA = 'https://opencode.ai/config.json';

export default {
  id: 'opencode',
  folders: ['opencode.json', '.opencode/'],

  emit(plan, ctx) {
    for (const r of agentRolesFor(ctx, 'opencode')) {
      const extra = r.readOnly ? 'permissions:\n  - action: edit\n    resource: "*"\n    effect: deny' : '';
      const fm = frontmatter({ description: r.description, mode: r.mode, model: r.model }, extra);
      plan.generated(`.opencode/agents/${r.name}.md`, `${fm}\n${HEADER_MD}\n\n${r.body.trim()}\n`);
    }

    for (const c of ctx.commandDefs) {
      const role = c.role && ctx.roles[c.role].tool === 'opencode' ? ctx.roles[c.role] : null;
      const fm = frontmatter({ description: c.description, model: role?.model ? withVariant(role.model, role.effort) : undefined });
      plan.generated(`.opencode/commands/${c.name}.md`, `${fm}\n${HEADER_MD}\n\n${withArgs(c.body, '$ARGUMENTS')}\n`);
    }

    const p = ctx.permissions.interactive;
    plan.json('opencode.json', {
      defaults: { $schema: SCHEMA },
      arrays: {
        permissions: {
          items: [...opencodeRules(p.allow, 'allow'), ...opencodeRules(p.ask, 'ask'), ...opencodeRules(p.deny, 'deny')],
          key: (x) => `${x.action} ${x.resource}`,
        },
      },
      maps: {
        'mcp.servers': mapValues(ctx.mcp, (s) => ({
          type: 'local',
          command: s.command,
          enabled: true,
          ...(s.env ? { environment: s.env } : {}),
        })),
      },
    });

    if (ctx.headlessTools.includes('opencode')) {
      plan.generated(
        `${ctx.handover.dir}/opencode.drive.json`,
        `${JSON.stringify({ $schema: SCHEMA, permissions: opencodeRules(ctx.permissions.unattended.deny, 'deny') }, null, '\t')}\n`,
      );
    }
  },

  interactive({ model, effort, prompt }) {
    return { argv: ['opencode', ...(model ? ['--model', withVariant(model, effort)] : []), '--prompt', prompt], verified: true };
  },

  headless(ctx, { role, model, effort, prompt }) {
    const file = `${ctx.handover.dir}/opencode.drive.json`;
    const env = `OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_CONFIG=${absPath(file)}`;
    const run = (session) =>
      [
        env,
        'opencode run --standalone --print-logs --log-level info',
        model ? `-m ${withVariant(model, effort)}` : '',
        '--auto --format json',
        session ? '-s <session id>' : '',
        `"${prompt}"`,
        `> ${runOut(ctx, role, 'jsonl')} 2> ${runOut(ctx, role, 'log')}`,
      ]
        .filter(Boolean)
        .join(' ');
    return {
      first: run(false),
      resume: run(true),
      session: 'read it from the log of the first run, which leaves `-s` out',
      denyFile: file,
      notes: [
        "`--standalone`: without it, `opencode run` hands the work to OpenCode's background service, which never sees the environment variables.",
        "`OPENCODE_DISABLE_PROJECT_CONFIG`: without it, the repository's `opencode.json` wins over the drive file, and its \"ask\" rules are approved by `--auto`.",
        "`OPENCODE_CONFIG`: the drive file's absolute path.",
        '`--auto` approves every action that isn\'t denied, so the drive file lists what only the human does. A denied command inside a chain (`a && b`) refuses the whole chain.',
        'Start every prompt with "Read AGENTS.md": the repository\'s config is skipped.',
      ],
      process: 'opencode',
      models: '`opencode models` lists them as `provider/model`.',
      verified: 'This command shape was tested end to end: a push to a remote that doesn\'t exist was refused only with all three settings explained below the commands.',
    };
  },
};
