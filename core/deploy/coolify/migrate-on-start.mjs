#!/usr/bin/env node
// Runs as the production container starts, before `next start` (the Dockerfile's
// CMD): applies this image's migrations with `prisma migrate deploy`, so a
// commit's migrations always run with that commit's code. See "Deploys" in
// docs/architecture-hosting.md.
//
// Exit 0 lets the container serve. Exit 1 stops it before it serves, so on a
// deploy Coolify's health check fails and the old container keeps serving.
//
// When `migrate deploy` fails, the container still serves if this image's newest
// migration is already applied: the database already fits this code. That covers
// a restart of the running container (a reboot, an out-of-memory kill, a manual
// Restart) after a later deploy's migration failed and left a failed row in
// _prisma_migrations, which makes every `migrate deploy` refuse (P3009). Without
// it, that restart would take the site down.

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const tag = '[migrate-on-start]';

// Migrations need a direct connection: Prisma's advisory lock gets stuck behind
// a transaction pooler (PgBouncer, Neon's -pooler host, Supabase's port 6543).
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error(`${tag} Neither DATABASE_URL_UNPOOLED nor DATABASE_URL is set. Refusing to start.`);
  process.exit(1);
}
if (!process.env.DATABASE_URL_UNPOOLED && /-pooler\.|pgbouncer=true|:6543\//.test(url)) {
  console.error(`${tag} DATABASE_URL goes through a pooler: set DATABASE_URL_UNPOOLED to the direct connection. Refusing to start.`);
  process.exit(1);
}

const migrate = spawnSync('node_modules/.bin/prisma', ['migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});
if (migrate.status === 0) process.exit(0);

let newest;
try {
  newest = readdirSync(resolve('prisma/migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .at(-1);
} catch {}

let applied = false;
if (newest) {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    const { rowCount } = await client.query(
      `SELECT 1 FROM "_prisma_migrations"
       WHERE migration_name = $1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`,
      [newest],
    );
    applied = rowCount > 0;
  } catch (error) {
    console.error(`${tag} Could not check the applied migrations:`, error.message);
  } finally {
    await client.end().catch(() => {});
  }
}

if (applied) {
  console.warn(
    `${tag} WARNING: prisma migrate deploy failed, but this image's newest migration (${newest}) ` +
      'is already applied, so starting anyway. Clear the failed migration before the next deploy.',
  );
  process.exit(0);
}

console.error(`${tag} Migrations failed and ${newest ?? 'no migration'} is not applied. Not starting.`);
process.exit(1);
