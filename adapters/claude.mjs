import { claudeRules, commandRules } from '../lib/permissions.mjs';
import { HEADER_MD, frontmatter, mapValues } from '../lib/util.mjs';
import { absPath, agentRolesFor, runOut, withArgs } from './shared.mjs';

export default {
  id: 'claude',
  folders: ['CLAUDE.md', '.claude/', '.mcp.json'],

  emit(plan, ctx) {
    plan.ensureLine('CLAUDE.md', '@AGENTS.md');

    for (const r of agentRolesFor(ctx, 'claude')) {
      const fm = frontmatter({
        name: r.name,
        description: r.description,
        tools: r.readOnly ? 'Read, Grep, Glob, Bash' : undefined,
        model: r.model,
      });
      plan.generated(`.claude/agents/${r.name}.md`, `${fm}\n${HEADER_MD}\n\n${r.body.trim()}\n`);
    }

    for (const c of ctx.commandDefs) {
      const role = c.role && ctx.roles[c.role].tool === 'claude' ? ctx.roles[c.role] : null;
      const fm = frontmatter({ description: c.description, 'argument-hint': c.argumentHint, model: role?.model || undefined });
      plan.generated(`.claude/commands/${c.name}.md`, `${fm}\n${HEADER_MD}\n\n${withArgs(c.body, '$ARGUMENTS')}\n`);
    }

    const p = ctx.permissions.interactive;
    plan.json('.claude/settings.json', {
      arrays: {
        'permissions.allow': { items: claudeRules([...commandRules(ctx.commands), ...p.allow]) },
        'permissions.ask': { items: claudeRules(p.ask) },
        'permissions.deny': { items: claudeRules(p.deny) },
      },
    });

    plan.json('.mcp.json', {
      maps: {
        mcpServers: mapValues(ctx.mcp, (s) => ({
          command: s.command[0],
          args: s.command.slice(1),
          ...(s.env ? { env: s.env } : {}),
        })),
      },
    });

    if (ctx.headlessTools.includes('claude')) {
      const u = ctx.permissions.unattended;
      plan.generated(
        `${ctx.handover.dir}/claude.drive.json`,
        `${JSON.stringify(
          {
            permissions: {
              allow: claudeRules([...commandRules(ctx.commands), ...u.allow]),
              deny: claudeRules(u.deny),
            },
          },
          null,
          2,
        )}\n`,
      );
    }
  },

  interactive({ model, effort, prompt }) {
    return { argv: ['claude', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), prompt], verified: true };
  },

  headless(ctx, { role, model, effort, prompt }) {
    const file = `${ctx.handover.dir}/claude.drive.json`;
    const json = role === 'implementer';
    const base = [
      'claude -p',
      `"${prompt}"`,
      model ? `--model ${model}` : '',
      effort ? `--effort ${effort}` : '',
      `--settings ${absPath(file)}`,
      '--setting-sources user',
      `--permission-mode ${role === 'implementer' ? 'acceptEdits' : 'default'}`,
      `--output-format ${json ? 'json' : 'text'}`,
    ]
      .filter(Boolean)
      .join(' ');
    const out = json ? `> ${runOut(ctx, role, 'json')}` : `> ${runOut(ctx, role, 'md')}`;
    return {
      first: `${base} ${out}`,
      resume: json ? `${base.replace('claude -p', 'claude -p --resume <session id>')} ${out}` : null,
      session: 'the `session_id` field in the JSON of the first run',
      denyFile: file,
      notes: [
        '`--setting-sources user` keeps the repository\'s own `.claude/settings.json` out, so its "ask" rules can\'t widen what the run may do; the drive file\'s rules are the whole list.',
        'In `-p` mode anything not allowed is refused, as nobody is there to approve it. The drive file allows the project\'s commands and `permissions.unattended.allow`. Add to that list in the config, not to the file.',
      ],
      process: 'claude',
      models: '`claude --help` names the aliases (`opus`, `sonnet`, `haiku`); a full model ID works too.',
      verified: false,
    };
  },
};
