import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { UserError, readText } from './util.mjs';

/** Every `baton db` run is appended here, one JSON object per line. Kept out of git. */
export const AUDIT_LOG = '.baton/db-audit.log';

const MAX_ROWS = 200;

/**
 * The value of `name` in a dotenv file's text, or undefined. Handles `export`, quotes and
 * trailing comments; doesn't expand `${VAR}`.
 */
export function envValue(text, name) {
  let found;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/.exec(line);
    if (!m || m[1] !== name) continue;
    let v = m[2].trim();
    const q = /^(["'`])([\s\S]*)\1/.exec(v);
    if (q) v = q[1] === '"' ? q[2].replace(/\\n/g, '\n') : q[2];
    else v = v.replace(/\s+#.*$/, '');
    found = v;
  }
  return found;
}

/** host:port/database, for the log and the output. Never the user or the password. */
export function dbTarget(url) {
  try {
    const u = new URL(url);
    return `${u.hostname || 'localhost'}${u.port ? `:${u.port}` : ''}${u.pathname || ''}`;
  } catch {
    return '(unreadable URL)';
  }
}

/**
 * Whether a URL's host is this machine: localhost, a loopback address, a Unix socket, or
 * Docker's name for the host. A Docker container's published port is one of these.
 */
export function isLocalHost(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const socket = u.searchParams.get('host');
  if (socket?.startsWith('/')) return true;
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return h === '' || h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '::1' || h === 'host.docker.internal';
}

/** The connection URL from the config's env file, else the environment. Never printed. */
function connection(root, config) {
  const { envFile, urlVar } = config.db;
  const fromFile = envFile ? envValue(readText(join(root, envFile)), urlVar) : undefined;
  const url = fromFile || process.env[urlVar];
  if (!url) {
    throw new UserError(`${urlVar} is not set in ${envFile || 'the environment'}. Set db.envFile and db.urlVar in baton.json.`);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new UserError(`${urlVar} in ${envFile} is not a valid URL`);
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new UserError(`${urlVar} is not a Postgres URL: baton db works with Postgres only`);
  // Prisma's ?schema= is the search path; pg doesn't know it.
  const schema = parsed.searchParams.get('schema');
  parsed.searchParams.delete('schema');
  for (const p of ['connection_limit', 'pool_timeout', 'pgbouncer', 'socket_timeout', 'connect_timeout']) parsed.searchParams.delete(p);
  return { url: parsed.toString(), schema, target: dbTarget(url), local: isLocalHost(url) };
}

/** The project's own `pg`, resolved from its root. */
export function loadPg(root) {
  try {
    return createRequire(join(root, 'package.json'))('pg');
  } catch {
    return null;
  }
}

function branch(root) {
  return /^ref: refs\/heads\/(.+)$/m.exec(readText(join(root, '.git', 'HEAD')) ?? '')?.[1]?.trim() ?? null;
}

function audit(root, entry) {
  const file = join(root, AUDIT_LOG);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

/** One line, from the message only: an error's other fields can hold the connection URL. A refused connection is an AggregateError with no message of its own. */
export function errorText(e) {
  const msg = e?.message || e?.errors?.[0]?.message || e?.code || String(e);
  return String(msg).split('\n')[0];
}

const cell = (v) => (Buffer.isBuffer(v) ? `<${v.length} bytes>` : typeof v === 'bigint' ? String(v) : v);

/**
 * Run one SQL statement. `read` runs it in a read-only transaction that is always rolled
 * back; `write` commits. Both use the extended protocol, which takes one statement only,
 * so a `COMMIT; DELETE …` can't slip out of the read-only transaction.
 */
export async function runSql(root, config, { mode, sql }) {
  if (typeof sql !== 'string' || !sql.trim()) throw new UserError(`baton db ${mode}: give the SQL as one quoted argument`);
  const { url, schema, target, local } = connection(root, config);

  const entry = { at: new Date().toISOString(), mode, target, branch: branch(root), sql: sql.trim() };
  if (mode === 'write' && !local && !config.db.allowRemoteWrites) {
    entry.ok = false;
    entry.error = 'refused: not a database on this machine';
    entry.ms = 0;
    audit(root, entry);
    throw new UserError(
      `baton db write only changes a database on this machine, and ${target} isn't one. Point ${config.db.envFile || config.db.urlVar} at the local database, or set db.allowRemoteWrites to true in baton.json if you mean to write there.`,
    );
  }
  const pg = loadPg(root);
  if (!pg) throw new UserError('baton db needs the `pg` package in this project: npm i -D pg');
  const started = Date.now();
  const client = new pg.Client({ connectionString: url, application_name: `baton db ${mode}` });
  let result;
  try {
    await client.connect();
    if (schema) await client.query(`SET search_path TO "${schema.replace(/"/g, '""')}"`);
    if (mode === 'read') {
      await client.query('SET default_transaction_read_only = on');
      await client.query('BEGIN TRANSACTION READ ONLY');
      // Taking a snapshot first means the statement can't switch the transaction to read-write.
      await client.query('SELECT 1');
      await client.query("SET LOCAL statement_timeout = '30s'");
      try {
        result = await client.query({ text: sql, queryMode: 'extended' });
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
    } else {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout = '60s'");
      await client.query("SET LOCAL lock_timeout = '5s'");
      try {
        result = await client.query({ text: sql, queryMode: 'extended' });
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      }
    }
    entry.ok = true;
    entry.command = result.command;
    entry.rows = result.rowCount ?? result.rows?.length ?? 0;
  } catch (e) {
    entry.ok = false;
    entry.error = errorText(e);
    throw new UserError(`${entry.error} (on ${target})`);
  } finally {
    entry.ms = Date.now() - started;
    audit(root, entry);
    await client.end().catch(() => {});
  }

  const rows = (result.rows ?? []).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v)])));
  const what = mode === 'read' ? 'read-only, rolled back' : 'committed';
  const lines = [`-- ${target}, ${what}: ${result.command ?? 'done'}, ${entry.rows} row${entry.rows === 1 ? '' : 's'}`];
  for (const r of rows.slice(0, MAX_ROWS)) lines.push(JSON.stringify(r));
  if (rows.length > MAX_ROWS) lines.push(`-- ${rows.length - MAX_ROWS} more rows not shown: add a LIMIT`);
  return lines.join('\n');
}

/** The last `n` audit entries, oldest first, one line each. */
export function auditTail(root, n = 20) {
  const text = readText(join(root, AUDIT_LOG));
  if (!text) return existsSync(join(root, AUDIT_LOG)) ? [] : null;
  return text
    .split('\n')
    .filter(Boolean)
    .slice(-n)
    .map((line) => {
      try {
        const e = JSON.parse(line);
        const status = e.ok ? `${e.command ?? 'ok'} ${e.rows}` : `FAILED: ${e.error}`;
        return `${e.at}  ${e.mode.padEnd(5)}  ${e.target}  ${status}\n    ${e.sql.replace(/\s+/g, ' ')}`;
      } catch {
        return `(unreadable line) ${line.slice(0, 80)}`;
      }
    });
}
