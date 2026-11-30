import { spawnSync } from 'node:child_process';
import { ADAPTERS } from '../adapters/index.mjs';
import { EFFORT, HAS_COMMANDS, TOOL_LABEL, loadConfig } from './config.mjs';

/** Quote an argument for the shell only when it needs it. Prompts here hold no quotes. */
const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `"${a.replace(/(["\\$`])/g, '\\$1')}"`);

/** The interactive session that runs /setup, on the setup role's tool, model and effort. */
export function setupSession(root) {
  const config = loadConfig(root);
  const role = config.roles.setup;
  const prompt = HAS_COMMANDS.includes(role.tool) ? '/setup' : 'Follow the Setup procedure in AGENTS.md (Working with agents).';
  const effort = EFFORT[role.tool] ? role.effort : '';
  const { argv, verified } = ADAPTERS[role.tool].interactive({ model: role.model, effort, prompt });
  return {
    tool: TOOL_LABEL[role.tool],
    model: role.model,
    effort,
    ignoredEffort: role.effort && !effort ? role.effort : '',
    verified,
    line: argv.map(quote).join(' '),
  };
}

/** Start the session in the project, attached to this terminal. Returns its exit code. */
export function runSetup(root, session) {
  const r = spawnSync(session.line, { cwd: root, stdio: 'inherit', shell: true });
  if (r.error) throw r.error;
  return r.status ?? 1;
}
