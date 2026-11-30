# Hosting

Where {{project.name}} runs, how a commit reaches production, and what has to be set outside the repository. The deploy rules every change follows are in "Deploying" in [rules-backend.md]({{hostingBackendLink}}).

## At a glance

| Part | Provider | Plan and region | Configured by |
| --- | --- | --- | --- |
| App (Next.js) | Vercel | _To fill in: plan_, `iad1` | [vercel.json]({{docsToRoot}}vercel.json), the Vercel project's settings |
| Database (Postgres) | _To fill in: Neon, Supabase, …_ | _To fill in: region, as close to the app's as possible_ | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` |
| Scheduled jobs | Vercel Cron | | `crons` in [vercel.json]({{docsToRoot}}vercel.json), `CRON_SECRET` |
| DNS | _To fill in_ | | |

## Environments

| | Production | Preview | Local |
| --- | --- | --- | --- |
| App | _To fill in: the production URL_ | One per pushed branch | `http://localhost:3000` |
| Branch | `main` | any other | |
| Database | _To fill in_ | _To fill in: never production's_ | Postgres in Docker ("Local development" in [rules-backend.md]({{hostingBackendLink}})) |
| Env vars | The Vercel project, Production | The Vercel project, Preview | Kept by hand, or Development's from `vercel env pull`. The local database's URL is in `{{deployLocalEnv}}` |

## Deploys

- **Every push deploys.** Vercel builds `main` to production and every other branch to a Preview. A failed build leaves the last good deployment serving.
- **Migrations run in the build.** `buildCommand` in [vercel.json]({{docsToRoot}}vercel.json) runs `prisma migrate deploy` before `npm run build`, on production builds only, over `DATABASE_URL_UNPOOLED` (or `DATABASE_URL` when there's no separate direct URL). A failed migration fails the build, so the old deployment keeps serving. Preview builds don't migrate: give Preview its own database, and migrate it by hand.
- **Old code meets the new schema.** The migration runs while the previous deployment still serves, so every migration is one that deployment survives (see "Deploying" in [rules-backend.md]({{hostingBackendLink}})).
- **The region** in `regions` is the one closest to the database. Change it with the database, never apart from it.
- **Server Actions across deploys.** `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is set once in the Vercel project and never changed, so a tab opened before a deploy can still call a Server Action after it.

## Environment variables

Every variable the app reads, by name only: never a value. Values live in the Vercel project's settings. `vercel env pull` copies the Development values for local use, never Production's.

| Variable | Build | What reads it |
| --- | --- | --- |
| `DATABASE_URL` | yes | Prisma, pooled |
| `DATABASE_URL_UNPOOLED` | yes | `prisma migrate deploy` in the build, direct |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | yes | Next.js, to keep Server Actions working across deploys |
| `CRON_SECRET` | | Every route under `app/api/cron/`. Vercel sends it as `Authorization: Bearer …` |
| _To fill in_ | | |

"Build: yes" means the build reads it: in Vercel that's any variable, but a `NEXT_PUBLIC_*` value is inlined into the browser bundle when the build runs, so changing one needs a redeploy.

## Scheduled jobs (crons)

Each cron is a route under `app/api/cron/<name>/route.ts` that refuses any call without `Authorization: Bearer $CRON_SECRET`, plus an entry in `crons` in [vercel.json]({{docsToRoot}}vercel.json). A route with no entry never runs, so add both in the same change. Schedules are in UTC. On the Hobby plan each cron runs at most once a day.

| Route | Schedule (UTC) | What it does |
| --- | --- | --- |
| _None yet_ | | |

## Limits

- **Function time.** A route or action that runs longer than the plan allows is cut off. Set `export const maxDuration` on the routes that need more, and move long work to a queue.
- _To fill in: the plan's bandwidth and function limits that matter here, and what happens past them._
