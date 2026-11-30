### On Vercel

The app is hosted on Vercel: `vercel.json` holds what the repository sets, and `{{docs.dir}}/architecture-hosting.md` the rest (environments, variables, crons).

- **Migrations run in the build.** `buildCommand` in `vercel.json` runs `prisma migrate deploy` before `npm run build`, on production builds only. A failed migration fails the build, and the last deployment keeps serving.
- **A new cron route gets its entry in `crons` in `vercel.json`** in the same change, and a row in the hosting doc. Without the entry it never runs. Vercel sends `CRON_SECRET` itself.
- **A function has a time limit.** A route that may run long sets `export const maxDuration`. Work longer than the plan allows goes to a queue, not a longer request.
- **The `vercel` CLI is the human's.** Deploying, linking and changing environment variables are not agents' work.
