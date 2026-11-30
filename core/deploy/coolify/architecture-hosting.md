# Hosting

Where {{project.name}} runs, how a commit reaches production, and what has to be set outside the repository. The deploy rules every change follows are in "Deploying" in [rules-backend.md]({{hostingBackendLink}}).

## At a glance

| Part | Provider | Plan and location | Configured by |
| --- | --- | --- | --- |
| App (Next.js) | _To fill in: the server_, run by Coolify | _To fill in: size and location_ | [Dockerfile]({{docsToRoot}}Dockerfile), the app's settings in Coolify |
| Database (Postgres) | _To fill in: Neon, a Coolify Postgres, …_ | _To fill in: region, as close to the server as possible_ | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` |
| Scheduled jobs | Coolify Scheduled Tasks | | The app's Scheduled Tasks in Coolify, `CRON_SECRET` |
| DNS | _To fill in_ | | |

## Environments

| | Production | Local |
| --- | --- | --- |
| App | _To fill in: the production URL_ | `http://localhost:3000` |
| Branch | `main` | |
| Database | _To fill in_ | Postgres in Docker ("Local development" in [rules-backend.md]({{hostingBackendLink}})) |
| Env vars | The app's Environment Variables in Coolify | Kept by hand. The local database's URL is in `{{deployLocalEnv}}` |

There is no Preview environment unless one is added as a second Coolify app on another branch, with its own database.

## Deploys

- **Every push to `main` deploys.** Coolify watches the branch through its GitHub App and builds the [Dockerfile]({{docsToRoot}}Dockerfile). The new container replaces the old one only once it passes the health check, so a broken build or a failed migration leaves the site as it was.
- **The build never reaches the database.** Coolify's build container usually can't, and nothing in the build should try. `DATABASE_URL` is "Available at Buildtime" only because Prisma's config reads it.
- **Migrations run as the container starts.** The Dockerfile's `CMD` runs [scripts/migrate-on-start.mjs]({{docsToRoot}}scripts/migrate-on-start.mjs) (`prisma migrate deploy` over `DATABASE_URL_UNPOOLED`, or `DATABASE_URL` when there's no pooler), then `next start`. So a commit's migrations always run with that commit's code. Don't use Coolify's pre-deployment command for this: it runs in the container that's already serving, so it applies the previous commit's migrations.
- **A failed migration** exits the new container before it serves, so the old one keeps serving. It also leaves a failed row in `_prisma_migrations` that makes every later `migrate deploy` refuse (P3009). The script still starts a container whose newest migration is already applied, so the old one survives a restart. Clear the failed row (`prisma migrate resolve`) before the next deploy.
- **Health check.** `GET /` on port 3000 (_To fill in: a cheaper path, if there is one_), with a start period long enough for the migrations. A slow data backfill runs by hand, not in a migration.
- **Old code meets the new schema.** While the new container migrates and starts, the old one still serves, so every migration is one the previous build survives (see "Deploying" in [rules-backend.md]({{hostingBackendLink}})).
- **Server Actions across deploys.** `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is fixed in Coolify and marked "Available at Buildtime", so a tab opened before a deploy can still call a Server Action after it.
- **One container.** The `unstable_cache` cache and `revalidateTag` live in the container's memory, so they need no shared store, but they're empty after every deploy. Running a second replica needs a shared cache handler first.
- **No time limit per request.** Long streams and exports run as long as they need. The container's memory is capped in Coolify so other apps on the server can't starve it.

## Environment variables

Every variable the app reads, by name only: never a value. Values live in the app's Environment Variables in Coolify.

| Variable | Build | What reads it |
| --- | --- | --- |
| `DATABASE_URL` | yes | Prisma, pooled if there's a pooler. At build time only Prisma's config reads it |
| `DATABASE_URL_UNPOOLED` | | [scripts/migrate-on-start.mjs]({{docsToRoot}}scripts/migrate-on-start.mjs), direct |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | yes | Next.js, to keep Server Actions working across deploys |
| `NEXT_PUBLIC_APP_URL` | yes | _To fill in_ |
| `CRON_SECRET` | | Every route under `app/api/cron/`, and every Scheduled Task's command |
| _To fill in_ | | |

"Build: yes" means it's marked "Available at Buildtime" in Coolify and declared as an `ARG` in the [Dockerfile]({{docsToRoot}}Dockerfile). A `NEXT_PUBLIC_*` value is inlined into the browser bundle when the image is built, so changing one needs a redeploy. Secrets are never "Available at Buildtime".

## Scheduled jobs (crons)

Each cron is a route under `app/api/cron/<name>/route.ts` that refuses any call without `Authorization: Bearer $CRON_SECRET`, plus a **Scheduled Task set by hand in Coolify**. Nothing in the repository creates the tasks, so:

- A new cron route needs its task added in Coolify, or it never runs. So does a renamed route or a changed schedule. Add the route and its row below in the same change.
- Tasks survive redeploys. A new server means adding them again from this table.

Each task runs inside the app's container, in UTC, with this command:

```sh
curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/<name>
```

`localhost:3000` is the app itself, so the call never leaves the server. `-f` makes a non-2xx answer fail the task, so Coolify shows it as failed.

| Task | Schedule (UTC) | What it does |
| --- | --- | --- |
| _None yet_ | | |

## Backups

Coolify's own backups cover Coolify's settings, not the app's data. _To fill in: how the database is backed up, where the copies are, and how a restore is done._
